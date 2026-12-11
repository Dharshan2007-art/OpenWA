import { DASHBOARD_PASSWORD_RESET_TTL_MS, hashDashboardPassword, hashDashboardPasswordResetToken } from './dashboard-email-login';
import {
  DashboardPasswordResetService,
  PASSWORD_RESET_GENERIC_MESSAGE,
} from './dashboard-password-reset.service';

describe('DashboardPasswordResetService', () => {
  const email = 'ops@aj-academy.example';
  const envHash = hashDashboardPassword('old-password-value');

  const saved = {
    email: process.env.DASHBOARD_LOGIN_EMAIL,
    hash: process.env.DASHBOARD_LOGIN_PASSWORD_HASH,
    loginKey: process.env.DASHBOARD_LOGIN_API_KEY,
    baseUrl: process.env.BASE_URL,
    nodeEnv: process.env.NODE_ENV,
    pepper: process.env.API_KEY_PEPPER,
  };

  let tokenRepo: {
    createQueryBuilder: jest.Mock;
    save: jest.Mock;
    create: jest.Mock;
    findOne: jest.Mock;
    delete: jest.Mock;
  };
  let credentialRepo: { findOne: jest.Mock; create: jest.Mock; save: jest.Mock };
  let mailService: { isConfigured: jest.Mock; sendMail: jest.Mock };
  let browserSessionService: { revokeByApiKeyId: jest.Mock };
  let authService: { validateApiKey: jest.Mock };
  let service: DashboardPasswordResetService;
  let tokens: Array<Record<string, unknown>>;

  beforeEach(() => {
    process.env.DASHBOARD_LOGIN_EMAIL = email;
    process.env.DASHBOARD_LOGIN_PASSWORD_HASH = envHash;
    process.env.DASHBOARD_LOGIN_API_KEY = 'owa_k1_admin_unit_test_key';
    process.env.BASE_URL = 'https://aj-academy-whatsapp-cloud.onrender.com';
    process.env.NODE_ENV = 'production';
    process.env.API_KEY_PEPPER = 'unit-pepper';
    tokens = [];

    const qb = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 0 }),
    };
    tokenRepo = {
      createQueryBuilder: jest.fn(() => qb),
      create: jest.fn(row => row),
      save: jest.fn(async row => {
        tokens.push(row);
        return row;
      }),
      findOne: jest.fn(async ({ where }: { where: { tokenHash?: string } }) => {
        const now = new Date();
        return (
          tokens.find(t => {
            if (t.tokenHash !== where.tokenHash) return false;
            if (t.usedAt) return false;
            if (t.expiresAt instanceof Date && t.expiresAt <= now) return false;
            return true;
          }) ?? null
        );
      }),
      delete: jest.fn().mockResolvedValue({ affected: 0 }),
    };
    credentialRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn(row => row),
      save: jest.fn(async row => row),
    };
    mailService = {
      isConfigured: jest.fn().mockReturnValue(true),
      sendMail: jest.fn().mockResolvedValue({ sent: true }),
      missingConfigKeys: jest.fn().mockReturnValue([]),
    };
    browserSessionService = { revokeByApiKeyId: jest.fn().mockResolvedValue(undefined) };
    authService = {
      validateApiKey: jest.fn().mockResolvedValue({ id: 'admin-key-id', role: 'admin' }),
    };

    service = new DashboardPasswordResetService(
      tokenRepo as never,
      credentialRepo as never,
      mailService as never,
      browserSessionService as never,
      authService as never,
    );
  });

  afterEach(() => {
    if (saved.email === undefined) delete process.env.DASHBOARD_LOGIN_EMAIL;
    else process.env.DASHBOARD_LOGIN_EMAIL = saved.email;
    if (saved.hash === undefined) delete process.env.DASHBOARD_LOGIN_PASSWORD_HASH;
    else process.env.DASHBOARD_LOGIN_PASSWORD_HASH = saved.hash;
    if (saved.loginKey === undefined) delete process.env.DASHBOARD_LOGIN_API_KEY;
    else process.env.DASHBOARD_LOGIN_API_KEY = saved.loginKey;
    if (saved.baseUrl === undefined) delete process.env.BASE_URL;
    else process.env.BASE_URL = saved.baseUrl;
    if (saved.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = saved.nodeEnv;
    if (saved.pepper === undefined) delete process.env.API_KEY_PEPPER;
    else process.env.API_KEY_PEPPER = saved.pepper;
  });

  it('returns a generic message for unknown emails and does not send mail', async () => {
    const result = await service.requestReset('nobody@example.com');
    expect(result.message).toBe(PASSWORD_RESET_GENERIC_MESSAGE);
    expect(mailService.sendMail).not.toHaveBeenCalled();
    expect(tokenRepo.save).not.toHaveBeenCalled();
  });

  it('stores only a hashed token and sends mail for the authorized email', async () => {
    const result = await service.requestReset(email);
    expect(result.message).toBe(PASSWORD_RESET_GENERIC_MESSAGE);
    expect(tokenRepo.save).toHaveBeenCalled();
    const savedToken = tokens[0];
    expect(typeof savedToken.tokenHash).toBe('string');
    expect(String(savedToken.tokenHash)).toHaveLength(64);
    expect(mailService.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: email,
        subject: 'Reset your AJ ACADEMY dashboard password',
      }),
    );
    const html = String((mailService.sendMail.mock.calls[0][0] as { html: string }).html);
    expect(html).toContain('https://aj-academy-whatsapp-cloud.onrender.com/reset-password?token=');
    expect(html).not.toContain('localhost');
  });

  it('accepts a valid token, rejects reuse and expiry, and updates the password hash', async () => {
    await service.requestReset(email);
    const html = String((mailService.sendMail.mock.calls[0][0] as { html: string }).html);
    const match = html.match(/token=([^"&]+)/);
    expect(match).toBeTruthy();
    const rawToken = decodeURIComponent(match![1]);

    expect(await service.validateToken(rawToken)).toEqual({ valid: true });
    expect(await service.validateToken('bogus')).toEqual({ valid: false });

    const confirm = await service.confirmReset({
      token: rawToken,
      password: 'new-strong-password',
      confirmPassword: 'new-strong-password',
    });
    expect(confirm).toEqual({ ok: true });
    expect(credentialRepo.save).toHaveBeenCalled();
    expect(browserSessionService.revokeByApiKeyId).toHaveBeenCalledWith('admin-key-id');

    // Reuse rejected
    expect(await service.validateToken(rawToken)).toEqual({ valid: false });
    const reuse = await service.confirmReset({
      token: rawToken,
      password: 'another-password',
      confirmPassword: 'another-password',
    });
    expect(reuse).toEqual({ ok: false, reason: 'token_invalid' });

    // Expired rejected
    tokens.push({
      tokenHash: hashDashboardPasswordResetToken('expired-token', 'unit-pepper'),
      emailNormalized: email,
      expiresAt: new Date(Date.now() - DASHBOARD_PASSWORD_RESET_TTL_MS),
      usedAt: null,
    });
    expect(await service.validateToken('expired-token')).toEqual({ valid: false });
  });

  it('rejects password mismatch on confirm', async () => {
    await service.requestReset(email);
    const html = String((mailService.sendMail.mock.calls[0][0] as { html: string }).html);
    const rawToken = decodeURIComponent(html.match(/token=([^"&]+)/)![1]);
    const result = await service.confirmReset({
      token: rawToken,
      password: 'new-strong-password',
      confirmPassword: 'different-password',
    });
    expect(result).toEqual({ ok: false, reason: 'password_mismatch_confirm' });
  });

  it('reports SMTP not configured via isMailConfigured', () => {
    mailService.isConfigured.mockReturnValue(false);
    expect(service.isMailConfigured()).toBe(false);
  });

  it('uses the env hash when no credential override exists for the configured email', async () => {
    credentialRepo.findOne.mockResolvedValue(null);
    expect(await service.getEffectivePasswordHash()).toBe(envHash);
  });

  it('uses a DB override only when it matches the current configured email', async () => {
    const override = hashDashboardPassword('reset-password-value');
    credentialRepo.findOne.mockResolvedValue({
      emailNormalized: email,
      passwordHash: override,
    });
    expect(await service.getEffectivePasswordHash()).toBe(override);
  });

  it('rejects reset confirm after the configured email changes', async () => {
    await service.requestReset(email);
    const html = String((mailService.sendMail.mock.calls[0][0] as { html: string }).html);
    const rawToken = decodeURIComponent(html.match(/token=([^"&]+)/)![1]);

    process.env.DASHBOARD_LOGIN_EMAIL = 'new-ops@aj-academy.example';
    const result = await service.confirmReset({
      token: rawToken,
      password: 'new-strong-password',
      confirmPassword: 'new-strong-password',
    });
    expect(result).toEqual({ ok: false, reason: 'token_invalid' });
  });
});
