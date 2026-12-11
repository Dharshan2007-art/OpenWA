import { Injectable } from '@nestjs/common';
import { createLogger } from '../../common/services/logger.service';

export type SendMailInput = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export type MailSendResult = { sent: true } | { sent: false; reason: 'smtp_not_configured' | 'smtp_send_failed' };

/**
 * Optional SMTP mailer for dashboard password resets.
 * Never logs SMTP credentials, message bodies with tokens, or recipient beyond safe counts.
 */
@Injectable()
export class MailService {
  private readonly logger = createLogger('MailService');

  /** SMTP env keys that must be present (and non-empty after trim) for outbound mail. */
  missingConfigKeys(): string[] {
    const missing: string[] = [];
    if (!process.env.SMTP_HOST?.trim()) missing.push('SMTP_HOST');
    if (!process.env.SMTP_FROM_EMAIL?.trim()) missing.push('SMTP_FROM_EMAIL');
    // Password is required only when a username is set (auth-capable SMTP).
    if (process.env.SMTP_USER?.trim()) {
      const pass = process.env.SMTP_PASSWORD;
      if (pass == null || pass === '') missing.push('SMTP_PASSWORD');
    }
    return missing;
  }

  isConfigured(): boolean {
    return this.missingConfigKeys().length === 0;
  }

  async sendMail(input: SendMailInput): Promise<MailSendResult> {
    if (!this.isConfigured()) {
      this.logger.warn('SMTP send skipped (smtp_not_configured)');
      return { sent: false, reason: 'smtp_not_configured' };
    }

    const host = process.env.SMTP_HOST!.trim();
    const port = Number.parseInt(process.env.SMTP_PORT || '587', 10);
    const secure =
      process.env.SMTP_SECURE === 'true' || process.env.SMTP_SECURE === '1' || port === 465;
    const user = process.env.SMTP_USER?.trim() || undefined;
    const pass = process.env.SMTP_PASSWORD ?? undefined;
    const fromEmail = process.env.SMTP_FROM_EMAIL!.trim();
    const fromName = process.env.SMTP_FROM_NAME?.trim() || 'AJ ACADEMY';

    try {
      // Dynamic import keeps nodemailer optional for environments that never send mail.
      const nodemailer = await import('nodemailer');
      const transporter = nodemailer.createTransport({
        host,
        port: Number.isFinite(port) ? port : 587,
        secure,
        auth: user ? { user, pass: pass ?? '' } : undefined,
      });

      await transporter.sendMail({
        from: `"${fromName.replace(/"/g, '')}" <${fromEmail}>`,
        to: input.to,
        subject: input.subject,
        text: input.text,
        html: input.html,
      });

      this.logger.log('SMTP message accepted by transport');
      return { sent: true };
    } catch (err) {
      this.logger.warn('SMTP send failed', {
        error: err instanceof Error ? err.message : 'unknown',
      });
      return { sent: false, reason: 'smtp_send_failed' };
    }
  }
}
