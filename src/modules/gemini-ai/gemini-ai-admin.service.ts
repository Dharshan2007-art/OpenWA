import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { GeminiClientService } from './gemini-client.service';
import { GeminiOrchestratorService } from './gemini-orchestrator.service';
import {
  GeminiAiConnectionConfig,
  type GeminiBusinessHours,
  type GeminiReplyPriority,
} from './entities/gemini-ai-connection-config.entity';
import { GeminiAiKnowledge, type GeminiKnowledgeKind } from './entities/gemini-ai-knowledge.entity';
import { GeminiAiConversationMessage } from './entities/gemini-ai-conversation-message.entity';
import { GeminiAiHandover } from './entities/gemini-ai-handover.entity';
import { CLOUD_CONNECTION_KEY, resolveGeminiEnv } from './gemini-ai.env';

const PRIORITIES = new Set<GeminiReplyPriority>([
  'rules_then_ai',
  'ai_then_rules',
  'rules_only',
  'ai_only',
]);

@Injectable()
export class GeminiAiAdminService {
  constructor(
    private readonly client: GeminiClientService,
    private readonly orchestrator: GeminiOrchestratorService,
    @InjectRepository(GeminiAiConnectionConfig, 'data')
    private readonly configs: Repository<GeminiAiConnectionConfig>,
    @InjectRepository(GeminiAiKnowledge, 'data')
    private readonly knowledge: Repository<GeminiAiKnowledge>,
    @InjectRepository(GeminiAiConversationMessage, 'data')
    private readonly conversations: Repository<GeminiAiConversationMessage>,
    @InjectRepository(GeminiAiHandover, 'data')
    private readonly handovers: Repository<GeminiAiHandover>,
  ) {}

  globalStatus() {
    const env = resolveGeminiEnv();
    const st = this.client.status();
    return {
      envEnabled: st.enabled,
      apiKeyConfigured: st.apiKeyConfigured,
      defaultModel: st.model,
      requestTimeoutMs: env.requestTimeoutMs,
      maxOutputTokens: env.maxOutputTokens,
      maxRequestsPerMinute: env.maxRequestsPerMinute,
      // Never return the key or any secret material.
    };
  }

  async listConfigs(): Promise<GeminiAiConnectionConfig[]> {
    return this.configs.find({ order: { connectionKey: 'ASC' } });
  }

  async getConfig(connectionKey: string): Promise<GeminiAiConnectionConfig> {
    return this.orchestrator.ensureConfig(connectionKey);
  }

  async updateConfig(
    connectionKey: string,
    patch: Partial<{
      enabled: boolean;
      model: string | null;
      systemInstructions: string | null;
      welcomeMessage: string | null;
      fallbackMessage: string | null;
      responseLanguage: string;
      maxResponseLength: number;
      responseDelayMs: number;
      temperature: number | null;
      replyPriority: GeminiReplyPriority;
      maxRepliesPerConversation: number;
      memoryMessageLimit: number;
      businessHours: GeminiBusinessHours | null;
    }>,
  ): Promise<GeminiAiConnectionConfig> {
    const row = await this.orchestrator.ensureConfig(connectionKey);
    if (patch.enabled !== undefined) row.enabled = patch.enabled;
    if (patch.model !== undefined) row.model = patch.model?.trim() ? patch.model.trim().slice(0, 120) : null;
    if (patch.systemInstructions !== undefined) {
      row.systemInstructions = patch.systemInstructions?.slice(0, 16000) ?? null;
    }
    if (patch.welcomeMessage !== undefined) row.welcomeMessage = patch.welcomeMessage?.slice(0, 2000) ?? null;
    if (patch.fallbackMessage !== undefined) row.fallbackMessage = patch.fallbackMessage?.slice(0, 2000) ?? null;
    if (patch.responseLanguage !== undefined) {
      row.responseLanguage = (patch.responseLanguage || 'auto').slice(0, 32);
    }
    if (patch.maxResponseLength !== undefined) {
      row.maxResponseLength = clampInt(patch.maxResponseLength, 50, 4000, 800);
    }
    if (patch.responseDelayMs !== undefined) {
      row.responseDelayMs = clampInt(patch.responseDelayMs, 0, 10_000, 0);
    }
    if (patch.temperature !== undefined) {
      row.temperature =
        patch.temperature == null ? null : Math.min(2, Math.max(0, Number(patch.temperature)));
    }
    if (patch.replyPriority !== undefined) {
      if (!PRIORITIES.has(patch.replyPriority)) {
        throw new BadRequestException('Invalid replyPriority');
      }
      row.replyPriority = patch.replyPriority;
    }
    if (patch.maxRepliesPerConversation !== undefined) {
      row.maxRepliesPerConversation = clampInt(patch.maxRepliesPerConversation, 1, 500, 20);
    }
    if (patch.memoryMessageLimit !== undefined) {
      row.memoryMessageLimit = clampInt(patch.memoryMessageLimit, 1, 40, 12);
    }
    if (patch.businessHours !== undefined) row.businessHours = patch.businessHours;
    return this.configs.save(row);
  }

