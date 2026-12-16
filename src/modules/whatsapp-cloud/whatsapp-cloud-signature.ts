import { createHmac } from 'node:crypto';
import { constantTimeEqual } from '../../common/security/constantTimeEqual';

/**
 * Verify Meta's X-Hub-Signature-256 header against the exact raw request body.
 *
 * Wire format: `sha256=<hex hmac of raw body with App Secret>`.
 * Comparison is constant-time via {@link constantTimeEqual}.
 */
export function verifyMetaHubSignature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  appSecret: string,
): { ok: boolean; reason?: string } {
  if (!appSecret) return { ok: false, reason: 'empty app secret' };
  if (!signatureHeader) return { ok: false, reason: 'missing X-Hub-Signature-256 header' };

  const trimmed = signatureHeader.trim();
  const prefix = 'sha256=';
  if (!trimmed.toLowerCase().startsWith(prefix)) {
    return { ok: false, reason: 'invalid signature prefix' };
  }
  const provided = trimmed.slice(prefix.length);
  if (!/^[0-9a-fA-F]+$/.test(provided) || provided.length !== 64) {
    return { ok: false, reason: 'invalid signature digest' };
  }

  const body = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
  const expected = createHmac('sha256', appSecret).update(body, 'utf8').digest('hex');
  // Compare with canonical lowercase hex so mixed-case headers still verify without
  // introducing a non-constant path on the digest itself.
  return constantTimeEqual(provided.toLowerCase(), expected)
    ? { ok: true }
    : { ok: false, reason: 'signature mismatch' };
}

/**
 * Meta webhook GET verification: mode must be `subscribe` and verify_token must match.
 */
export function verifyMetaSubscribeChallenge(input: {
  mode: string | undefined;
  verifyToken: string | undefined;
  challenge: string | undefined;
  expectedVerifyToken: string;
}): { ok: true; challenge: string } | { ok: false; reason: string; status: number } {
  if (!input.expectedVerifyToken) {
    return { ok: false, reason: 'verify token not configured', status: 503 };
  }
  if (input.mode !== 'subscribe') {
    return { ok: false, reason: 'unsupported hub.mode', status: 403 };
  }
  if (!input.verifyToken || !constantTimeEqual(input.verifyToken, input.expectedVerifyToken)) {
    return { ok: false, reason: 'verify token mismatch', status: 403 };
  }
  if (input.challenge === undefined || input.challenge === '') {
    return { ok: false, reason: 'missing hub.challenge', status: 403 };
  }
  return { ok: true, challenge: input.challenge };
}

/**
 * Read Meta's dotted hub.* query keys from the raw URL.
 * Express can nest `hub.mode` into `{ hub: { mode } }`, which makes `@Query('hub.mode')` undefined.
 * URLSearchParams keeps the literal keys Meta sends.
 */
export function metaHubParamsFromUrl(url: string): {
  'hub.mode': string;
  'hub.verify_token': string;
  'hub.challenge': string;
} {
  const query = url.includes('?') ? url.slice(url.indexOf('?') + 1).split('#')[0] : '';
  const params = new URLSearchParams(query);
  return {
    'hub.mode': params.get('hub.mode') ?? '',
    'hub.verify_token': params.get('hub.verify_token') ?? '',
    'hub.challenge': params.get('hub.challenge') ?? '',
  };
}
