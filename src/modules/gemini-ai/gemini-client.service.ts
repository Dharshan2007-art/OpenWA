import { Injectable } from '@nestjs/common';
import { createLogger } from '../../common/services/logger.service';
import { resolveGeminiEnv, type GeminiEnvConfig } from './gemini-ai.env';

export type GeminiGenerateInput = {
  model: string;
  systemInstruction: string;
  contents: Array<{ role: 'user' | 'model'; text: string }>;
  temperature?: number | null;
  maxOutputTokens?: number;
  timeoutMs?: number;
};

export type GeminiGenerateResult =
  | { ok: true; text: string; latencyMs: number; model: string }
  | {
      ok: false;
      reason: 'not_configured' | 'disabled' | 'timeout' | 'rate_limited' | 'quota' | 'invalid' | 'error';
      detail: string;
      latencyMs: number;
    };

type GenAiModule = typeof import('@google/genai');

/**
 * Thin wrapper around `@google/genai`. Failures never throw to callers of generate().
 * API key stays in process env only.
 */
@Injectable()
export class GeminiClientService {
  private readonly logger = createLogger('GeminiClient');
  private client: InstanceType<GenAiModule['GoogleGenAI']> | null = null;
  private clientKey: string | null = null;
  private readonly window: number[] = [];
  private inFlight = 0;
  private waitQueue: Array<() => void> = [];

  /** Overridable in unit tests. */
  envResolver: () => GeminiEnvConfig = () => resolveGeminiEnv();

  /** Inject a fake generateContent for unit tests. */
  generateContentOverride:
    | ((args: {
        model: string;
        contents: unknown;
        config: Record<string, unknown>;
      }) => Promise<{ text?: string }>)
    | null = null;

  isGloballyEnabled(): boolean {
    const env = this.envResolver();
    return env.enabled && env.apiKeyConfigured;
  }

  status(): { enabled: boolean; apiKeyConfigured: boolean; model: string } {
    const env = this.envResolver();
    return {
      enabled: env.enabled,
      apiKeyConfigured: env.apiKeyConfigured,
      model: env.model,
    };
  }

  async generate(input: GeminiGenerateInput): Promise<GeminiGenerateResult> {
    const env = this.envResolver();
    const started = Date.now();
    if (!env.enabled) {
      return { ok: false, reason: 'disabled', detail: 'GEMINI_AI_ENABLED is not true', latencyMs: 0 };
    }
    if (!env.apiKeyConfigured) {
      return { ok: false, reason: 'not_configured', detail: 'GEMINI_API_KEY is missing', latencyMs: 0 };
    }
    if (!this.consumeRate(env.maxRequestsPerMinute)) {
      return {
        ok: false,
        reason: 'rate_limited',
        detail: 'Global Gemini request rate limit exceeded',
        latencyMs: Date.now() - started,
      };
    }

    await this.acquireSlot(env.maxConcurrent);
    try {
      const timeoutMs = input.timeoutMs ?? env.requestTimeoutMs;
      const maxOutputTokens = input.maxOutputTokens ?? env.maxOutputTokens;
      const model = input.model || env.model;

      const contents = input.contents.map(c => ({
        role: c.role,
        parts: [{ text: c.text }],
      }));

      const config: Record<string, unknown> = {
        systemInstruction: input.systemInstruction,
        maxOutputTokens,
      };
      if (typeof input.temperature === 'number' && Number.isFinite(input.temperature)) {
        config.temperature = input.temperature;
      }

      // Bounded retries for transient provider failures only (timeout / rate limit).
      const maxAttempts = 3;
      let lastErr: unknown;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const text = await this.withTimeout(timeoutMs, async () => {
            if (this.generateContentOverride) {
              const r = await this.generateContentOverride({ model, contents, config });
              return (r.text ?? '').trim();
            }
            const ai = await this.getClient(env.apiKey);
            const response = await ai.models.generateContent({
              model,
              contents,
              config,
            });
            return String(response.text ?? '').trim();
          });

          if (!text) {
            return {
              ok: false,
              reason: 'invalid',
              detail: 'Empty model response',
              latencyMs: Date.now() - started,
            };
          }
          return { ok: true, text, latencyMs: Date.now() - started, model };
        } catch (err) {
          lastErr = err;
          const message = err instanceof Error ? err.message : String(err);
          const retryable = /timeout|aborted|AbortError|429|rate.?limit|RESOURCE_EXHAUSTED/i.test(message);
          if (!retryable || attempt >= maxAttempts) break;
          const backoffMs = Math.min(2_000, 250 * 2 ** (attempt - 1));
          await new Promise(r => setTimeout(r, backoffMs));
        }
      }

      const message = lastErr instanceof Error ? lastErr.message : String(lastErr ?? 'unknown');
      const latencyMs = Date.now() - started;
      if (/timeout|aborted|AbortError/i.test(message)) {
        return { ok: false, reason: 'timeout', detail: 'Gemini request timed out', latencyMs };
      }
      if (/quota|billing|exceeded your current quota/i.test(message)) {
        return { ok: false, reason: 'quota', detail: 'Gemini quota exhausted', latencyMs };
      }
      if (/429|rate.?limit|RESOURCE_EXHAUSTED/i.test(message)) {
        return { ok: false, reason: 'rate_limited', detail: 'Gemini rate limited', latencyMs };
      }
      if (/API[_ ]?key|UNAUTHENTICATED|401|403|invalid.*key/i.test(message)) {
        // Do not echo provider error text that might include key fragments.
        return { ok: false, reason: 'not_configured', detail: 'Gemini authentication failed', latencyMs };
      }
      this.logger.warn('Gemini generate failed', { error: message.slice(0, 200) });
      return { ok: false, reason: 'error', detail: message.slice(0, 200), latencyMs };
    } finally {
      this.releaseSlot();
    }
  }

  private async getClient(apiKey: string): Promise<InstanceType<GenAiModule['GoogleGenAI']>> {
    if (this.client && this.clientKey === apiKey) return this.client;
    const mod = await import('@google/genai');
    this.client = new mod.GoogleGenAI({ apiKey });
    this.clientKey = apiKey;
    return this.client;
  }

  private consumeRate(maxPerMinute: number): boolean {
    const now = Date.now();
    while (this.window.length && now - this.window[0] > 60_000) this.window.shift();
    if (this.window.length >= maxPerMinute) return false;
    this.window.push(now);
    return true;
  }

  private acquireSlot(maxConcurrent: number): Promise<void> {
    if (this.inFlight < maxConcurrent) {
      this.inFlight += 1;
      return Promise.resolve();
    }
    return new Promise(resolve => {
      this.waitQueue.push(() => {
        this.inFlight += 1;
        resolve();
      });
    });
  }

  private releaseSlot(): void {
    this.inFlight = Math.max(0, this.inFlight - 1);
    const next = this.waitQueue.shift();
    if (next) next();
  }

  private withTimeout<T>(ms: number, fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), ms);
      fn()
        .then(v => {
          clearTimeout(timer);
          resolve(v);
        })
        .catch(err => {
          clearTimeout(timer);
          reject(err);
        });
    });
  }
}
