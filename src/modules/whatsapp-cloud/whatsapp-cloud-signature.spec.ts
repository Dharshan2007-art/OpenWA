import { createHmac } from 'node:crypto';
import {
  metaHubParamsFromUrl,
  verifyMetaHubSignature,
  verifyMetaSubscribeChallenge,
} from './whatsapp-cloud-signature';

describe('verifyMetaHubSignature', () => {
  const secret = 'test-app-secret';
  const body = '{"object":"whatsapp_business_account","entry":[]}';

  it('accepts a valid X-Hub-Signature-256', () => {
    const digest = createHmac('sha256', secret).update(body, 'utf8').digest('hex');
    expect(verifyMetaHubSignature(body, `sha256=${digest}`, secret)).toEqual({ ok: true });
  });

  it('rejects an invalid signature', () => {
    const result = verifyMetaHubSignature(body, `sha256=${'a'.repeat(64)}`, secret);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('signature mismatch');
  });

  it('rejects a missing signature header', () => {
    expect(verifyMetaHubSignature(body, undefined, secret).ok).toBe(false);
  });

  it('rejects a wrong prefix', () => {
    const digest = createHmac('sha256', secret).update(body, 'utf8').digest('hex');
    expect(verifyMetaHubSignature(body, `sha1=${digest}`, secret).ok).toBe(false);
  });

  it('rejects when app secret is empty', () => {
    expect(verifyMetaHubSignature(body, 'sha256=abc', '').ok).toBe(false);
  });
});

describe('verifyMetaSubscribeChallenge', () => {
  const expected = 'my-verify-token';

  it('returns the challenge for a valid subscribe request', () => {
    expect(
      verifyMetaSubscribeChallenge({
        mode: 'subscribe',
        verifyToken: expected,
        challenge: '12345',
        expectedVerifyToken: expected,
      }),
    ).toEqual({ ok: true, challenge: '12345' });
  });

  it('rejects an invalid verify token', () => {
    const result = verifyMetaSubscribeChallenge({
      mode: 'subscribe',
      verifyToken: 'wrong',
      challenge: '12345',
      expectedVerifyToken: expected,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
  });

  it('rejects an unsupported hub.mode', () => {
    const result = verifyMetaSubscribeChallenge({
      mode: 'unsubscribe',
      verifyToken: expected,
      challenge: '12345',
      expectedVerifyToken: expected,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(403);
      expect(result.reason).toMatch(/hub\.mode/);
    }
  });

  it('rejects a missing challenge', () => {
    const result = verifyMetaSubscribeChallenge({
      mode: 'subscribe',
      verifyToken: expected,
      challenge: '',
      expectedVerifyToken: expected,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
  });
});

describe('metaHubParamsFromUrl', () => {
  it('reads dotted hub.mode, hub.verify_token, and hub.challenge keys', () => {
    expect(
      metaHubParamsFromUrl(
        '/api/whatsapp-cloud/webhook?hub.mode=subscribe&hub.verify_token=verify-token&hub.challenge=1158201444',
      ),
    ).toEqual({
      'hub.mode': 'subscribe',
      'hub.verify_token': 'verify-token',
      'hub.challenge': '1158201444',
    });
  });

  it('returns empty strings when the query parameters are missing', () => {
    expect(metaHubParamsFromUrl('/api/whatsapp-cloud/webhook')).toEqual({
      'hub.mode': '',
      'hub.verify_token': '',
      'hub.challenge': '',
    });
  });
});
