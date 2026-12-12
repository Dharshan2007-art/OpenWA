import { GeminiClientService } from './gemini-client.service';

describe('GeminiClientService', () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of [
      'GEMINI_AI_ENABLED',
      'GEMINI_API_KEY',
      'GEMINI_MODEL',
      'GEMINI_REQUEST_TIMEOUT_MS',
      'GEMINI_MAX_OUTPUT_TOKENS',
      'GEMINI_MAX_REQUESTS_PER_MINUTE',
      'GEMINI_MAX_CONCURRENT',
    ]) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('reports disabled when GEMINI_AI_ENABLED is not true', async () => {
    const client = new GeminiClientService();
    const result = await client.generate({
      model: 'gemini-3.8-flash',
      systemInstruction: 'test',
      contents: [{ role: 'user', text: 'hi' }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('disabled');
  });

  it('reports not_configured when enabled without API key', async () => {
    process.env.GEMINI_AI_ENABLED = 'true';
    const client = new GeminiClientService();
    const result = await client.generate({
      model: 'gemini-3.8-flash',
      systemInstruction: 'test',
      contents: [{ role: 'user', text: 'hi' }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('not_configured');
  });

  it('returns successful AI response via override', async () => {
    process.env.GEMINI_AI_ENABLED = 'true';
    process.env.GEMINI_API_KEY = 'test-key';
    const client = new GeminiClientService();
    client.generateContentOverride = async () => ({ text: 'Hello from Gemini' });
    const result = await client.generate({
      model: 'gemini-3.8-flash',
      systemInstruction: 'test',
      contents: [{ role: 'user', text: 'hi' }],
    });
    expect(result).toEqual(
      expect.objectContaining({ ok: true, text: 'Hello from Gemini', model: 'gemini-3.8-flash' }),
    );
  });

  it('maps timeout errors', async () => {
    process.env.GEMINI_AI_ENABLED = 'true';
    process.env.GEMINI_API_KEY = 'test-key';
    process.env.GEMINI_REQUEST_TIMEOUT_MS = '20';
    const client = new GeminiClientService();
    client.generateContentOverride = () => new Promise(() => undefined);
    const result = await client.generate({
      model: 'x',
      systemInstruction: 't',
      contents: [{ role: 'user', text: 'hi' }],
      timeoutMs: 20,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('timeout');
  });

  it('maps quota errors', async () => {
    process.env.GEMINI_AI_ENABLED = 'true';
    process.env.GEMINI_API_KEY = 'test-key';
    const client = new GeminiClientService();
    client.generateContentOverride = async () => {
      throw new Error('RESOURCE_EXHAUSTED: exceeded your current quota');
    };
    const result = await client.generate({
      model: 'x',
      systemInstruction: 't',
      contents: [{ role: 'user', text: 'hi' }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('quota');
  });

  it('enforces global rate limiting', async () => {
    process.env.GEMINI_AI_ENABLED = 'true';
    process.env.GEMINI_API_KEY = 'test-key';
    process.env.GEMINI_MAX_REQUESTS_PER_MINUTE = '2';
    const client = new GeminiClientService();
    client.generateContentOverride = async () => ({ text: 'ok' });
    expect((await client.generate({ model: 'x', systemInstruction: 't', contents: [{ role: 'user', text: '1' }] })).ok).toBe(
      true,
    );
    expect((await client.generate({ model: 'x', systemInstruction: 't', contents: [{ role: 'user', text: '2' }] })).ok).toBe(
      true,
    );
    const third = await client.generate({
      model: 'x',
      systemInstruction: 't',
      contents: [{ role: 'user', text: '3' }],
    });
    expect(third.ok).toBe(false);
    if (!third.ok) expect(third.reason).toBe('rate_limited');
  });

  it('status never includes the API key', () => {
    process.env.GEMINI_AI_ENABLED = 'true';
    process.env.GEMINI_API_KEY = 'super-secret-key';
    const client = new GeminiClientService();
    const status = client.status();
    expect(JSON.stringify(status)).not.toContain('super-secret-key');
    expect(status.apiKeyConfigured).toBe(true);
  });
});
