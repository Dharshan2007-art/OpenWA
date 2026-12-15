import { MailService } from './mail.service';

describe('MailService (Resend)', () => {
  const saved: Record<string, string | undefined> = {};
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    for (const key of ['RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'RESEND_FROM_NAME', 'SMTP_HOST', 'SMTP_FROM_EMAIL']) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('reports Resend unavailable when required env keys are missing', () => {
    const mail = new MailService();
    expect(mail.isConfigured()).toBe(false);
    expect(mail.missingConfigKeys()).toEqual(
      expect.arrayContaining(['RESEND_API_KEY', 'RESEND_FROM_EMAIL']),
    );
  });

  it('is configured when API key and from email are set', () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.RESEND_FROM_EMAIL = 'noreply@example.com';
    const mail = new MailService();
    expect(mail.missingConfigKeys()).toEqual([]);
    expect(mail.isConfigured()).toBe(true);
  });

  it('treats whitespace-only Resend env values as missing', () => {
    process.env.RESEND_API_KEY = '   ';
    process.env.RESEND_FROM_EMAIL = '\t';
    const mail = new MailService();
    expect(mail.isConfigured()).toBe(false);
    expect(mail.missingConfigKeys()).toEqual(['RESEND_API_KEY', 'RESEND_FROM_EMAIL']);
  });

  it('does not pretend to send when Resend is not configured', async () => {
    const mail = new MailService();
    const fetchSpy = jest.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    const result = await mail.sendMail({
      to: 'ops@example.com',
      subject: 'test',
      text: 'test',
      html: '<p>test</p>',
    });
    expect(result).toEqual({ sent: false, reason: 'resend_not_configured' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('claims sent only when Resend returns 2xx with an id', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.RESEND_FROM_EMAIL = 'noreply@example.com';
    process.env.RESEND_FROM_NAME = 'OpenWA';

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'msg_abc123' }),
    }) as unknown as typeof fetch;

    const mail = new MailService();
    const result = await mail.sendMail({
      to: 'user@example.com',
      subject: 'Reset',
      text: 'reset',
      html: '<p>reset</p>',
    });

    expect(result).toEqual({ sent: true, id: 'msg_abc123' });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.resend.com/emails',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer re_test_key',
          'Content-Type': 'application/json',
        }),
      }),
    );
    const init = (globalThis.fetch as jest.Mock).mock.calls[0][1] as { body: string };
    const payload = JSON.parse(init.body) as {
      from: string;
      to: string[];
      subject: string;
    };
    expect(payload.from).toContain('noreply@example.com');
    expect(payload.to).toEqual(['user@example.com']);
    expect(payload.subject).toBe('Reset');
  });

  it('does not claim sent when Resend returns an error status', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.RESEND_FROM_EMAIL = 'noreply@example.com';

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ name: 'validation_error', message: 'Invalid from address' }),
    }) as unknown as typeof fetch;

    const mail = new MailService();
    const result = await mail.sendMail({
      to: 'user@example.com',
      subject: 'Reset',
      text: 'reset',
      html: '<p>reset</p>',
    });
    expect(result).toEqual({ sent: false, reason: 'resend_send_failed' });
  });

  it('does not claim sent when Resend 200 omits id', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.RESEND_FROM_EMAIL = 'noreply@example.com';

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({}),
    }) as unknown as typeof fetch;

    const mail = new MailService();
    const result = await mail.sendMail({
      to: 'user@example.com',
      subject: 'Reset',
      text: 'reset',
      html: '<p>reset</p>',
    });
    expect(result).toEqual({ sent: false, reason: 'resend_send_failed' });
  });

  it('does not claim sent when fetch throws', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.RESEND_FROM_EMAIL = 'noreply@example.com';

    globalThis.fetch = jest.fn().mockRejectedValue(new Error('network down')) as unknown as typeof fetch;

    const mail = new MailService();
    const result = await mail.sendMail({
      to: 'user@example.com',
      subject: 'Reset',
      text: 'reset',
      html: '<p>reset</p>',
    });
    expect(result).toEqual({ sent: false, reason: 'resend_send_failed' });
  });
});
