import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';
import { createLogger } from '../../common/services/logger.service';
import { GeminiClientService } from './gemini-client.service';
import { InboundReplyCoordinator } from '../automation/inbound-reply-coordinator.service';
import {
  GeminiAiConnectionConfig,
  type GeminiReplyPriority,
} from './entities/gemini-ai-connection-config.entity';
import { GeminiAiKnowledge } from './entities/gemini-ai-knowledge.entity';
import { GeminiAiConversationMessage } from './entities/gemini-ai-conversation-message.entity';
import { GeminiAiHandover } from './entities/gemini-ai-handover.entity';
import { GeminiAiUsageEvent } from './entities/gemini-ai-usage-event.entity';
import {
  buildSystemInstruction,
  isWithinBusinessHours,
  sanitizeCustomerText,
  truncateOutput,
} from './gemini-prompt.util';
import { resolveGeminiEnv } from './gemini-ai.env';

/** Dedicated customer key for dashboard dry-run tests (never a real WhatsApp id). */
export const DASHBOARD_TEST_CUSTOMER_KEY = 'gemini-dashboard-test';

export type GeminiInboundMessage = {
  connectionKey: string;
  customerKey: string;
  waMessageId: string;
  text: string;
  timestamp?: number | null;
  isFromMe?: boolean;
};

export type GeminiInboundResult = {
  handled: boolean;
  replyText?: string;
  reason?: string;
};

const MAX_MESSAGE_AGE_SECONDS = 300;
const DEFAULT_FALLBACK =
  'Sorry, I could not process that right now. Please try again shortly or ask for a human agent.';

@Injectable()
export class GeminiOrchestratorService {
  private readonly logger = createLogger('GeminiOrchestrator');

  constructor(
    private readonly client: GeminiClientService,
    private readonly coordinator: InboundReplyCoordinator,
    @InjectRepository(GeminiAiConnectionConfig, 'data')
    private readonly configs: Repository<GeminiAiConnectionConfig>,
    @InjectRepository(GeminiAiKnowledge, 'data')
    private readonly knowledge: Repository<GeminiAiKnowledge>,
    @InjectRepository(GeminiAiConversationMessage, 'data')
    private readonly conversations: Repository<GeminiAiConversationMessage>,
    @InjectRepository(GeminiAiHandover, 'data')
    private readonly handovers: Repository<GeminiAiHandover>,
    @InjectRepository(GeminiAiUsageEvent, 'data')
    private readonly usage: Repository<GeminiAiUsageEvent>,
  ) {}

  /** Test seam for response delay. */
  sleepFn: (ms: number) => Promise<void> = ms => new Promise(r => setTimeout(r, ms));

  async getConfig(connectionKey: string): Promise<GeminiAiConnectionConfig | null> {
    return this.configs.findOne({ where: { connectionKey } });
  }

  async ensureConfig(connectionKey: string): Promise<GeminiAiConnectionConfig> {
    let row = await this.getConfig(connectionKey);
    if (row) return row;
    row = this.configs.create({
      connectionKey,
      enabled: false,
      replyPriority: 'rules_then_ai',
      responseLanguage: 'auto',
      maxResponseLength: 800,
      responseDelayMs: 0,
      maxRepliesPerConversation: 20,
      memoryMessageLimit: 12,
      fallbackMessage: DEFAULT_FALLBACK,
    });
    return this.configs.save(row);
  }

  getReplyPriority(config: GeminiAiConnectionConfig | null): GeminiReplyPriority {
    return config?.replyPriority ?? 'rules_then_ai';
  }

  /** Whether existing automation rules should run before Gemini for this connection. */
  shouldRunRulesFirst(connectionKey: string, config: GeminiAiConnectionConfig | null): boolean {
    const p = this.getReplyPriority(config);
    return p === 'rules_then_ai' || p === 'rules_only';
  }

