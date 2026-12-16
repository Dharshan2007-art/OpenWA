import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { createLogger } from '../../common/services/logger.service';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { WhatsAppCloudWebhookEvent } from './entities/cloud-webhook-event.entity';
import {
  resolveWhatsAppCloudConfig,
  type WhatsAppCloudConfig,
} from './whatsapp-cloud.config';
import { verifyMetaHubSignature, verifyMetaSubscribeChallenge } from './whatsapp-cloud-signature';
import { GeminiCloudInboundService } from '../gemini-ai/gemini-cloud-inbound.service';

export interface WebhookHandleResult {
  status: number;
  body?: string;
}

interface MetaChangeValue {
  messaging_product?: string;
  metadata?: { display_phone_number?: string; phone_number_id?: string };
  contacts?: Array<{ profile?: { name?: string }; wa_id?: string }>;
  messages?: Array<{
    from?: string;
    id?: string;
    timestamp?: string;
    type?: string;
    text?: { body?: string };
    [key: string]: unknown;
  }>;
  statuses?: Array<{
    id?: string;
    status?: string;
    timestamp?: string;
    recipient_id?: string;
    errors?: Array<{ code?: number; title?: string }>;
  }>;
  errors?: Array<{ code?: number; title?: string; message?: string }>;
}

interface MetaWebhookPayload {
  object?: string;
  entry?: Array<{
    id?: string;
    changes?: Array<{
      field?: string;
      value?: MetaChangeValue;
    }>;
  }>;
}

@Injectable()
export class WhatsAppCloudWebhookService {
  private readonly logger = createLogger('WhatsAppCloudWebhook');
  /** Overridable in unit tests; production always reads process env. */
  configResolver: () => WhatsAppCloudConfig = () => resolveWhatsAppCloudConfig();

  constructor(
    @InjectRepository(WhatsAppCloudWebhookEvent, 'data')
    private readonly events: Repository<WhatsAppCloudWebhookEvent>,
    private readonly audit: AuditService,
    @Optional()
    @Inject(forwardRef(() => GeminiCloudInboundService))
    private readonly geminiCloudInbound?: GeminiCloudInboundService,
  ) {}

  async verifySubscription(query: Record<string, string>): Promise<WebhookHandleResult> {
    const config = this.configResolver();
    if (!config.enabled || !config.verifyToken) {
      return { status: 503, body: 'WhatsApp Cloud API disabled' };
    }
    const result = verifyMetaSubscribeChallenge({
      mode: query['hub.mode'],
      verifyToken: query['hub.verify_token'],
      challenge: query['hub.challenge'],
      expectedVerifyToken: config.verifyToken,
    });
    if (!result.ok) {
      this.logger.warn('Meta webhook verification rejected', { reason: result.reason });
      return { status: result.status, body: 'Verification failed' };
    }
    return { status: 200, body: result.challenge };
  }

  /**
   * Validate signature, acknowledge quickly, process asynchronously.
   * Returns the HTTP response Meta should receive immediately.
   */
  async receive(rawBody: string, signatureHeader: string | undefined): Promise<WebhookHandleResult> {
    const config = this.configResolver();
    if (!config.enabled) {
      return { status: 503, body: 'WhatsApp Cloud API disabled' };
    }
    if (!config.appSecret) {
      return { status: 503, body: 'App secret not configured' };
    }

    const verified = verifyMetaHubSignature(rawBody, signatureHeader, config.appSecret);
    if (!verified.ok) {
      this.logger.warn('Meta webhook signature rejected', { reason: verified.reason });
      return { status: 401, body: 'Invalid signature' };
    }

    let payload: MetaWebhookPayload;
    try {
      payload = JSON.parse(rawBody) as MetaWebhookPayload;
    } catch {
      return { status: 400, body: 'Malformed JSON' };
    }

    if (payload.object !== 'whatsapp_business_account') {
      // Meta may send other objects; acknowledge without processing.
      return { status: 200, body: 'EVENT_RECEIVED' };
    }

    const payloadHash = createHash('sha256').update(rawBody, 'utf8').digest('hex');
    // Ack first; process after response is committed by the controller via setImmediate.
    setImmediate(() => {
      void this.processPayload(payload, payloadHash).catch(err => {
        this.logger.error(
          'Failed to process Meta webhook payload',
          err instanceof Error ? err.message : String(err),
        );
      });
    });

    return { status: 200, body: 'EVENT_RECEIVED' };
  }

  /** Exposed for unit tests — processes a parsed payload synchronously. */
  async processPayload(payload: MetaWebhookPayload, payloadHash: string): Promise<void> {
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        if (change.field && change.field !== 'messages') continue;
        const value = change.value;
        if (!value || typeof value !== 'object') continue;

        for (const message of value.messages ?? []) {
          if (!message?.id) continue;
          const eventKey = `msg:${message.id}`;
          const inserted = await this.recordIfNew(eventKey, 'message', payloadHash);
          if (!inserted) continue;
          // Do not log message body / PII — only type and id suffix.
          this.logger.log('Inbound Cloud API message', {
            type: message.type ?? 'unknown',
            idSuffix: message.id.slice(-8),
          });
          await this.audit.logInfo(AuditAction.WHATSAPP_CLOUD_MESSAGE_RECEIVED, {
            metadata: {
              type: message.type ?? 'unknown',
              idSuffix: message.id.slice(-8),
            },
          });
          // Shared Gemini engine — fail-open; never blocks Meta ack path (already returned 200).
          if (message.from && message.type === 'text') {
            const body = typeof message.text?.body === 'string' ? message.text.body : '';
            void this.geminiCloudInbound
              ?.handleCloudMessage({
                waMessageId: message.id,
                from: message.from,
                text: body,
                timestamp: message.timestamp,
                type: message.type,
              })
              .catch(() => undefined);
          }
        }

        for (const status of value.statuses ?? []) {
          if (!status?.id || !status.status) continue;
          const eventKey = `status:${status.id}:${status.status}:${status.timestamp ?? ''}`;
          const inserted = await this.recordIfNew(eventKey, `status:${status.status}`, payloadHash);
          if (!inserted) continue;
          this.logger.log('Cloud API message status', {
            status: status.status,
            idSuffix: status.id.slice(-8),
            errorCode: status.errors?.[0]?.code,
          });
          await this.audit.logInfo(AuditAction.WHATSAPP_CLOUD_STATUS_RECEIVED, {
            metadata: {
              status: status.status,
              idSuffix: status.id.slice(-8),
              errorCode: status.errors?.[0]?.code,
            },
          });
        }
      }
    }
  }

  private async recordIfNew(eventKey: string, eventType: string, payloadHash: string): Promise<boolean> {
    const row = this.events.create({
      id: randomUUID(),
      eventKey: eventKey.slice(0, 512),
      eventType: eventType.slice(0, 64),
      payloadHash,
    });
    try {
      await this.events.insert(row);
      return true;
    } catch (err) {
      if (isUniqueViolation(err)) return false;
      throw err;
    }
  }
}

function isUniqueViolation(err: unknown): boolean {
  if (!(err instanceof QueryFailedError)) return false;
  const driver = err as QueryFailedError & { driverError?: { code?: string; errno?: number } };
  const code = driver.driverError?.code;
  // Postgres unique_violation = 23505; better-sqlite3 SQLITE_CONSTRAINT = errno 19 / code 'SQLITE_CONSTRAINT*'
  if (code === '23505') return true;
  if (typeof code === 'string' && code.startsWith('SQLITE_CONSTRAINT')) return true;
  const message = String(err.message ?? '');
  return /unique|UNIQUE|duplicate/i.test(message);
}
