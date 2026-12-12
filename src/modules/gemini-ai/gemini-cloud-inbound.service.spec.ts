import { GeminiCloudInboundService } from './gemini-cloud-inbound.service';
import { CLOUD_CONNECTION_KEY } from './gemini-ai.env';

describe('GeminiCloudInboundService', () => {
  it('does not send Cloud WhatsApp when handover blocks AI', async () => {
    const sendText = jest.fn(async () => undefined);
    const handleInbound = jest.fn(async () => ({ handled: false, reason: 'handover' }));
    const service = new GeminiCloudInboundService(
      { handleInbound } as never,
      { sendText } as never,
    );

    await service.handleCloudMessage({
      waMessageId: 'wamid.cloud.1',
      from: '15551234567',
      text: 'hello',
      type: 'text',
      timestamp: String(Math.floor(Date.now() / 1000)),
    });

    expect(handleInbound).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionKey: CLOUD_CONNECTION_KEY,
        customerKey: '15551234567',
      }),
    );
    expect(sendText).not.toHaveBeenCalled();
  });

  it('sends Cloud text only when orchestrator returns a reply', async () => {
    const sendText = jest.fn(async () => undefined);
    const service = new GeminiCloudInboundService(
      {
        handleInbound: jest.fn(async () => ({ handled: true, replyText: 'Welcome' })),
      } as never,
      { sendText } as never,
    );

    await service.handleCloudMessage({
      waMessageId: 'wamid.cloud.2',
      from: '15557654321',
      text: 'hi',
      type: 'text',
    });

    expect(sendText).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '15557654321',
        body: 'Welcome',
        idempotencyKey: 'gemini:wamid.cloud.2',
      }),
    );
  });
});