  shouldRunAi(config: GeminiAiConnectionConfig | null): boolean {
    if (!config?.enabled) return false;
    const p = this.getReplyPriority(config);
    if (p === 'rules_only') return false;
    return this.client.isGloballyEnabled();
  }

  /** True when human takeover or pause blocks automatic replies for this customer. */
  async isAiHandoverBlocked(connectionKey: string, customerKey: string): Promise<boolean> {
    if (!connectionKey || !customerKey) return false;
    const handover = await this.handovers.findOne({ where: { connectionKey, customerKey } });
    return !!handover && (handover.state === 'human' || handover.state === 'paused');
  }

  /**
   * Generate (and optionally persist) an AI reply for one inbound customer message.
   * Does not send WhatsApp — adapters send via Baileys MessageService or Cloud API.
   */
  async handleInbound(input: GeminiInboundMessage): Promise<GeminiInboundResult> {
    try {
      if (input.isFromMe) return { handled: false, reason: 'from_me' };
      if (!input.waMessageId || !input.customerKey || !input.connectionKey) {
        return { handled: false, reason: 'invalid_input' };
      }
      if (input.timestamp != null && Date.now() / 1000 - input.timestamp > MAX_MESSAGE_AGE_SECONDS) {
        return { handled: false, reason: 'stale' };
      }

      const config = await this.getConfig(input.connectionKey);
      if (!this.shouldRunAi(config)) {
        await this.recordUsage(input, 'disabled', null, null, 'AI disabled for connection or env');
        return { handled: false, reason: 'disabled' };
      }

      const priority = this.getReplyPriority(config);
      if (priority === 'rules_then_ai' && this.coordinator.wasClaimed(input.connectionKey, input.waMessageId)) {
        await this.recordUsage(input, 'rules_skip', null, null, 'Rules already replied');
        return { handled: false, reason: 'rules_claimed' };
      }

      const handover = await this.handovers.findOne({
        where: { connectionKey: input.connectionKey, customerKey: input.customerKey },
      });
      if (handover && (handover.state === 'human' || handover.state === 'paused')) {
        await this.recordUsage(input, 'handover_skip', null, null, `state=${handover.state}`);
        return { handled: false, reason: 'handover' };
      }

      if (config?.businessHours && !isWithinBusinessHours(config.businessHours)) {
        const closed =
          config.businessHours.closedMessage?.trim() ||
          'We are currently closed. Please message us during business hours.';
        if (!this.coordinator.tryClaim(input.connectionKey, input.waMessageId, 'gemini')) {
          return { handled: false, reason: 'already_claimed' };
        }
        await this.persistTurn(input, sanitizeCustomerText(input.text), closed);
        return { handled: true, replyText: closed, reason: 'business_hours' };
      }

      const userText = sanitizeCustomerText(input.text);
      if (!userText) return { handled: false, reason: 'empty' };

      // Dedup: unique (connectionKey, waMessageId) — skip if already stored.
      const existing = await this.conversations.findOne({
        where: { connectionKey: input.connectionKey, waMessageId: input.waMessageId },
      });
      if (existing) return { handled: false, reason: 'duplicate' };

      const priorTurns = await this.conversations.count({
        where: {
          connectionKey: input.connectionKey,
          customerKey: input.customerKey,
        },
      });
      const welcome = config?.welcomeMessage?.trim();
      if (welcome && priorTurns === 0) {
        if (!this.coordinator.tryClaim(input.connectionKey, input.waMessageId, 'gemini')) {
          return { handled: false, reason: 'already_claimed' };
        }
        await this.persistTurn(input, userText, welcome);
        await this.recordUsage(input, 'welcome', null, null, 'first_turn_welcome');
        return { handled: true, replyText: welcome, reason: 'welcome' };
      }

      const replyCount = await this.conversations.count({
        where: {
          connectionKey: input.connectionKey,
          customerKey: input.customerKey,
          role: 'model',
        },
      });
      const maxReplies = config?.maxRepliesPerConversation ?? 20;
      if (replyCount >= maxReplies) {
        const fallback =
          config?.fallbackMessage?.trim() ||
          'Please wait for a human agent — the automated assistant has reached its reply limit for this chat.';
        if (!this.coordinator.tryClaim(input.connectionKey, input.waMessageId, 'gemini')) {
          return { handled: false, reason: 'already_claimed' };
        }
        await this.persistTurn(input, userText, fallback);
        await this.recordUsage(input, 'fallback', null, null, 'max_replies');
        return { handled: true, replyText: fallback, reason: 'max_replies' };
      }

      if (!this.coordinator.tryClaim(input.connectionKey, input.waMessageId, 'gemini')) {
        return { handled: false, reason: 'already_claimed' };
      }

      const delay = Math.min(Math.max(config?.responseDelayMs ?? 0, 0), 10_000);
      if (delay > 0) await this.sleepFn(delay);

      const memoryLimit = Math.min(Math.max(config?.memoryMessageLimit ?? 12, 1), 40);
      const history = await this.conversations.find({
        where: { connectionKey: input.connectionKey, customerKey: input.customerKey },
        order: { createdAt: 'DESC' },
        take: memoryLimit,
      });
      history.reverse();

      const knowledgeRows = await this.knowledge.find({
        where: { connectionKey: input.connectionKey, enabled: true },
        order: { sortOrder: 'ASC', createdAt: 'ASC' },
        take: 50,
      });

      const env = resolveGeminiEnv();
      const model = (config?.model?.trim() || env.model).slice(0, 120);
      const systemInstruction = buildSystemInstruction({
        base: config?.systemInstructions,
        language: config?.responseLanguage,
        knowledge: knowledgeRows.map(k => ({ kind: k.kind, title: k.title, content: k.content })),
      });

      const contents: Array<{ role: 'user' | 'model'; text: string }> = [];
      for (const h of history) {
        if (h.role === 'user' || h.role === 'model') {
          contents.push({ role: h.role, text: h.content.slice(0, 4000) });
        }
      }
      contents.push({ role: 'user', text: userText });

      const result = await this.client.generate({
        model,
        systemInstruction,
        contents,
        temperature: config?.temperature,
        maxOutputTokens: Math.min(env.maxOutputTokens, Math.ceil((config?.maxResponseLength ?? 800) / 2) + 64),
      });

      if (!result.ok) {
        await this.recordUsage(
          input,
          result.reason === 'quota'
            ? 'quota'
            : result.reason === 'timeout'
              ? 'timeout'
              : result.reason === 'rate_limited'
                ? 'rate_limited'
                : 'error',
          model,
          result.latencyMs,
          result.detail,
        );
        const fallback = config?.fallbackMessage?.trim() || DEFAULT_FALLBACK;
        await this.persistTurn(input, userText, fallback);
        return { handled: true, replyText: fallback, reason: result.reason };
      }

      const reply = truncateOutput(result.text, config?.maxResponseLength ?? 800);
      await this.persistTurn(input, userText, reply);
      await this.recordUsage(input, 'success', result.model, result.latencyMs, null, userText.length, reply.length);
      return { handled: true, replyText: reply, reason: 'ok' };
    } catch (err) {
      this.logger.warn('Gemini inbound handling failed', {
        error: err instanceof Error ? err.message : 'unknown',
      });
      return { handled: false, reason: 'exception' };
    }
  }

