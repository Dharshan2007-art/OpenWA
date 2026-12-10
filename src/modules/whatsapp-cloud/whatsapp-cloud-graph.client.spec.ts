import { HttpException, UnauthorizedException } from '@nestjs/common';
import { WhatsAppCloudGraphClient } from './whatsapp-cloud-graph.client';

function readyClient(fetchImpl: jest.Mock) {
  const client = new WhatsAppCloudGraphClient();
  client.fetchImpl = fetchImpl as unknown as typeof fetch;
  client.sleep = async () => undefined;
  client.configResolver = () => ({
    enabled: true,
    version: 'v22.0',
    accessToken: 'tok',
    phoneNumberId: 'pnid',
    businessAccountId: 'waba',
    appSecret: 'sec',
    verifyToken: 'ver',
    webhookPath: '/whatsapp-cloud/webhook',
  });
  return client;
}

describe('WhatsAppCloudGraphClient', () => {
  it('sends a text message payload', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () =>
        JSON.stringify({
          messaging_product: 'whatsapp',
          contacts: [{ input: '1', wa_id: '1' }],
          messages: [{ id: 'wamid.OUT' }],
        }),
    });
    const client = readyClient(fetchImpl);
    const result = await client.sendMessage({
      messaging_product: 'whatsapp',
      to: '15551234567',
      type: 'text',
      text: { body: 'hello' },
    });
    expect(result.messages[0].id).toBe('wamid.OUT');
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://graph.facebook.com/v22.0/pnid/messages',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('sends a template message payload', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () =>
        JSON.stringify({
          messaging_product: 'whatsapp',
          contacts: [],
          messages: [{ id: 'wamid.TPL' }],
        }),
    });
    const client = readyClient(fetchImpl);
    const result = await client.sendMessage({
      messaging_product: 'whatsapp',
      to: '15551234567',
      type: 'template',
      template: { name: 'hello_world', language: { code: 'en_US' } },
    });
    expect(result.messages[0].id).toBe('wamid.TPL');
  });

  it('maps expired token errors to UnauthorizedException', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      headers: { get: () => null },
      text: async () => JSON.stringify({ error: { message: 'Session has expired', code: 190 } }),
    });
    const client = readyClient(fetchImpl);
    await expect(client.sendMessage({ to: '1', type: 'text' })).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('retries rate limits then throws', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: { get: () => '0' },
        text: async () => JSON.stringify({ error: { message: 'rate limit', code: 4 } }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: { get: () => '0' },
        text: async () => JSON.stringify({ error: { message: 'rate limit', code: 4 } }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: { get: () => '0' },
        text: async () => JSON.stringify({ error: { message: 'rate limit', code: 4 } }),
      });
    const client = readyClient(fetchImpl);
    await expect(client.sendMessage({ to: '1', type: 'text' })).rejects.toBeInstanceOf(HttpException);
    expect(fetchImpl).toHaveBeenCalledTimes(3); // initial + 2 retries
  });

  it('refuses when Cloud API is disabled', async () => {
    const client = new WhatsAppCloudGraphClient();
    client.configResolver = () => ({
      enabled: false,
      version: 'v22.0',
      accessToken: undefined,
      phoneNumberId: undefined,
      businessAccountId: undefined,
      appSecret: undefined,
      verifyToken: undefined,
      webhookPath: '/whatsapp-cloud/webhook',
    });
    await expect(client.sendMessage({ to: '1' })).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'WHATSAPP_CLOUD_DISABLED' }),
    });
  });
});
