import { GeminiAiInboundService } from './gemini-ai-inbound.service';
import { InboundReplyCoordinator } from '../automation/inbound-reply-coordinator.service';

describe('GeminiAiInboundService handover gate', () => {
  it('skips rules and AI when human handover is active (Baileys)', async () => {
    const evaluateInbound = jest.fn(async () => undefined);
    const handleInbound = jest.fn(async () => ({ handled: true, replyText: 'nope' }));
    const orchestrator = {
      getConfig: jest.fn(async () => ({ enabled: true, replyPriority: 'rules_then_ai' })),
      getReplyPriority: jest.fn(() => 'rules_then_ai'),
      shouldRunAi: jest.fn(() => true),
      isAiHandoverBlocked: jest.fn(async () => true),
      handleInbound,
    };
    const service = new GeminiAiInboundService(
      orchestrator as never,
      new InboundReplyCoordinator(),
      { evaluateInbound } as never,
      undefined,
    );

    await service.handleSessionInbound('s1', {
      id: 'wamid.1',
      chatId: 'alice@c.us',
      fromMe: false,
      body: 'hello',
      timestamp: Math.floor(Date.now() / 1000),
    });

    expect(orchestrator.isAiHandoverBlocked).toHaveBeenCalledWith('session:s1', 'alice@c.us');
    expect(evaluateInbound).not.toHaveBeenCalled();
    expect(handleInbound).not.toHaveBeenCalled();
  });

  it('allows AI for other customers when only one chat is handed over', async () => {
    const handleInbound = jest.fn(async () => ({ handled: true, replyText: 'AI reply' }));
    const orchestrator = {
      getConfig: jest.fn(async () => ({ enabled: true, replyPriority: 'ai_only' })),
      getReplyPriority: jest.fn(() => 'ai_only'),
      shouldRunAi: jest.fn(() => true),
      isAiHandoverBlocked: jest.fn(async (_ck: string, customerKey: string) => customerKey === 'taken@c.us'),
      handleInbound,
    };
    const service = new GeminiAiInboundService(
      orchestrator as never,
      new InboundReplyCoordinator(),
      undefined,
      undefined,
    );

    await service.handleSessionInbound('s1', {
      id: 'wamid.2',
      chatId: 'free@c.us',
      fromMe: false,
      body: 'courses?',
      timestamp: Math.floor(Date.now() / 1000),
    });

    expect(handleInbound).toHaveBeenCalledWith(
      expect.objectContaining({ customerKey: 'free@c.us', connectionKey: 'session:s1' }),
    );
  });
});
