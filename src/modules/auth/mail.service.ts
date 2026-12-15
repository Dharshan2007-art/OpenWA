import { Injectable } from '@nestjs/common';
import { createLogger } from '../../common/services/logger.service';

export type SendMailInput = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export type MailSendResult =
  | { sent: true; id?: string }
  | { sent: false; reason: 'resend_not_configured' | 'resend_send_failed' };

const RESEND_API_URL = 'https://api.resend.com/emails';

/**
 * Outbound mail via Resend HTTP API (password resets, etc.).
 * Never logs API keys, message bodies with tokens, or full recipients beyond safe counts.
 * Never reports sent:true unless Resend accepts the message (2xx + id).
 */
@Injectable()
export class MailService {
  private readonly logger = createLogger('MailService');

  /** Env keys that must be present (and non-empty after trim) for outbound mail. */
  missingConfigKeys(): string[] {
    const missing: string[] = [];
    if (!process.env.RESEND_API_KEY?.trim()) missing.push('RESEND_API_KEY');
    if (!process.env.RESEND_FROM_EMAIL?.trim()) missing.push('RESEND_FROM_EMAIL');
    return missing;
  }

  isConfigured(): boolean {
    return this.missingConfigKeys().length === 0;
  }

  async sendMail(input: SendMailInput): Promise<MailSendResult> {
    if (!this.isConfigured()) {
      this.logger.warn('Resend send skipped (resend_not_configured)');
      return { sent: false, reason: 'resend_not_configured' };
    }

    const apiKey = process.env.RESEND_API_KEY!.trim();
    const fromEmail = process.env.RESEND_FROM_EMAIL!.trim();
    const fromName = process.env.RESEND_FROM_NAME?.trim() || 'AJ ACADEMY';
    const from = `"${fromName.replace(/"/g, '')}" <${fromEmail}>`;

    try {
      const res = await fetch(RESEND_API_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [input.to],
          subject: input.subject,
          text: input.text,
          html: input.html,
        }),
      });

      let body: { id?: string; message?: string; name?: string } | null = null;
      try {
        body = (await res.json()) as { id?: string; message?: string; name?: string };
      } catch {
        body = null;
      }

      if (!res.ok || !body?.id) {
        this.logger.warn('Resend send failed', {
          status: res.status,
          error: body?.message || body?.name || 'unknown',
        });
        return { sent: false, reason: 'resend_send_failed' };
      }

      this.logger.log('Resend message accepted');
      return { sent: true, id: body.id };
    } catch (err) {
      this.logger.warn('Resend send failed', {
        error: err instanceof Error ? err.message : 'unknown',
      });
      return { sent: false, reason: 'resend_send_failed' };
    }
  }
}
