import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { createLogger } from '../../common/services/logger.service';
import { AutomationRulesService } from '../automation/automation-rules.service';
import { PLUGIN_MESSAGE_PORT, type PluginMessagePort } from '../../core/plugins/plugin-host-ports';
import { GeminiOrchestratorService } from './gemini-orchestrator.service';
import { InboundReplyCoordinator } from '../automation/inbound-reply-coordinator.service';
import { sessionConnectionKey } from './gemini-ai.env';

/**
 * Baileys / wwebjs inbound auto-reply dispatcher: coordinates existing automation_rules
 * with Gemini using configurable priority, then sends via the plugin message port.
 */
@Injectable()
export class GeminiAiInboundService {
  private readonly logger = createLogger('GeminiAiInbound');
  private messagePort?: PluginMessagePort;

  constructor(
    private readonly orchestrator: GeminiOrchestratorService,
    private readonly coordinator: InboundReplyCoordinator,
    @Optional() private readonly automationRules?: AutomationRulesService,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  /**
   * Fire-and-forget safe entry from MessageProjector. Never throws to the receive path.
   */
  async handleSessionInbound(sessionId: string, message: Record<string, unknown>): Promise<void> {
    try {
      if (message.fromMe === true) return;
      const chatId = typeof message.chatId === 'string' ? message.chatId : null;
      const waMessageId = typeof message.id === 'string' ? message.id : null;
      if (!chatId || !waMessageId) return;

      const connectionKey = sessionConnectionKey(sessionId);
      const config = await this.orchestrator.getConfig(connectionKey);
      const priority = this.orchestrator.getReplyPriority(config);
      const text = extractInboundText(message);

      // Human takeover / pause stops all automatic replies for this chat (rules + AI).
      if (await this.orchestrator.isAiHandoverBlocked(connectionKey, chatId)) {
        return;
      }

      const runRules = async (): Promise<boolean> => {
        if (!this.automationRules) return false;
        if (priority === 'ai_only') return false;
        // Claim is taken inside AutomationRulesService when wired; if rules reply, coordinator is set.
        await this.automationRules.evaluateInbound(sessionId, message);
        return this.coordinator.wasClaimed(connectionKey, waMessageId);
      };

      const runAi = async (): Promise<boolean> => {
        if (!this.orchestrator.shouldRunAi(config)) return false;
        if (!text) return false;
        const result = await this.orchestrator.handleInbound({
          connectionKey,
          customerKey: chatId,
          waMessageId,
          text,
          timestamp: typeof message.timestamp === 'number' ? message.timestamp : null,
          isFromMe: false,
        });
        if (!result.handled || !result.replyText) return false;
        await this.sendText(sessionId, chatId, result.replyText);
        return true;
      };

      if (priority === 'rules_only') {
        await runRules();
        return;
      }
      if (priority === 'ai_only') {
        await runAi();
        return;
      }
      if (priority === 'ai_then_rules') {
        const ai = await runAi();
        if (!ai) await runRules();
        return;
      }
      // rules_then_ai (default)
      const rules = await runRules();
      if (!rules) await runAi();
    } catch (err) {
      this.logger.warn('Session AI inbound failed', {
        sessionId,
        error: err instanceof Error ? err.message : 'unknown',
      });
    }
  }

  private async sendText(sessionId: string, chatId: string, text: string): Promise<void> {
    try {
      const port = this.resolveMessagePort();
      if (!port) {
        this.logger.warn('Message port unavailable; AI reply not sent');
        return;
      }
      await port.sendText(sessionId, { chatId, text });
    } catch (err) {
      this.logger.warn('Failed to send AI reply', {
        sessionId,
        error: err instanceof Error ? err.message : 'unknown',
      });
    }
  }

  private resolveMessagePort(): PluginMessagePort | undefined {
    if (this.messagePort) return this.messagePort;
    try {
      this.messagePort = this.moduleRef?.get<PluginMessagePort>(PLUGIN_MESSAGE_PORT, { strict: false });
    } catch {
      this.messagePort = undefined;
    }
    return this.messagePort;
  }
}

function extractInboundText(message: Record<string, unknown>): string {
  if (typeof message.body === 'string' && message.body.trim()) return message.body;
  if (typeof message.text === 'string' && message.text.trim()) return message.text;
  const content = message.content;
  if (content && typeof content === 'object' && !Array.isArray(content)) {
    const c = content as Record<string, unknown>;
    if (typeof c.text === 'string') return c.text;
    if (typeof c.body === 'string') return c.body;
  }
  return '';
}
