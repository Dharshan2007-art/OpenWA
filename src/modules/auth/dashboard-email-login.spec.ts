import { randomBytes } from 'node:crypto';
import {
  dashboardLoginApiKeyMatchesMaster,
  describeDashboardEmailMismatch,
  evaluateDashboardEmailPassword,
  evaluateDashboardPasswordPolicy,
  hashDashboardPassword,
  hashDashboardPasswordResetToken,
  normalizeDashboardLoginEmail,
  parseDashboardPasswordHash,
  readDashboardLoginApiKey,
  readDashboardLoginPasswordHash,
  resolveDashboardLoginApiKeyCandidates,
  resolveEffectiveDashboardPasswordHash,
  stripWrappingQuotes,
} from './dashboard-email-login';

describe('dashboard-email-login', () => {
  const password = 'correct-horse-battery-staple';
  const salt = randomBytes(16);
  const hash = hashDashboardPassword(password, salt);
  const email = 'admin@aj-academy.example';
  const apiKey = 'owa_k1_' + 'a'.repeat(64);

  it('strips a single layer of wrapping quotes from env-like values', () => {
    expect(stripWrappingQuotes(`"${hash}"`)).toBe(hash);
    expect(stripWrappingQuotes(`'${email}'`)).toBe(email);
    expect(stripWrappingQuotes(`  ${hash}  `)).toBe(hash);
  });

  it('normalizes emails to trimmed lowercase and strips wrapping quotes', () => {
    expect(normalizeDashboardLoginEmail(` "Admin@AJ-Academy.Example" `)).toBe(email);
  });

  it('strips zero-width / NBSP paste artifacts and fullwidth at-signs from emails', () => {
    expect(normalizeDashboardLoginEmail(`\uFEFF${email}\u200B`)).toBe(email);
    expect(normalizeDashboardLoginEmail(`admin\u00A0@AJ-Academy.Example`)).toBe(email);
    expect(normalizeDashboardLoginEmail('Admin＠AJ-Academy.Example')).toBe(email);
  });

  it('accepts a newly configured email and rejects the previous dummy address', () => {
    const newEmail = 'real.ops@aj-academy.example';
    expect(
      evaluateDashboardEmailPassword({
        configuredEmail: newEmail,
        configuredHash: hash,
        configuredApiKey: apiKey,
        submittedEmail: newEmail,
        submittedPassword: password,
      }),
    ).toEqual({ ok: true });
    expect(
      evaluateDashboardEmailPassword({
        configuredEmail: newEmail,
        configuredHash: hash,
        configuredApiKey: apiKey,
        submittedEmail: 'dummy@example.com',
        submittedPassword: password,
      }),
    ).toEqual({ ok: false, reason: 'email_mismatch' });
  });

  it('falls back to the environment hash when no DB override exists for the new email', () => {
    expect(resolveEffectiveDashboardPasswordHash(hash, null)).toBe(hash);
    expect(resolveEffectiveDashboardPasswordHash(hash, undefined)).toBe(hash);
    expect(resolveEffectiveDashboardPasswordHash(hash, '')).toBe(hash);
  });

  it('prefers a password override hashed for the current configured email', () => {
    const override = hashDashboardPassword('override-password-value');
    expect(resolveEffectiveDashboardPasswordHash(hash, override)).toBe(override);
  });

  it('describeDashboardEmailMismatch exposes only safe length/shape flags', () => {
    const meta = describeDashboardEmailMismatch(email, 'other@example.com');
    expect(meta.configuredPresent).toBe(true);
    expect(meta.submittedPresent).toBe(true);
    expect(meta.lengthsEqual).toBe(false);
    expect(meta.bothHaveAt).toBe(true);
    expect(JSON.stringify(meta)).not.toContain('@');
  });

  it('parses a well-formed salt:hash password digest', () => {
    const parsed = parseDashboardPasswordHash(hash);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.saltHex).toHaveLength(32);
      expect(parsed.digestHex).toHaveLength(128);
    }
  });

  it('rejects a malformed hash', () => {
    expect(parseDashboardPasswordHash('not-a-hash').ok).toBe(false);
    expect(parseDashboardPasswordHash('abcd:efgh').ok).toBe(false);
    expect(parseDashboardPasswordHash(`${'a'.repeat(32)}:${'b'.repeat(127)}`).ok).toBe(false);
  });

  it('accepts valid credentials', () => {
    expect(
      evaluateDashboardEmailPassword({
        configuredEmail: email,
        configuredHash: hash,
        configuredApiKey: apiKey,
        submittedEmail: 'Admin@AJ-Academy.Example',
        submittedPassword: password,
      }),
    ).toEqual({ ok: true });
  });

  it('accepts a hash wrapped in quotes (Render paste artifact)', () => {
    expect(
      evaluateDashboardEmailPassword({
        configuredEmail: `"${email}"`,
        configuredHash: `"${hash}"`,
        configuredApiKey: `"${apiKey}"`,
        submittedEmail: email,
        submittedPassword: password,
      }),
    ).toEqual({ ok: true });
  });

  it('rejects an incorrect password', () => {
    expect(
      evaluateDashboardEmailPassword({
        configuredEmail: email,
        configuredHash: hash,
        configuredApiKey: apiKey,
        submittedEmail: email,
        submittedPassword: 'wrong-password',
      }),
    ).toEqual({ ok: false, reason: 'password_mismatch' });
  });

  it('rejects an incorrect email', () => {
    expect(
      evaluateDashboardEmailPassword({
        configuredEmail: email,
        configuredHash: hash,
        configuredApiKey: apiKey,
        submittedEmail: 'other@example.com',
        submittedPassword: password,
      }),
    ).toEqual({ ok: false, reason: 'email_mismatch' });
  });

  it('rejects a malformed hash with a dedicated reason', () => {
    expect(
      evaluateDashboardEmailPassword({
        configuredEmail: email,
        configuredHash: 'bad',
        configuredApiKey: apiKey,
        submittedEmail: email,
        submittedPassword: password,
      }),
    ).toEqual({ ok: false, reason: 'hash_malformed' });
  });

  it('rejects missing environment variables with dedicated reasons', () => {
    expect(
      evaluateDashboardEmailPassword({
        configuredEmail: undefined,
        configuredHash: hash,
        configuredApiKey: apiKey,
        submittedEmail: email,
        submittedPassword: password,
      }),
    ).toEqual({ ok: false, reason: 'email_not_configured' });

    expect(
      evaluateDashboardEmailPassword({
        configuredEmail: email,
        configuredHash: undefined,
        configuredApiKey: apiKey,
        submittedEmail: email,
        submittedPassword: password,
      }),
    ).toEqual({ ok: false, reason: 'hash_not_configured' });

    expect(
      evaluateDashboardEmailPassword({
        configuredEmail: email,
        configuredHash: hash,
        configuredApiKey: undefined,
        submittedEmail: email,
        submittedPassword: password,
      }),
    ).toEqual({ ok: false, reason: 'api_key_not_configured' });
  });

  it('rejects a missing or oversized password', () => {
    expect(
      evaluateDashboardEmailPassword({
        configuredEmail: email,
        configuredHash: hash,
        configuredApiKey: apiKey,
        submittedEmail: email,
        submittedPassword: '',
      }),
    ).toEqual({ ok: false, reason: 'password_missing' });

    expect(
      evaluateDashboardEmailPassword({
        configuredEmail: email,
        configuredHash: hash,
        configuredApiKey: apiKey,
        submittedEmail: email,
        submittedPassword: 'x'.repeat(1025),
      }),
    ).toEqual({ ok: false, reason: 'password_too_long' });
  });

  it('read helpers never return wrapping quotes', () => {
    expect(readDashboardLoginPasswordHash(`"${hash}"`)).toBe(hash);
    expect(readDashboardLoginApiKey(`'${apiKey}'`)).toBe(apiKey);
  });

  it('resolveDashboardLoginApiKeyCandidates prefers login key then distinct master key', () => {
    expect(resolveDashboardLoginApiKeyCandidates(apiKey, 'other-master')).toEqual([apiKey, 'other-master']);
    expect(resolveDashboardLoginApiKeyCandidates(`"${apiKey}"`, `'${apiKey}'`)).toEqual([apiKey]);
    expect(resolveDashboardLoginApiKeyCandidates(undefined, apiKey)).toEqual([apiKey]);
    expect(resolveDashboardLoginApiKeyCandidates(undefined, undefined)).toEqual([]);
    expect(dashboardLoginApiKeyMatchesMaster(apiKey, apiKey)).toBe(true);
    expect(dashboardLoginApiKeyMatchesMaster(apiKey, 'other')).toBe(false);
    expect(dashboardLoginApiKeyMatchesMaster(apiKey, undefined)).toBeNull();
  });

  it('password policy and effective hash helpers', () => {
    expect(evaluateDashboardPasswordPolicy('short')).toEqual({ ok: false, reason: 'password_too_short' });
    expect(evaluateDashboardPasswordPolicy('long-enough', 'nope')).toEqual({
      ok: false,
      reason: 'password_mismatch_confirm',
    });
    expect(evaluateDashboardPasswordPolicy('long-enough', 'long-enough')).toEqual({
      ok: true,
      password: 'long-enough',
    });
    expect(resolveEffectiveDashboardPasswordHash(hash, null)).toBe(hash);
    expect(resolveEffectiveDashboardPasswordHash(hash, `"${hash}"`)).toBe(hash);
    expect(hashDashboardPasswordResetToken('abc', 'pepper')).toHaveLength(64);
  });
});