  /**
   * Dashboard dry-run: calls Gemini, records usage, persists turns for a dedicated test customer.
   * Never claims real inbound WhatsApp ids and never sends WhatsApp.
   * Works when the env key is configured even if per-connection AI remains disabled (safe for prod).
   */
  async testPrompt(
    connectionKey: string,
    message: string,
    options?: { customerKey?: string },
  ): Promise<{
    ok: boolean;
    text?: string;
    error?: string;
    customerKey: string;
    reason?: string;
  }> {
    const customerKey = normalizeDashboardTestCustomerKey(options?.customerKey);
    const config = await this.ensureConfig(connectionKey);
    const input: GeminiInboundMessage = {
      connectionKey,
      customerKey,
      waMessageId: `dashboard-test:${randomUUID()}`,
      text: message,
    };

    if (!this.client.isGloballyEnabled()) {
      await this.recordUsage(input, 'disabled', null, null, 'Gemini is disabled or GEMINI_API_KEY is missing');
      return {
        ok: false,
        error: 'Gemini is disabled or GEMINI_API_KEY is missing',
        customerKey,
        reason: 'disabled',
      };
    }

    if (await this.isAiHandoverBlocked(connectionKey, customerKey)) {
      const handover = await this.handovers.findOne({ where: { connectionKey, customerKey } });
      const state = handover?.state ?? 'human';
      await this.recordUsage(input, 'handover_skip', null, null, `state=${state}`);
      return {
        ok: false,
        error: `AI automatic replies are stopped for this test conversation (state=${state})`,
        customerKey,
        reason: 'handover',
      };
    }

    const userText = sanitizeCustomerText(message);
    if (!userText) {
      return { ok: false, error: 'Message is empty', customerKey, reason: 'empty' };
    }

    const knowledgeRows = await this.knowledge.find({
      where: { connectionKey, enabled: true },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
      take: 50,
    });
    const env = resolveGeminiEnv();
    const model = (config.model?.trim() || env.model).slice(0, 120);
    const memoryLimit = Math.min(Math.max(config.memoryMessageLimit ?? 12, 1), 40);
    const history = await this.conversations.find({
      where: { connectionKey, customerKey },
      order: { createdAt: 'DESC' },
      take: memoryLimit,
    });
    history.reverse();

    const contents: Array<{ role: 'user' | 'model'; text: string }> = [];
    for (const h of history) {
      if (h.role === 'user' || h.role === 'model') {
        contents.push({ role: h.role, text: h.content.slice(0, 4000) });
      }
    }
    contents.push({ role: 'user', text: userText });

    const result = await this.client.generate({
      model,
      systemInstruction: buildSystemInstruction({
        base: config.systemInstructions,
        language: config.responseLanguage,
        knowledge: knowledgeRows.map(k => ({ kind: k.kind, title: k.title, content: k.content })),
      }),
      contents,
      temperature: config.temperature,
      maxOutputTokens: Math.min(
        env.maxOutputTokens,
        Math.ceil((config.maxResponseLength ?? 800) / 2) + 64,
      ),
    });

    if (!result.ok) {
      await this.recordUsage(
        input,
        result.reason === 'quota'
          ? 'quota'
          : result.reason === 'timeout'
            ? 'timeout'
            : result.reason === 'rate_limited'
              ? 'rate_limited'
              : 'error',
        model,
        result.latencyMs,
        result.detail,
      );
      const fallback = config.fallbackMessage?.trim() || DEFAULT_FALLBACK;
      await this.persistTurn(input, userText, fallback);
      return {
        ok: false,
        error: result.detail || 'Gemini request failed',
        text: truncateOutput(fallback, config.maxResponseLength),
        customerKey,
        reason: result.reason,
      };
    }

    const reply = truncateOutput(result.text, config.maxResponseLength);
    await this.persistTurn(input, userText, reply);
    await this.recordUsage(input, 'success', result.model, result.latencyMs, null, userText.length, reply.length);
    return { ok: true, text: reply, customerKey, reason: 'ok' };
  }

