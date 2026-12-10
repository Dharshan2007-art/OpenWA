import {
  BadRequestException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createLogger } from '../../common/services/logger.service';
import {
  resolveWhatsAppCloudConfig,
  WHATSAPP_CLOUD_GRAPH_HOST,
  type WhatsAppCloudConfig,
} from './whatsapp-cloud.config';

export interface GraphSendResult {
  messagingProduct: string;
  contacts: Array<{ input: string; wa_id: string }>;
  messages: Array<{ id: string }>;
}

export interface GraphErrorBody {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
    error_user_title?: string;
    error_user_msg?: string;
  };
}

const MAX_TRANSIENT_RETRIES = 2;
const BASE_RETRY_MS = 500;

@Injectable()
export class WhatsAppCloudGraphClient {
  private readonly logger = createLogger('WhatsAppCloudGraph');

  /** Overridable in unit tests. */
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis);
  sleep: (ms: number) => Promise<void> = ms => new Promise(r => setTimeout(r, ms));
  configResolver: () => WhatsAppCloudConfig = () => resolveWhatsAppCloudConfig();

  getConfig(): WhatsAppCloudConfig {
    return this.configResolver();
  }

  async sendMessage(payload: Record<string, unknown>, idempotencyKey?: string): Promise<GraphSendResult> {
    const config = this.requireReadyConfig();
    const url = `${WHATSAPP_CLOUD_GRAPH_HOST}/${config.version}/${config.phoneNumberId}/messages`;
    return this.postJson<GraphSendResult>(url, payload, config.accessToken!, idempotencyKey);
  }

  async testConnection(): Promise<{ ok: boolean; phoneNumberId: string; displayPhoneNumber?: string }> {
    const config = this.requireReadyConfig();
    const fields = 'id,display_phone_number,verified_name,quality_rating';
    const url = `${WHATSAPP_CLOUD_GRAPH_HOST}/${config.version}/${config.phoneNumberId}?fields=${fields}`;
    const data = await this.getJson<{
      id?: string;
      display_phone_number?: string;
      verified_name?: string;
      quality_rating?: string;
    }>(url, config.accessToken!);
    return {
      ok: true,
      phoneNumberId: data.id ?? config.phoneNumberId!,
      displayPhoneNumber: data.display_phone_number,
    };
  }

  private requireReadyConfig(): WhatsAppCloudConfig {
    const config = this.configResolver();
    if (!config.enabled) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        code: 'WHATSAPP_CLOUD_DISABLED',
        message: 'WhatsApp Cloud API is disabled. Set WHATSAPP_CLOUD_API_ENABLED=true after configuring secrets.',
      });
    }
    if (!config.accessToken || !config.phoneNumberId) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        code: 'WHATSAPP_CLOUD_NOT_CONFIGURED',
        message: 'WhatsApp Cloud API credentials are incomplete. Configure them in the host environment.',
      });
    }
    return config;
  }

  private async postJson<T>(
    url: string,
    body: Record<string, unknown>,
    accessToken: string,
    idempotencyKey?: string,
  ): Promise<T> {
    let attempt = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      };
      if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

      const response = await this.fetchImpl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      const text = await response.text();
      if (response.ok) {
        return safeParseJson<T>(text);
      }

      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < MAX_TRANSIENT_RETRIES) {
        const retryAfter = parseRetryAfterMs(response.headers.get('retry-after'));
        const delay = retryAfter ?? BASE_RETRY_MS * 2 ** attempt;
        this.logger.warn('Transient Meta Graph API error; retrying', {
          status: response.status,
          attempt,
          delayMs: delay,
          // Never log body/token — only Meta error code if present.
          code: peekErrorCode(text),
        });
        attempt += 1;
        await this.sleep(delay);
        continue;
      }

      throw this.mapError(response.status, text);
    }
  }

  private async getJson<T>(url: string, accessToken: string): Promise<T> {
    const response = await this.fetchImpl(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const text = await response.text();
    if (response.ok) return safeParseJson<T>(text);
    throw this.mapError(response.status, text);
  }

  private mapError(status: number, text: string): HttpException {
    const parsed = peekError(text);
    const message =
      parsed?.error?.error_user_msg ||
      parsed?.error?.message ||
      'WhatsApp Cloud API request failed';
    const code = parsed?.error?.code;
    const payload = {
      statusCode: status,
      code: status === 401 || status === 403 ? 'WHATSAPP_CLOUD_TOKEN_INVALID' : 'WHATSAPP_CLOUD_API_ERROR',
      message,
      metaCode: code,
      metaType: parsed?.error?.type,
      // fbtrace_id is useful for Meta support; not a secret.
      fbtraceId: parsed?.error?.fbtrace_id,
    };

    if (status === 401 || status === 403) {
      return new UnauthorizedException(payload);
    }
    if (status === 400) {
      return new BadRequestException(payload);
    }
    if (status === 429) {
      return new HttpException({ ...payload, code: 'WHATSAPP_CLOUD_RATE_LIMITED' }, 429);
    }
    return new HttpException(payload, status >= 400 && status < 600 ? status : 502);
  }
}

function safeParseJson<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpException(
      { statusCode: 502, code: 'WHATSAPP_CLOUD_BAD_RESPONSE', message: 'Meta returned a non-JSON response' },
      502,
    );
  }
}

function peekError(text: string): GraphErrorBody | null {
  try {
    return JSON.parse(text) as GraphErrorBody;
  } catch {
    return null;
  }
}

function peekErrorCode(text: string): number | undefined {
  return peekError(text)?.error?.code;
}

function parseRetryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 30_000);
  const date = Date.parse(header);
  if (Number.isFinite(date)) {
    const ms = date - Date.now();
    return ms > 0 ? Math.min(ms, 30_000) : undefined;
  }
  return undefined;
}
