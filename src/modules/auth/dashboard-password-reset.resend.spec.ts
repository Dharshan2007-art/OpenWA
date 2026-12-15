import { MailService } from './mail.service';
import {
  DashboardPasswordResetService,
  PASSWORD_RESET_GENERIC_MESSAGE,
} from './dashboard-password-reset.service';
import { hashDashboardPassword } from './dashboard-email-login';

/**
 * Proves dashboard password-reset configuration and send path use Resend via the shared MailService
 * (not SMTP_HOST / SMTP_FROM_EMAIL).
 */
describe('DashboardPasswordResetService ↔ Resend MailService', () => {
  const email = 'ops@aj-academy.example';
  const envKeys = [
    'RESEND_API_KEY',
    'RESEND_FROM_EMAIL',
    'RESEND_FROM_NAME',
    'SMTP_HOST',
    'SMTP_FROM_EMAIL',
    'DASHBOARD_LOGIN_EMAIL',
    'DASHBOARD_LOGIN_PASSWORD_HASH',
    'DASHBOARD_LOGIN_API_KEY',
    'BASE_URL',
    'NODE_ENV',
    'API_KEY_PEPPER',
  ] as const;
  const saved: Record<string, string | undefined> = {};
  const originalFetch = globalThis.fetch;

  let warnSpy: jest.SpyInstance;
  let logSpy: jest.SpyInstance;

  beforeEach(() => {
    for (const key of envKeys) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    process.env.DASHBOARD_LOGIN_EMAIL = email;
    process.env.DASHBOARD_LOGIN_PASSWORD_HASH = hashDashboardPassword('old-password-value');
    process.env.DASHBOARD_LOGIN_API_KEY = 'owa_k1_admin_unit_test_key';
    process.env.BASE_URL = 'https://example.test';
    process.env.NODE_ENV = 'production';
    process.env.API_KEY_PEPPER = 'unit-pepper';
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    warnSpy.mockRestore();
    logSpy.mockRestore();
    for (const key of envKeys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  function buildService(mail: MailService) {
    const tokens: Array<Record<string, unknown>> = [];
    const qb = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 0 }),
    };
    const tokenRepo = {
      createQueryBuilder: jest.fn(() => qb),
      create: jest.fn((row: unknown) => row),
      save: jest.fn(async (row: Record<string, unknown>) => {
        tokens.push(row);
        return row;
      }),
      findOne: jest.fn(),
      delete: jest.fn(),
    };
    const credentialRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((row: unknown) => row),
      save: jest.fn(async (row: unknown) => row),
    };
    return {
      tokens,
      service: new DashboardPasswordResetService(
        tokenRepo as never,
        credentialRepo as never,
        mail,
        { revokeByApiKeyId: jest.fn() } as never,
        { validateApiKey: jest.fn() } as never,
      ),
    };
  }

  it('reports missing Resend keys, never SMTP_HOST/SMTP_FROM_EMAIL', () => {
    const mail = new MailService();
    const { service } = buildService(mail);
    expect(service.isMailConfigured()).toBe(false);
    expect(service.missingMailConfigKeys()).toEqual(['RESEND_API_KEY', 'RESEND_FROM_EMAIL']);
    expect(service.missingMailConfigKeys()).not.toEqual(
      expect.arrayContaining(['SMTP_HOST', 'SMTP_FROM_EMAIL']),
    );
    service.logMailUnavailable();
    const warned = warnSpy.mock.calls.map(c => String(c[0])).join('\n');
    expect(warned).toContain('resend_not_configured');
    expect(warned).toContain('RESEND_API_KEY');
    expect(warned).toContain('RESEND_FROM_EMAIL');
    expect(warned).not.toContain('smtp_not_configured');
    expect(warned).not.toContain('SMTP_HOST');
  });

  it('is configured when RESEND_API_KEY and RESEND_FROM_EMAIL are set (SMTP alone is ignored)', () => {
    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_FROM_EMAIL = 'old@example.com';
    expect(new MailService().isConfigured()).toBe(false);

    process.env.RESEND_API_KEY = 're_test';
    process.env.RESEND_FROM_EMAIL = 'noreply@example.com';
    const mail = new MailService();
    const { service } = buildService(mail);
    expect(service.isMailConfigured()).toBe(true);
    expect(service.missingMailConfigKeys()).toEqual([]);
  });

  it('sends password-reset mail through Resend and never claims delivery on API failure', async () => {
    process.env.RESEND_API_KEY = 're_test';
    process.env.RESEND_FROM_EMAIL = 'noreply@example.com';

    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ message: 'invalid api key' }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const mail = new MailService();
    const { service, tokens } = buildService(mail);
    const result = await service.requestReset(email);

    expect(result.message).toBe(PASSWORD_RESET_GENERIC_MESSAGE);
    expect(tokens).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.resend.com/emails',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer re_test' }),
      }),
    );
    const warned = warnSpy.mock.calls.map(c => String(c[0])).join('\n');
    expect(warned).toMatch(/not delivered|Resend send failed/i);
    expect(warned).not.toMatch(/accepted by Resend/i);
  });

  it('logs Resend acceptance only when Resend returns an id', async () => {
    process.env.RESEND_API_KEY = 're_test';
    process.env.RESEND_FROM_EMAIL = 'noreply@example.com';

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'email_123' }),
    }) as unknown as typeof fetch;

    const mail = new MailService();
    const { service } = buildService(mail);
    await service.requestReset(email);

    const logged = [...logSpy.mock.calls, ...warnSpy.mock.calls].map(c => String(c[0])).join('\n');
    expect(logged).toMatch(/accepted by Resend/i);
    expect(logged).not.toMatch(/reset-password\?token=/i);
    expect(logged).not.toContain(email);
  });

  it('never logs the reset token or URL when Resend fails', async () => {
    process.env.RESEND_API_KEY = 're_test';
    process.env.RESEND_FROM_EMAIL = 'noreply@example.com';

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ message: 'upstream' }),
    }) as unknown as typeof fetch;

    const mail = new MailService();
    const { service } = buildService(mail);
    await service.requestReset(email);

    const init = (globalThis.fetch as jest.Mock).mock.calls[0][1] as { body: string };
    const payload = JSON.parse(init.body) as { html: string; text: string };
    expect(payload.html).toMatch(/reset-password\?token=/);
    const allLogs = [...logSpy.mock.calls, ...warnSpy.mock.calls].map(c => String(c[0])).join('\n');
    expect(allLogs).not.toMatch(/reset-password\?token=/i);
    expect(allLogs).not.toContain(payload.html);
  });
});

