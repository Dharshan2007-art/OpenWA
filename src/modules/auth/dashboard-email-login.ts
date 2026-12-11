import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/**
 * Dashboard email/password login is configured entirely from process env
 * (`DASHBOARD_LOGIN_EMAIL`, `DASHBOARD_LOGIN_PASSWORD_HASH`, `DASHBOARD_LOGIN_API_KEY`).
 * There is no interactive first-time email signup.
 *
 * Password hash format: `<16-byte-salt-hex>:<64-byte-scrypt-digest-hex>`
 * (32 hex + ':' + 128 hex), verified with Node `scryptSync(password, salt, 64)`
 * using default scrypt parameters.
 */

export type DashboardEmailLoginRejectReason =
  | 'email_not_configured'
  | 'api_key_not_configured'
  | 'hash_not_configured'
  | 'hash_malformed'
  | 'email_mismatch'
  | 'password_missing'
  | 'password_too_long'
  | 'password_mismatch';

const SALT_HEX_RE = /^[a-f0-9]{32}$/i;
const DIGEST_HEX_RE = /^[a-f0-9]{128}$/i;
export const MIN_DASHBOARD_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 1024;
export const DASHBOARD_PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

/** Strip one layer of wrapping single/double quotes (common when pasting into host env UIs). */
export function stripWrappingQuotes(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const start = trimmed[0];
    const end = trimmed[trimmed.length - 1];
    if ((start === '"' && end === '"') || (start === "'" && end === "'")) {
      return trimmed.slice(1, -1).trim();
    }
  }
  return trimmed;
}

/**
 * Normalize configured/submitted dashboard emails for comparison.
 * Strips wrapping quotes, Unicode whitespace / zero-width paste artifacts, and lowercases.
 * NFKC collapses fullwidth punctuation (e.g. ï¼ ) that can sneak in from mobile paste.
 */
export function normalizeDashboardLoginEmail(raw: string | undefined): string {
  if (typeof raw !== 'string') return '';
  return stripWrappingQuotes(raw)
    .normalize('NFKC')
    .replace(/\s*@\s*/g, '@')
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
    .trim()
    .toLowerCase();
}

/** Safe mismatch diagnostics â€” never includes email local-parts or domains. */
export function describeDashboardEmailMismatch(
  configuredEmail: string | undefined,
  submittedEmail: unknown,
): {
  configuredPresent: boolean;
  submittedPresent: boolean;
  configuredLen: number;
  submittedLen: number;
  lengthsEqual: boolean;
  bothHaveAt: boolean;
} {
  const configured = normalizeDashboardLoginEmail(configuredEmail);
  const submitted =
    typeof submittedEmail === 'string' ? normalizeDashboardLoginEmail(submittedEmail) : '';
  return {
    configuredPresent: configured.length > 0,
    submittedPresent: submitted.length > 0,
    configuredLen: configured.length,
    submittedLen: submitted.length,
    lengthsEqual: configured.length === submitted.length,
    bothHaveAt: configured.includes('@') && submitted.includes('@'),
  };
}

export function readDashboardLoginPasswordHash(raw: string | undefined): string {
  if (typeof raw !== 'string') return '';
  return stripWrappingQuotes(raw);
}

export function readDashboardLoginApiKey(raw: string | undefined): string {
  if (typeof raw !== 'string') return '';
  return stripWrappingQuotes(raw);
}

/**
 * Resolve the raw ADMIN API key used after a successful email/password check.
 * Prefer `DASHBOARD_LOGIN_API_KEY`; fall back to `API_MASTER_KEY` (the stable secret used by
 * first-boot seeding). Both are quote-stripped. Returns unique candidates in preference order
 * so a mismatched login-key env can still authenticate against a master-seeded admin row.
 */
export function resolveDashboardLoginApiKeyCandidates(
  dashboardLoginApiKey: string | undefined,
  apiMasterKey: string | undefined,
): string[] {
  const preferred = readDashboardLoginApiKey(dashboardLoginApiKey);
  const master = readDashboardLoginApiKey(apiMasterKey);
  const out: string[] = [];
  if (preferred) out.push(preferred);
  if (master && master !== preferred) out.push(master);
  return out;
}

/** True when both env values are set and equal after normalization; false when both set and differ; null if either unset. */
export function dashboardLoginApiKeyMatchesMaster(
  dashboardLoginApiKey: string | undefined,
  apiMasterKey: string | undefined,
): boolean | null {
  const preferred = readDashboardLoginApiKey(dashboardLoginApiKey);
  const master = readDashboardLoginApiKey(apiMasterKey);
  if (!preferred || !master) return null;
  return preferred === master;
}

