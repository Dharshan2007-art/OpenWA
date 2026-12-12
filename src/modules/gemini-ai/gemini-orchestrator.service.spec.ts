import {
  DASHBOARD_TEST_CUSTOMER_KEY,
  GeminiOrchestratorService,
  normalizeDashboardTestCustomerKey,
} from './gemini-orchestrator.service';
import { GeminiClientService } from './gemini-client.service';
import { InboundReplyCoordinator } from '../automation/inbound-reply-coordinator.service';

function matchesWhere(row: Record<string, unknown>, where?: Record<string, unknown>): boolean {
  if (!where) return true;
  return Object.entries(where).every(([k, v]) => {
    if (v && typeof v === 'object' && '_type' in (v as object)) {
      // TypeORM FindOperator (e.g. MoreThan) — treat as match in unit mocks.
      return true;
    }
    return row[k] === v;
  });
}

function repoMock<T extends object>(seed: T[] = []) {
  const rows = [...seed];
  return {
    rows,
    findOne: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
      return rows.find(r => matchesWhere(r as Record<string, unknown>, where)) ?? null;
    }),
    find: jest.fn(
      async ({
        where,
        take,
        order,
      }: {
        where?: Record<string, unknown>;
        take?: number;
        order?: Record<string, 'ASC' | 'DESC'>;
      } = {}) => {
        let out = rows.filter(r => matchesWhere(r as Record<string, unknown>, where));
        if (order?.createdAt === 'DESC') {
          out = [...out].reverse();
        }
        if (typeof take === 'number') out = out.slice(0, take);
        return out;
      },
    ),
    count: jest.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
      rows.filter(r => matchesWhere(r as Record<string, unknown>, where)).length,
    ),
    create: jest.fn((row: T) => ({ ...row, id: (row as { id?: string }).id ?? `id-${rows.length + 1}` })),
    save: jest.fn(async (row: T) => {
      const withMeta = {
        ...(row as object),
        createdAt: (row as { createdAt?: Date }).createdAt ?? new Date(),
      } as T;
      rows.push(withMeta);
      return withMeta;
    }),
    delete: jest.fn(async ({ connectionKey, customerKey }: { connectionKey?: string; customerKey?: string }) => {
      const before = rows.length;
      for (let i = rows.length - 1; i >= 0; i--) {
        const r = rows[i] as Record<string, unknown>;
        if (connectionKey && r.connectionKey !== connectionKey) continue;
        if (customerKey && r.customerKey !== customerKey) continue;
        if (connectionKey || customerKey) rows.splice(i, 1);
      }
      return { affected: before - rows.length };
    }),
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

  it('records usage events with model and char counts on successful inbound', async () => {
    const { service, usage } = build();
    await service.handleInbound({
      connectionKey: 'session:s1',
      customerKey: 'c@c.us',
      waMessageId: 'wamid.usage',
      text: 'hello courses',
    });
    expect(usage.rows.length).toBeGreaterThanOrEqual(1);
    const event = usage.rows[usage.rows.length - 1] as {
      kind: string;
      customerKey: string;
      connectionKey: string;
      promptChars: number;
      outputChars: number;
    };
    expect(event).toEqual(
      expect.objectContaining({
        kind: 'success',
        customerKey: 'c@c.us',
        connectionKey: 'session:s1',
      }),
    );
    expect(event.promptChars).toBeGreaterThan(0);
    expect(event.outputChars).toBeGreaterThan(0);
  });

  it('skips AI when paused and isolates other customers', async () => {
    const { service, handovers, usage } = build();
    await service.setHandover('session:s1', 'paused@c.us', 'paused', 'operator');
    const blocked = await service.handleInbound({
      connectionKey: 'session:s1',
      customerKey: 'paused@c.us',
      waMessageId: 'wamid.paused',
      text: 'should not reply',
    });
    expect(blocked).toEqual(expect.objectContaining({ handled: false, reason: 'handover' }));
    expect(usage.rows.some((r: { kind: string }) => r.kind === 'handover_skip')).toBe(true);

    const other = await service.handleInbound({
      connectionKey: 'session:s1',
      customerKey: 'other@c.us',
      waMessageId: 'wamid.other',
      text: 'still works',
    });
    expect(other.handled).toBe(true);
    expect(handovers.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ customerKey: 'paused@c.us', state: 'paused' }),
      ]),
    );
  });

  it('dashboard testPrompt persists usage + turns and respects handover', async () => {
    const { service, usage, conversations, handovers } = build();
    // Connection may stay disabled for real inbound; dashboard dry-run still works via env.
    const first = await service.testPrompt('session:s1', 'What courses?', {
      customerKey: DASHBOARD_TEST_CUSTOMER_KEY,
    });
    expect(first.ok).toBe(true);
    expect(first.customerKey).toBe(DASHBOARD_TEST_CUSTOMER_KEY);
    expect(usage.rows.some((r: { kind: string }) => r.kind === 'success')).toBe(true);
    const turns = conversations.rows.filter(
      (r: { customerKey: string }) => r.customerKey === DASHBOARD_TEST_CUSTOMER_KEY,
    );
    expect(turns.some((r: { role: string }) => r.role === 'user')).toBe(true);
    expect(turns.some((r: { role: string }) => r.role === 'model')).toBe(true);

    handovers.rows.push({
      connectionKey: 'session:s1',
      customerKey: DASHBOARD_TEST_CUSTOMER_KEY,
      state: 'human',
    });
    const blocked = await service.testPrompt('session:s1', 'again', {
      customerKey: DASHBOARD_TEST_CUSTOMER_KEY,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBe('handover');
    expect(usage.rows.some((r: { kind: string }) => r.kind === 'handover_skip')).toBe(true);
  });

  it('usageDetails filters last 24h and returns recent events without secrets', async () => {
    const { service, usage } = build();
    await service.handleInbound({
      connectionKey: 'session:s1',
      customerKey: 'c@c.us',
      waMessageId: 'wamid.u2',
      text: 'stats please',
    });
    const details = await service.usageDetails('session:s1', 24);
    expect(details.sinceHours).toBe(24);
    expect(details.summary.success).toBeGreaterThanOrEqual(1);
    expect(details.recent[0]).toEqual(
      expect.objectContaining({
        kind: 'success',
        customerKey: 'c@c.us',
        connectionKey: 'session:s1',
      }),
    );
    expect(JSON.stringify(details)).not.toMatch(/GEMINI_API_KEY|test-key|AIza/);
    expect(usage.rows.length).toBeGreaterThan(0);
  });

  it('normalizes dashboard test customer keys away from real wa ids', () => {
    expect(normalizeDashboardTestCustomerKey()).toBe(DASHBOARD_TEST_CUSTOMER_KEY);
    expect(normalizeDashboardTestCustomerKey('test:alice')).toBe('test:alice');
    expect(normalizeDashboardTestCustomerKey('919999999999')).toBe('test:919999999999');
  });

  it('resumes AI after handover returns to bot', async () => {
    const { service } = build();
    await service.setHandover('session:s1', 'c@c.us', 'human');
    expect(
      await service.handleInbound({
        connectionKey: 'session:s1',
        customerKey: 'c@c.us',
        waMessageId: 'wamid.h2',
        text: 'blocked',
      }),
    ).toEqual(expect.objectContaining({ reason: 'handover' }));

    await service.setHandover('session:s1', 'c@c.us', 'bot');
    const resumed = await service.handleInbound({
      connectionKey: 'session:s1',
      customerKey: 'c@c.us',
      waMessageId: 'wamid.h3',
      text: 'ok now',
    });
    expect(resumed.handled).toBe(true);
  });

  it('limits conversation memory fed into Gemini for dashboard tests', async () => {
    const { service, conversations, client } = build();
    for (let i = 0; i < 20; i++) {
      conversations.rows.push({
        connectionKey: 'session:s1',
        customerKey: DASHBOARD_TEST_CUSTOMER_KEY,
        role: i % 2 === 0 ? 'user' : 'model',
        content: `turn-${i}`,
        createdAt: new Date(Date.now() + i),
      });
    }
    let seenContents = 0;
    client.generate = async args => {
      seenContents = args.contents.length;
      return {
        ok: true,
        text: 'bounded',
        model: 'gemini-3.8-flash',
        latencyMs: 1,
      };
    };
    await service.testPrompt('session:s1', 'newest', { customerKey: DASHBOARD_TEST_CUSTOMER_KEY });
    // memoryLimit 12 history + current user message = at most 13
    expect(seenContents).toBeLessThanOrEqual(13);
    expect(seenContents).toBeGreaterThan(1);
  });
});
