import { Injectable } from '@nestjs/common';
import { createLogger } from '../../common/services/logger.service';
import { WhatsAppCloudMessagesService } from '../whatsapp-cloud/whatsapp-cloud-messages.service';
import { GeminiOrchestratorService } from './gemini-orchestrator.service';
import { CLOUD_CONNECTION_KEY } from './gemini-ai.env';

/**
 * Shared-AI adapter for Meta Cloud API inbound messages.
 * Called after signature verify + dedup in WhatsAppCloudWebhookService.
 */
@Injectable()
export class GeminiCloudInboundService {
  private readonly logger = createLogger('GeminiCloudInbound');

  constructor(
    private readonly orchestrator: GeminiOrchestratorService,
    private readonly cloudMessages: WhatsAppCloudMessagesService,
  ) {}

  async handleCloudMessage(input: {
    waMessageId: string;
    from: string;
    text: string;
    timestamp?: string | null;
    type?: string;
  }): Promise<void> {
    try {
      if (!input.waMessageId || !input.from) return;
      // Only text customer messages for v1 — media/interactive can be extended later.
      if (input.type && input.type !== 'text') return;
      const text = (input.text ?? '').trim();
      if (!text) return;

      const ts = input.timestamp ? Number.parseInt(input.timestamp, 10) : null;
      const result = await this.orchestrator.handleInbound({
        connectionKey: CLOUD_CONNECTION_KEY,
        customerKey: input.from,
        waMessageId: input.waMessageId,
        text,
        timestamp: Number.isFinite(ts) ? ts : null,
        isFromMe: false,
      });
      if (!result.handled || !result.replyText) return;

      await this.cloudMessages.sendText({
        to: input.from,
        body: result.replyText,
        idempotencyKey: `gemini:${input.waMessageId}`,
      });
    } catch (err) {
      this.logger.warn('Cloud AI inbound failed', {
        error: err instanceof Error ? err.message : 'unknown',
      });
    }
  }
}