export function parseDashboardPasswordHash(
  hash: string,
): { ok: true; saltHex: string; digestHex: string } | { ok: false } {
  const parts = hash.split(':');
  if (parts.length !== 2) return { ok: false };
  const [saltHex, digestHex] = parts;
  if (!SALT_HEX_RE.test(saltHex) || !DIGEST_HEX_RE.test(digestHex)) return { ok: false };
  return { ok: true, saltHex, digestHex };
}

/**
 * Validate email/password against configured env values.
 * Does not touch the API key â€” callers validate ADMIN key separately after this succeeds.
 * Never returns secret material; only a reject reason for safe diagnostics.
 */
export function evaluateDashboardEmailPassword(input: {
  configuredEmail: string | undefined;
  configuredHash: string | undefined;
  configuredApiKey: string | undefined;
  submittedEmail: unknown;
  submittedPassword: unknown;
}): { ok: true } | { ok: false; reason: DashboardEmailLoginRejectReason } {
  const configuredEmail = normalizeDashboardLoginEmail(input.configuredEmail);
  const configuredHash = readDashboardLoginPasswordHash(input.configuredHash);
  const configuredApiKey = readDashboardLoginApiKey(input.configuredApiKey);

  if (!configuredEmail) return { ok: false, reason: 'email_not_configured' };
  if (!configuredApiKey) return { ok: false, reason: 'api_key_not_configured' };
  if (!configuredHash) return { ok: false, reason: 'hash_not_configured' };

  const parsed = parseDashboardPasswordHash(configuredHash);
  if (!parsed.ok) return { ok: false, reason: 'hash_malformed' };

  const email =
    typeof input.submittedEmail === 'string' ? normalizeDashboardLoginEmail(input.submittedEmail) : '';
  const password = typeof input.submittedPassword === 'string' ? input.submittedPassword : '';

  if (!email || email !== configuredEmail) return { ok: false, reason: 'email_mismatch' };
  if (!password) return { ok: false, reason: 'password_missing' };
  if (password.length > MAX_PASSWORD_LENGTH) return { ok: false, reason: 'password_too_long' };

  const salt = Buffer.from(parsed.saltHex, 'hex');
  const expected = Buffer.from(parsed.digestHex, 'hex');
  const actual = scryptSync(password, salt, 64);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return { ok: false, reason: 'password_mismatch' };
  }

  return { ok: true };
}

/** Build a `salt:hash` value the same way operators should for DASHBOARD_LOGIN_PASSWORD_HASH. */
export function hashDashboardPassword(password: string, salt: Buffer = randomBytes(16)): string {
  if (salt.length !== 16) {
    throw new Error('Dashboard password salt must be 16 bytes');
  }
  const digest = scryptSync(password, salt, 64);
  return `${salt.toString('hex')}:${digest.toString('hex')}`;
}

export type DashboardPasswordPolicyReject =
  | 'password_missing'
  | 'password_too_short'
  | 'password_too_long'
  | 'password_mismatch_confirm';

/** Enforce dashboard password policy for reset / future signup flows. */
export function evaluateDashboardPasswordPolicy(
  password: unknown,
  confirmPassword?: unknown,
): { ok: true; password: string } | { ok: false; reason: DashboardPasswordPolicyReject } {
  if (typeof password !== 'string' || !password) return { ok: false, reason: 'password_missing' };
  if (password.length < MIN_DASHBOARD_PASSWORD_LENGTH) return { ok: false, reason: 'password_too_short' };
  if (password.length > MAX_PASSWORD_LENGTH) return { ok: false, reason: 'password_too_long' };
  if (confirmPassword !== undefined && password !== confirmPassword) {
    return { ok: false, reason: 'password_mismatch_confirm' };
  }
  return { ok: true, password };
}

/** Prefer a durable DB override hash when present; otherwise the env hash. */
export function resolveEffectiveDashboardPasswordHash(
  envHash: string | undefined,
  dbHash: string | null | undefined,
): string {
  const fromDb = typeof dbHash === 'string' ? readDashboardLoginPasswordHash(dbHash) : '';
  if (fromDb) return fromDb;
  return readDashboardLoginPasswordHash(envHash);
}

export function createDashboardPasswordResetToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashDashboardPasswordResetToken(rawToken: string, pepper?: string): string {
  // Same peppered SHA/HMAC construction as API keys / browser sessions.
  return pepper
    ? createHmac('sha256', pepper).update(rawToken).digest('hex')
    : createHash('sha256').update(rawToken).digest('hex');
}