  async clearConversation(connectionKey: string, customerKey: string): Promise<number> {
    const result = await this.conversations.delete({ connectionKey, customerKey });
    return result.affected ?? 0;
  }

  async setHandover(
    connectionKey: string,
    customerKey: string,
    state: 'bot' | 'human' | 'paused',
    reason?: string,
  ): Promise<GeminiAiHandover> {
    const key = customerKey.trim().slice(0, 320);
    let row = await this.handovers.findOne({ where: { connectionKey, customerKey: key } });
    if (!row) {
      row = this.handovers.create({ connectionKey, customerKey: key, state, reason: reason ?? null });
    } else {
      row.state = state;
      row.reason = reason ?? null;
    }
    row.changedAt = new Date();
    return this.handovers.save(row);
  }

  async usageSummary(connectionKey: string, sinceHours = 24): Promise<Record<string, number>> {
    const details = await this.usageDetails(connectionKey, sinceHours);
    return details.summary;
  }

  async usageDetails(
    connectionKey: string,
    sinceHours = 24,
  ): Promise<{
    sinceHours: number;
    summary: Record<string, number>;
    recent: Array<{
      id: string;
      connectionKey: string;
      kind: GeminiAiUsageEvent['kind'];
      model: string | null;
      customerKey: string | null;
      latencyMs: number | null;
      promptChars: number | null;
      outputChars: number | null;
      detail: string | null;
      createdAt: Date;
    }>;
  }> {
    const hours = Number.isFinite(sinceHours) ? Math.min(Math.max(sinceHours, 1), 168) : 24;
    const since = new Date(Date.now() - hours * 3600_000);
    const rows = await this.usage.find({
      where: { connectionKey, createdAt: MoreThan(since) },
      order: { createdAt: 'DESC' },
      take: 5000,
    });
    const summary: Record<string, number> = {};
    for (const r of rows) summary[r.kind] = (summary[r.kind] ?? 0) + 1;
    return {
      sinceHours: hours,
      summary,
      recent: rows.slice(0, 25).map(r => ({
        id: r.id,
        connectionKey: r.connectionKey,
        kind: r.kind,
        model: r.model,
        customerKey: r.customerKey,
        latencyMs: r.latencyMs,
        promptChars: r.promptChars,
        outputChars: r.outputChars,
        detail: r.detail,
        createdAt: r.createdAt,
      })),
    };
  }

