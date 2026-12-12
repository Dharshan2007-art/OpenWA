import { GeminiOrchestratorService } from './gemini-orchestrator.service';
import { GeminiClientService } from './gemini-client.service';
import { InboundReplyCoordinator } from '../automation/inbound-reply-coordinator.service';

function repoMock<T extends object>(seed: T[] = []) {
  const rows = [...seed];
  return {
    rows,
    findOne: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
      return (
        rows.find(r => Object.entries(where).every(([k, v]) => (r as Record<string, unknown>)[k] === v)) ?? null
      );
    }),
    find: jest.fn(async () => rows.slice()),
    count: jest.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
      rows.filter(r => {
        if (!where) return true;
        return Object.entries(where).every(([k, v]) => (r as Record<string, unknown>)[k] === v);
      }).length,
    ),
    create: jest.fn((row: T) => row),
    save: jest.fn(async (row: T) => {
      rows.push(row);
      return row;
    }),
    delete: jest.fn(async () => ({ affected: 0 })),
  };
}

describe('GeminiOrchestratorService', () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ['GEMINI_AI_ENABLED', 'GEMINI_API_KEY', 'GEMINI_MODEL']) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    process.env.GEMINI_AI_ENABLED = 'true';
    process.env.GEMINI_API_KEY = 'test-key';
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  function build(overrides?: { config?: object | null }) {
    const client = new GeminiClientService();
    client.generateContentOverride = async () => ({ text: 'AI reply about courses' });
    const coordinator = new InboundReplyCoordinator();
    const configs = repoMock(
      overrides?.config === null
        ? []
        : [
            {
              connectionKey: 'session:s1',
              enabled: true,
              replyPriority: 'ai_only',
              maxResponseLength: 800,
              responseDelayMs: 0,
              maxRepliesPerConversation: 20,
              memoryMessageLimit: 12,
              responseLanguage: 'auto',
              systemInstructions: null,
              fallbackMessage: 'fallback',
              welcomeMessage: null,
              model: null,
              temperature: null,
              businessHours: null,
            },
          ],
    );
    const knowledge = repoMock([]);
    const conversations = repoMock([]);
    const handovers = repoMock([]);
    const usage = repoMock([]);
    const service = new GeminiOrchestratorService(
      client,
      coordinator,
      configs as never,
      knowledge as never,
      conversations as never,
      handovers as never,
      usage as never,
    );
    service.sleepFn = async () => undefined;
    return { service, coordinator, conversations, handovers, usage, client };
  }

  it('skips when AI disabled for connection', async () => {
    const { service } = build({ config: null });
    const result = await service.handleInbound({
      connectionKey: 'session:missing',
      customerKey: 'c@c.us',
      waMessageId: 'wamid.1',
      text: 'hello',
    });
    expect(result.handled).toBe(false);
  });

  it('returns AI reply and isolates customers by key', async () => {
    const { service, conversations } = build();
    const a = await service.handleInbound({
      connectionKey: 'session:s1',
      customerKey: 'alice@c.us',
      waMessageId: 'wamid.a1',
      text: 'courses?',
    });
    expect(a.handled).toBe(true);
    expect(a.replyText).toContain('AI reply');

    const b = await service.handleInbound({
      connectionKey: 'session:s1',
      customerKey: 'bob@c.us',
      waMessageId: 'wamid.b1',
      text: 'hello',
    });
    expect(b.handled).toBe(true);
    const customers = new Set(conversations.rows.map((r: { customerKey: string }) => r.customerKey));
    expect(customers.has('alice@c.us')).toBe(true);
    expect(customers.has('bob@c.us')).toBe(true);
  });

  it('skips when human handover is active', async () => {
    const { service, handovers } = build();
    handovers.rows.push({
      connectionKey: 'session:s1',
      customerKey: 'c@c.us',
      state: 'human',
    });
    const result = await service.handleInbound({
      connectionKey: 'session:s1',
      customerKey: 'c@c.us',
      waMessageId: 'wamid.h1',
      text: 'help',
    });
    expect(result).toEqual(expect.objectContaining({ handled: false, reason: 'handover' }));
  });

  it('does not process fromMe messages', async () => {
    const { service } = build();
    const result = await service.handleInbound({
      connectionKey: 'session:s1',
      customerKey: 'c@c.us',
      waMessageId: 'wamid.me',
      text: 'echo',
      isFromMe: true,
    });
    expect(result.reason).toBe('from_me');
  });

  it('uses fallback when Gemini fails', async () => {
    const { service, client } = build();
    client.generateContentOverride = async () => {
      throw new Error('429 rate limit');
    };
    const result = await service.handleInbound({
      connectionKey: 'session:s1',
      customerKey: 'c@c.us',
      waMessageId: 'wamid.fail',
      text: 'hello',
    });
    expect(result.handled).toBe(true);
    expect(result.replyText).toBe('fallback');
  });

  it('dedupes the same waMessageId claim', async () => {
    const { service, coordinator } = build();
    coordinator.tryClaim('session:s1', 'wamid.dup', 'rules');
    const result = await service.handleInbound({
      connectionKey: 'session:s1',
      customerKey: 'c@c.us',
      waMessageId: 'wamid.dup',
      text: 'hello',
    });
    // ai_only still checks claim before generate
    expect(result.handled).toBe(false);
  });

  it('sends configured welcome on the first customer turn', async () => {
    const client = new GeminiClientService();
    let called = false;
    client.generateContentOverride = async () => {
      called = true;
      return { text: 'should not run' };
    };
    const coordinator = new InboundReplyCoordinator();
    const configs = repoMock([
      {
        connectionKey: 'session:s1',
        enabled: true,
        replyPriority: 'ai_only',
        maxResponseLength: 800,
        responseDelayMs: 0,
        maxRepliesPerConversation: 20,
        memoryMessageLimit: 12,
        responseLanguage: 'auto',
        systemInstructions: null,
        fallbackMessage: 'fallback',
        welcomeMessage: 'Welcome to AJ Academy',
        model: null,
        temperature: null,
        businessHours: null,
      },
    ]);
    const service = new GeminiOrchestratorService(
      client,
      coordinator,
      configs as never,
      repoMock([]) as never,
      repoMock([]) as never,
      repoMock([]) as never,
      repoMock([]) as never,
    );
    service.sleepFn = async () => undefined;
    const result = await service.handleInbound({
      connectionKey: 'session:s1',
      customerKey: 'new@c.us',
      waMessageId: 'wamid.welcome',
      text: 'hi',
    });
    expect(result).toEqual(
      expect.objectContaining({ handled: true, replyText: 'Welcome to AJ Academy', reason: 'welcome' }),
    );
    expect(called).toBe(false);
  });
});
