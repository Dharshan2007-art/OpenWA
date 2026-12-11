import { MailService } from './mail.service';

describe('MailService', () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of [
      'SMTP_HOST',
      'SMTP_PORT',
      'SMTP_SECURE',
      'SMTP_USER',
      'SMTP_PASSWORD',
      'SMTP_FROM_EMAIL',
      'SMTP_FROM_NAME',
    ]) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('reports SMTP unavailable when required env keys are missing', () => {
    const mail = new MailService();
    expect(mail.isConfigured()).toBe(false);
    expect(mail.missingConfigKeys()).toEqual(
      expect.arrayContaining(['SMTP_HOST', 'SMTP_FROM_EMAIL']),
    );
  });

  it('is configured when host and from are set without auth', () => {
    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_FROM_EMAIL = 'noreply@example.com';
    const mail = new MailService();
    expect(mail.missingConfigKeys()).toEqual([]);
    expect(mail.isConfigured()).toBe(true);
  });

  it('requires SMTP_PASSWORD when SMTP_USER is set', () => {
    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_FROM_EMAIL = 'noreply@example.com';
    process.env.SMTP_USER = 'apikey';
    const mail = new MailService();
    expect(mail.isConfigured()).toBe(false);
    expect(mail.missingConfigKeys()).toContain('SMTP_PASSWORD');

    process.env.SMTP_PASSWORD = 'secret';
    expect(mail.isConfigured()).toBe(true);
  });

  it('does not pretend to send when SMTP is not configured', async () => {
    const mail = new MailService();
    const result = await mail.sendMail({
      to: 'ops@example.com',
      subject: 'test',
      text: 'test',
      html: '<p>test</p>',
    });
    expect(result).toEqual({ sent: false, reason: 'smtp_not_configured' });
  });
});
