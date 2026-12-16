import { createHmac } from 'node:crypto';
import { QueryFailedError } from 'typeorm';
import { WhatsAppCloudWebhookService } from './whatsapp-cloud-webhook.service';
import { AuditAction } from '../audit/entities/audit-log.entity';

function makeService() {
  const insert = jest.fn().mockResolvedValue(undefined);
  const create = jest.fn((row: unknown) => row);
  const events = { insert, create } as never;
  const audit = {
    logInfo: jest.fn().mockResolvedValue(null),
    logWarn: jest.fn().mockResolvedValue(null),
  };
  const service = new WhatsAppCloudWebhookService(events, audit as never);
  service.configResolver = () => ({
    enabled: true,
    version: 'v22.0',
    accessToken: 'token',
    phoneNumberId: '123',
    businessAccountId: '456',
    appSecret: 'app-secret',
    verifyToken: 'verify-token',
    webhookPath: '/whatsapp-cloud/webhook',
  });
  return { service, insert, audit };
}

describe('WhatsAppCloudWebhookService', () => {
  it('verifies a valid Meta GET challenge', async () => {
    const { service } = makeService();
    const result = await service.verifySubscription({
      'hub.mode': 'subscribe',
      'hub.verify_token': 'verify-token',
      'hub.challenge': 'challenge-99',
    });
    expect(result).toEqual({ status: 200, body: 'challenge-99' });
  });

  it('rejects an invalid verify token on GET', async () => {
    const { service } = makeService();
    const result = await service.verifySubscription({
      'hub.mode': 'subscribe',
      'hub.verify_token': 'nope',
      'hub.challenge': 'x',
    });
    expect(result.status).toBe(403);
    expect(result.body).toBe('Verification failed');
    expect(result.body).not.toContain('nope');
    expect(result.body).not.toContain('verify-token');
  });

  it('rejects a GET challenge when hub parameters are missing', async () => {
    const { service } = makeService();
    const result = await service.verifySubscription({
      'hub.mode': '',
      'hub.verify_token': '',
      'hub.challenge': '',
    });
    expect(result.status).toBe(403);
    expect(result.body).toBe('Verification failed');
  });

  it('returns the raw challenge and nothing else on success', async () => {
    const { service } = makeService();
    const result = await service.verifySubscription({
      'hub.mode': 'subscribe',
      'hub.verify_token': 'verify-token',
      'hub.challenge': 'challenge with spaces',
    });
    expect(result).toEqual({ status: 200, body: 'challenge with spaces' });
  });

  it('rejects an invalid POST signature', async () => {
    const { service } = makeService();
    const result = await service.receive('{}', 'sha256=deadbeef');
    expect(result.status).toBe(401);
  });

  it('rejects malformed JSON after a valid signature', async () => {
    const { service } = makeService();
    const raw = '{not-json';
    const sig = `sha256=${createHmac('sha256', 'app-secret').update(raw, 'utf8').digest('hex')}`;
    const result = await service.receive(raw, sig);
    expect(result.status).toBe(400);
  });

  it('accepts a signed inbound message and processes asynchronously', async () => {
    const { service, audit } = makeService();
    const payload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'waba',
          changes: [
            {
              field: 'messages',
              value: {
                messages: [{ from: '15551234567', id: 'wamid.ABC', timestamp: '1', type: 'text', text: { body: 'hi' } }],
              },
            },
          ],
        },
      ],
    };
    const raw = JSON.stringify(payload);
    const sig = `sha256=${createHmac('sha256', 'app-secret').update(raw, 'utf8').digest('hex')}`;
    const result = await service.receive(raw, sig);
    expect(result).toEqual({ status: 200, body: 'EVENT_RECEIVED' });

    await new Promise(r => setImmediate(r));
    await new Promise(r => setImmediate(r));

    expect(audit.logInfo).toHaveBeenCalledWith(
      AuditAction.WHATSAPP_CLOUD_MESSAGE_RECEIVED,
      expect.objectContaining({
        metadata: expect.objectContaining({ type: 'text' }),
      }),
    );
    // Body must never appear in audit metadata.
    const meta = (audit.logInfo as jest.Mock).mock.calls[0][1].metadata;
    expect(JSON.stringify(meta)).not.toContain('hi');
  });

  it('handles delivery/read/failure status events', async () => {
    const { service, audit } = makeService();
    const payload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                statuses: [
                  { id: 'wamid.1', status: 'sent', timestamp: '1' },
                  { id: 'wamid.1', status: 'delivered', timestamp: '2' },
                  { id: 'wamid.1', status: 'read', timestamp: '3' },
                  { id: 'wamid.2', status: 'failed', timestamp: '4', errors: [{ code: 131026 }] },
                ],
              },
            },
          ],
        },
      ],
    };
    await service.processPayload(payload, 'hash');
    expect(audit.logInfo).toHaveBeenCalledTimes(4);
    expect(audit.logInfo).toHaveBeenCalledWith(
      AuditAction.WHATSAPP_CLOUD_STATUS_RECEIVED,
      expect.objectContaining({ metadata: expect.objectContaining({ status: 'failed' }) }),
    );
  });

  it('skips duplicate webhook events', async () => {
    const { service, insert, audit } = makeService();
    const uniqueErr = new QueryFailedError('INSERT', [], Object.assign(new Error('UNIQUE'), { code: '23505' }));
    insert.mockRejectedValueOnce(uniqueErr);

    await service.processPayload(
      {
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                field: 'messages',
                value: { messages: [{ id: 'wamid.DUP', type: 'text' }] },
              },
            ],
          },
        ],
      },
      'hash',
    );
    expect(audit.logInfo).not.toHaveBeenCalled();
  });

  it('returns 503 when Cloud API is disabled', async () => {
    const { service } = makeService();
    service.configResolver = () => ({
      enabled: false,
      version: 'v22.0',
      accessToken: undefined,
      phoneNumberId: undefined,
      businessAccountId: undefined,
      appSecret: undefined,
      verifyToken: undefined,
      webhookPath: '/whatsapp-cloud/webhook',
    });
    const result = await service.verifySubscription({
      'hub.mode': 'subscribe',
      'hub.verify_token': 'verify-token',
      'hub.challenge': 'should-not-echo',
    });
    expect(result.status).toBe(503);
    expect(result.body).toBe('WhatsApp Cloud API disabled');
    expect(result.body).not.toContain('verify-token');
    expect(result.body).not.toContain('should-not-echo');
  });
});