  async listKnowledge(connectionKey: string): Promise<GeminiAiKnowledge[]> {
    return this.knowledge.find({
      where: { connectionKey },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
  }

  async createKnowledge(input: {
    connectionKey: string;
    kind: GeminiKnowledgeKind;
    title: string;
    content: string;
    enabled?: boolean;
    sortOrder?: number;
  }): Promise<GeminiAiKnowledge> {
    if (!input.title?.trim() || !input.content?.trim()) {
      throw new BadRequestException('title and content are required');
    }
    const row = this.knowledge.create({
      connectionKey: input.connectionKey,
      kind: input.kind || 'other',
      title: input.title.trim().slice(0, 200),
      content: input.content.trim().slice(0, 20000),
      enabled: input.enabled !== false,
      sortOrder: input.sortOrder ?? 0,
    });
    return this.knowledge.save(row);
  }

  async updateKnowledge(
    id: string,
    patch: Partial<{ kind: GeminiKnowledgeKind; title: string; content: string; enabled: boolean; sortOrder: number }>,
  ): Promise<GeminiAiKnowledge> {
    const row = await this.knowledge.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Knowledge entry not found');
    if (patch.kind !== undefined) row.kind = patch.kind;
    if (patch.title !== undefined) row.title = patch.title.trim().slice(0, 200);
    if (patch.content !== undefined) row.content = patch.content.trim().slice(0, 20000);
    if (patch.enabled !== undefined) row.enabled = patch.enabled;
    if (patch.sortOrder !== undefined) row.sortOrder = patch.sortOrder;
    return this.knowledge.save(row);
  }

  async deleteKnowledge(id: string): Promise<void> {
    const result = await this.knowledge.delete({ id });
    if (!result.affected) throw new NotFoundException('Knowledge entry not found');
  }

  async listConversations(connectionKey: string, customerKey?: string, limit = 50) {
    return this.conversations.find({
      where: customerKey ? { connectionKey, customerKey } : { connectionKey },
      order: { createdAt: 'DESC' },
      take: Math.min(limit, 200),
    });
  }

  async clearConversation(connectionKey: string, customerKey: string) {
    return { deleted: await this.orchestrator.clearConversation(connectionKey, customerKey) };
  }

  async listHandovers(connectionKey: string) {
    return this.handovers.find({ where: { connectionKey }, order: { updatedAt: 'DESC' }, take: 200 });
  }

  async setHandover(
    connectionKey: string,
    customerKey: string,
    state: 'bot' | 'human' | 'paused',
    reason?: string,
  ) {
    const key = customerKey?.trim() ?? '';
    if (!key) {
      throw new BadRequestException('customerKey is required');
    }
    if (state !== 'bot' && state !== 'human' && state !== 'paused') {
      throw new BadRequestException('state must be bot, human, or paused');
    }
    return this.orchestrator.setHandover(connectionKey, key, state, reason);
  }

  async usage(connectionKey: string) {
    return this.orchestrator.usageDetails(connectionKey, 24);
  }

  async test(connectionKey: string, message: string, customerKey?: string) {
    return this.orchestrator.testPrompt(connectionKey, message, { customerKey });
  }

  defaultCloudKey(): string {
    return CLOUD_CONNECTION_KEY;
  }
}

function clampInt(n: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}
