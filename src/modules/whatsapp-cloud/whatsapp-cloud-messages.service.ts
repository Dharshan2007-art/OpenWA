import { BadRequestException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { WhatsAppCloudGraphClient, type GraphSendResult } from './whatsapp-cloud-graph.client';
import type { SendCloudTextDto } from './dto/send-text.dto';
import type { SendCloudTemplateDto } from './dto/send-template.dto';
import type { SendCloudMediaDto } from './dto/send-media.dto';

@Injectable()
export class WhatsAppCloudMessagesService {
  constructor(
    private readonly graph: WhatsAppCloudGraphClient,
    private readonly audit: AuditService,
  ) {}

  async sendText(dto: SendCloudTextDto): Promise<GraphSendResult> {
    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: dto.to,
      type: 'text',
      text: { preview_url: false, body: dto.body },
    };
    return this.dispatch(payload, dto.idempotencyKey, 'text');
  }

  async sendTemplate(dto: SendCloudTemplateDto): Promise<GraphSendResult> {
    const payload: Record<string, unknown> = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: dto.to,
      type: 'template',
      template: {
        name: dto.name,
        language: { code: dto.language.code },
        ...(dto.components?.length ? { components: dto.components } : {}),
      },
    };
    return this.dispatch(payload, dto.idempotencyKey, 'template');
  }

  async sendMedia(dto: SendCloudMediaDto): Promise<GraphSendResult> {
    if (!dto.link && !dto.mediaId) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'WHATSAPP_CLOUD_MEDIA_SOURCE_REQUIRED',
        message: 'Provide either link (https URL) or mediaId',
      });
    }
    const mediaObject: Record<string, unknown> = dto.mediaId ? { id: dto.mediaId } : { link: dto.link };
    if (dto.caption && dto.type !== 'audio' && dto.type !== 'sticker') {
      mediaObject.caption = dto.caption;
    }
    if (dto.filename && dto.type === 'document') {
      mediaObject.filename = dto.filename;
    }

    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: dto.to,
      type: dto.type,
      [dto.type]: mediaObject,
    };
    return this.dispatch(payload, dto.idempotencyKey, dto.type);
  }

  async testConnection(): Promise<{ ok: boolean; phoneNumberId: string; displayPhoneNumber?: string }> {
    const result = await this.graph.testConnection();
    await this.audit.logInfo(AuditAction.WHATSAPP_CLOUD_CONNECTION_TESTED, {
      metadata: { ok: true, phoneNumberIdConfigured: true },
    });
    return result;
  }

  private async dispatch(
    payload: Record<string, unknown>,
    idempotencyKey: string | undefined,
    kind: string,
  ): Promise<GraphSendResult> {
    try {
      const result = await this.graph.sendMessage(payload, idempotencyKey);
      await this.audit.logInfo(AuditAction.WHATSAPP_CLOUD_MESSAGE_SENT, {
        metadata: {
          kind,
          messageId: result.messages?.[0]?.id,
          // Never log recipient full number or message body.
          toSuffix: typeof payload.to === 'string' ? String(payload.to).slice(-4) : undefined,
        },
      });
      return result;
    } catch (err) {
      await this.audit.logWarn(AuditAction.WHATSAPP_CLOUD_MESSAGE_FAILED, {
        metadata: {
          kind,
          error: err instanceof Error ? err.message : 'send failed',
        },
      });
      throw err;
    }
  }
}
