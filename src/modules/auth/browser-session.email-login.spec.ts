import 'reflect-metadata';
import { UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { randomBytes } from 'node:crypto';
import { ApiKeyRole } from './entities/api-key.entity';
import { AuthService, UnresolvedApiKeyException } from './auth.service';
import { BrowserSessionController } from './browser-session.controller';
import { BrowserSessionService } from './browser-session.service';
import { hashDashboardPassword } from './dashboard-email-login';
import type { EngineFactory } from '../../engine/engine.factory';

describe('BrowserSessionController.createEmailSession', () => {
  const password = 'unit-test-password-value';
  const hash = hashDashboardPassword(password, randomBytes(16));
  const email = 'ops@aj-academy.example';
  const adminKey = 'owa_k1_admin_unit_test_key_0123456789abcdef';

  const saved = {
    email: process.env.DASHBOARD_LOGIN_EMAIL,
    hash: process.env.DASHBOARD_LOGIN_PASSWORD_HASH,
    apiKey: process.env.DASHBOARD_LOGIN_API_KEY,
    masterKey: process.env.API_MASTER_KEY,
    baseUrl: process.env.BASE_URL,
    secure: process.env.DASHBOARD_SESSION_COOKIE_SECURE,
  };

  let validateApiKey: jest.Mock;
  let createSession: jest.Mock;
  let controller: BrowserSessionController;
  let setHeader: jest.Mock;
  let res: Response;

  beforeEach(() => {
    process.env.DASHBOARD_LOGIN_EMAIL = email;
    process.env.DASHBOARD_LOGIN_PASSWORD_HASH = hash;
    process.env.DASHBOARD_LOGIN_API_KEY = adminKey;
    delete process.env.API_MASTER_KEY;
    process.env.BASE_URL = 'https://aj-academy-whatsapp-cloud.onrender.com';
    delete process.env.DASHBOARD_SESSION_COOKIE_SECURE;

    validateApiKey = jest.fn().mockResolvedValue({
      id: 'key-1',
      role: ApiKeyRole.ADMIN,
      allowedSessions: [],
    });
    createSession = jest.fn().mockResolvedValue({
      token: 'browser-token',
      session: { id: 'bs-1' },
      ttlMs: 3600_000,
    });

    const browserSessionService = {
      createSession,
      revokeByToken: jest.fn(),
    } as unknown as BrowserSessionService;
    const engineFactory = { getCurrentEngine: () => 'baileys' } as unknown as EngineFactory;
    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'security.trustedProxies') return [];
        if (key === 'auth.dashboardSessionCookieSecure') return undefined;
        return undefined;
      }),
    } as unknown as ConfigService;
    const authService = { validateApiKey } as unknown as AuthService;
    const passwordResetService = {
      getEffectivePasswordHash: jest
        .fn()
        .mockImplementation(async () => process.env.DASHBOARD_LOGIN_PASSWORD_HASH ?? ''),
    };

    controller = new BrowserSessionController(
      browserSessionService,
      engineFactory,
      configService,
      authService,
      passwordResetService as never,
    );
    setHeader = jest.fn();
    res = { setHeader } as unknown as Response;
  });

  afterEach(() => {
    if (saved.email === undefined) delete process.env.DASHBOARD_LOGIN_EMAIL;
    else process.env.DASHBOARD_LOGIN_EMAIL = saved.email;
    if (saved.hash === undefined) delete process.env.DASHBOARD_LOGIN_PASSWORD_HASH;
    else process.env.DASHBOARD_LOGIN_PASSWORD_HASH = saved.hash;
    if (saved.apiKey === undefined) delete process.env.DASHBOARD_LOGIN_API_KEY;
    else process.env.DASHBOARD_LOGIN_API_KEY = saved.apiKey;
    if (saved.masterKey === undefined) delete process.env.API_MASTER_KEY;
    else process.env.API_MASTER_KEY = saved.masterKey;
    if (saved.baseUrl === undefined) delete process.env.BASE_URL;
    else process.env.BASE_URL = saved.baseUrl;
    if (saved.secure === undefined) delete process.env.DASHBOARD_SESSION_COOKIE_SECURE;
    else process.env.DASHBOARD_SESSION_COOKIE_SECURE = saved.secure;
  });

  function req(body: { email?: unknown; password?: unknown }): Request {
    return {
      method: 'POST',
      secure: false,
      body,
      headers: {
        host: 'aj-academy-whatsapp-cloud.onrender.com',
        origin: 'https://aj-academy-whatsapp-cloud.onrender.com',
        'sec-fetch-site': 'same-origin',
        'x-requested-with': 'OpenWA-Dashboard',
      },
    } as unknown as Request;
  }

  it('creates a Secure browser session for valid email/password + ADMIN API key', async () => {
    const result = await controller.createEmailSession(
      { email, password },
      req({ email, password }),
      res,
    );
    expect(result).toEqual({
      valid: true,
      role: ApiKeyRole.ADMIN,
      engineType: 'baileys',
      scoped: false,
      apiKeyId: 'key-1',
    });
    expect(validateApiKey).toHaveBeenCalledWith(adminKey, expect.anything(), undefined, {
      recordUsage: false,
    });
    expect(createSession).toHaveBeenCalled();
    expect(setHeader).toHaveBeenCalledWith(
      'Set-Cookie',
      expect.stringContaining('Secure'),
    );
  });

  it('rejects an incorrect password without calling validateApiKey', async () => {
    await expect(
      controller.createEmailSession({ email, password: 'nope' }, req({ email, password: 'nope' }), res),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(validateApiKey).not.toHaveBeenCalled();
  });

  it('rejects an incorrect email without calling validateApiKey', async () => {
    await expect(
      controller.createEmailSession(
        { email: 'wrong@example.com', password },
        req({ email: 'wrong@example.com', password }),
        res,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(validateApiKey).not.toHaveBeenCalled();
  });

  it('rejects a malformed hash without calling validateApiKey', async () => {
    process.env.DASHBOARD_LOGIN_PASSWORD_HASH = 'not-valid';
    await expect(
      controller.createEmailSession({ email, password }, req({ email, password }), res),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(validateApiKey).not.toHaveBeenCalled();
  });

  it('rejects when login environment variables are missing', async () => {
    delete process.env.DASHBOARD_LOGIN_EMAIL;
    await expect(
      controller.createEmailSession({ email, password }, req({ email, password }), res),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(validateApiKey).not.toHaveBeenCalled();
  });

  it('rejects an invalid API key after password success', async () => {
    validateApiKey.mockRejectedValue(new UnresolvedApiKeyException('Invalid API key'));
    await expect(
      controller.createEmailSession({ email, password }, req({ email, password }), res),
    ).rejects.toThrow(/Dashboard login is not configured correctly/);
  });

  it('falls back to API_MASTER_KEY when DASHBOARD_LOGIN_API_KEY does not resolve', async () => {
    const masterKey = 'owa_k1_master_fallback_unit_test_key_abcdef012345';
    process.env.API_MASTER_KEY = masterKey;
    validateApiKey
      .mockRejectedValueOnce(new UnresolvedApiKeyException('Invalid API key'))
      .mockResolvedValueOnce({
        id: 'key-master',
        role: ApiKeyRole.ADMIN,
        allowedSessions: [],
      });

    const result = await controller.createEmailSession({ email, password }, req({ email, password }), res);
    expect(result.apiKeyId).toBe('key-master');
    expect(validateApiKey).toHaveBeenNthCalledWith(1, adminKey, expect.anything(), undefined, {
      recordUsage: false,
    });
    expect(validateApiKey).toHaveBeenNthCalledWith(2, masterKey, expect.anything(), undefined, {
      recordUsage: false,
    });
    expect(createSession).toHaveBeenCalled();
  });

  it('rejects a non-ADMIN API key after password success', async () => {
    validateApiKey.mockResolvedValue({
      id: 'key-2',
      role: ApiKeyRole.OPERATOR,
      allowedSessions: [],
    });
    await expect(
      controller.createEmailSession({ email, password }, req({ email, password }), res),
    ).rejects.toThrow(/Dashboard login is not configured correctly/);
    expect(createSession).not.toHaveBeenCalled();
  });
});
