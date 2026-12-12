/**
 * Default model when GEMINI_MODEL / per-connection model is unset.
 * gemini-2.0-flash was shut down (2026-06-01). Prefer current stable Flash for new projects.
 * Cost-sensitive alternative: gemini-3.5-flash-lite
 */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

export type GeminiEnvConfig = {
  /** Master kill switch — AI stays off until true AND a connection config is enabled. */
  enabled: boolean;
  apiKeyConfigured: boolean;
  apiKey: string;
  model: string;
  requestTimeoutMs: number;
  maxOutputTokens: number;
  maxRequestsPerMinute: number;
  maxConcurrent: number;
};

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Read Gemini process-env. Never log `apiKey`.
 * When GEMINI_AI_ENABLED=true without a key, callers treat AI as unavailable (not a boot crash).
 */
export function resolveGeminiEnv(env: NodeJS.ProcessEnv = process.env): GeminiEnvConfig {
  const apiKey = (env.GEMINI_API_KEY ?? '').trim();
  return {
    enabled: env.GEMINI_AI_ENABLED === 'true',
    apiKeyConfigured: apiKey.length > 0,
    apiKey,
    model: (env.GEMINI_MODEL ?? '').trim() || DEFAULT_GEMINI_MODEL,
    requestTimeoutMs: parsePositiveInt(env.GEMINI_REQUEST_TIMEOUT_MS, 20_000),
    maxOutputTokens: parsePositiveInt(env.GEMINI_MAX_OUTPUT_TOKENS, 1024),
    maxRequestsPerMinute: parsePositiveInt(env.GEMINI_MAX_REQUESTS_PER_MINUTE, 30),
    maxConcurrent: parsePositiveInt(env.GEMINI_MAX_CONCURRENT, 2),
  };
}

export function sessionConnectionKey(sessionId: string): string {
  return `session:${sessionId}`;
}

export const CLOUD_CONNECTION_KEY = 'cloud:default';

export function isSessionConnectionKey(key: string): key is `session:${string}` {
  return key.startsWith('session:') && key.length > 'session:'.length;
}

export function sessionIdFromConnectionKey(key: string): string | null {
  return isSessionConnectionKey(key) ? key.slice('session:'.length) : null;
}