  private async persistTurn(input: GeminiInboundMessage, userText: string, modelText: string): Promise<void> {
    try {
      await this.conversations.save(
        this.conversations.create({
          connectionKey: input.connectionKey,
          customerKey: input.customerKey,
          role: 'user',
          content: userText,
          waMessageId: input.waMessageId,
        }),
      );
    } catch {
      // Unique violation = duplicate inbound; continue to store model turn if needed.
    }
    try {
      await this.conversations.save(
        this.conversations.create({
          connectionKey: input.connectionKey,
          customerKey: input.customerKey,
          role: 'model',
          content: modelText,
          waMessageId: null,
        }),
      );
    } catch (err) {
      this.logger.warn('Failed to persist AI model turn', {
        error: err instanceof Error ? err.message : 'unknown',
      });
    }
  }

  private async recordUsage(
    input: GeminiInboundMessage,
    kind: GeminiAiUsageEvent['kind'],
    model: string | null,
    latencyMs: number | null,
    detail: string | null,
    promptChars?: number,
    outputChars?: number,
  ): Promise<void> {
    try {
      await this.usage.save(
        this.usage.create({
          connectionKey: input.connectionKey,
          customerKey: input.customerKey,
          kind,
          model,
          latencyMs,
          detail: detail?.slice(0, 500) ?? null,
          promptChars: promptChars ?? null,
          outputChars: outputChars ?? null,
        }),
      );
    } catch {
      // Usage accounting must never break messaging.
    }
  }
}

/** Keep dashboard test customers isolated from real WhatsApp ids. */
export function normalizeDashboardTestCustomerKey(raw?: string): string {
  const trimmed = (raw ?? '').trim().slice(0, 320);
  if (!trimmed) return DASHBOARD_TEST_CUSTOMER_KEY;
  // Prefer explicit test prefixes; otherwise still allow dedicated dashboard key.
  if (
    trimmed === DASHBOARD_TEST_CUSTOMER_KEY ||
    trimmed.startsWith('gemini-dashboard-test') ||
    trimmed.startsWith('test:')
  ) {
    return trimmed;
  }
  return `test:${trimmed}`;
}
