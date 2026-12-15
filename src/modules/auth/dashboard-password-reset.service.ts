import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThan, MoreThan, Repository } from 'typeorm';
import { createLogger } from '../../common/services/logger.service';
import { BrowserSessionService } from './browser-session.service';
import {
  createDashboardPasswordResetToken,
  DASHBOARD_PASSWORD_RESET_TTL_MS,
  evaluateDashboardPasswordPolicy,
  hashDashboardPassword,
  hashDashboardPasswordResetToken,
  normalizeDashboardLoginEmail,
  readDashboardLoginPasswordHash,
  resolveDashboardLoginApiKeyCandidates,
  resolveEffectiveDashboardPasswordHash,
} from './dashboard-email-login';
import { DashboardLoginCredential } from './entities/dashboard-login-credential.entity';
import { DashboardPasswordResetToken } from './entities/dashboard-password-reset-token.entity';
import { MailService } from './mail.service';
import { AuthService } from './auth.service';

export const PASSWORD_RESET_GENERIC_MESSAGE =
  'If an account exists for this email address, a password reset link will be sent.';

@Injectable()
export class DashboardPasswordResetService {
  private readonly logger = createLogger('DashboardPasswordResetService');

  constructor(
    @InjectRepository(DashboardPasswordResetToken, 'data')
    private readonly tokenRepo: Repository<DashboardPasswordResetToken>,
    @InjectRepository(DashboardLoginCredential, 'data')
    private readonly credentialRepo: Repository<DashboardLoginCredential>,
    private readonly mailService: MailService,
    private readonly browserSessionService: BrowserSessionService,
    private readonly authService: AuthService,
  ) {}

  getConfiguredEmail(): string {
    return normalizeDashboardLoginEmail(process.env.DASHBOARD_LOGIN_EMAIL);
  }

  isMailConfigured(): boolean {
    return this.mailService.isConfigured();
  }

  missingMailConfigKeys(): string[] {
    return this.mailService.missingConfigKeys();
  }

  /** Operator-only: log missing Resend key *names* (never values). */
  logMailUnavailable(): void {
    const missing = this.missingMailConfigKeys();
    this.logger.warn(
      `Password reset unavailable (resend_not_configured; missing=${missing.join(',') || 'unknown'})`,
    );
  }

  async getEffectivePasswordHash(): Promise<string> {
    const email = this.getConfiguredEmail();
    let dbHash: string | null = null;
    if (email) {
      const row = await this.resolveCredentialForAuthorizedEmail(email);
      dbHash = row?.passwordHash ?? null;
    }
    return resolveEffectiveDashboardPasswordHash(process.env.DASHBOARD_LOGIN_PASSWORD_HASH, dbHash);
  }

  /**
   * Dashboard login is single-operator: one authorized env email at a time.
   * After `DASHBOARD_LOGIN_EMAIL` changes, a password-reset override stored under the previous
   * email must follow the new authorized address; otherwise login falls back to a stale env hash.
   * Only rebinds when exactly one credential row exists (ambiguous multi-row DBs stay untouched).
   */
  private async resolveCredentialForAuthorizedEmail(
    email: string,
  ): Promise<DashboardLoginCredential | null> {
    const existing = await this.credentialRepo.findOne({ where: { emailNormalized: email } });
    if (existing) return existing;

    const rows = await this.credentialRepo.find({ take: 2 });
    if (rows.length !== 1) return null;

    const orphan = rows[0];
    if (orphan.emailNormalized === email) return orphan;

    orphan.emailNormalized = email;
    const saved = await this.credentialRepo.save(orphan);
    // Never log email local-parts/domains — only that a rebind occurred.
    this.logger.warn('Rebound dashboard login credential to current authorized email');
    return saved;
  }

  /**
   * Always returns the same public message. Sends via shared MailService (Resend) only when
   * configured and the email matches the authorized dashboard account.
   * Never claims delivery on failure — callers must inspect MailService / logs, not the public body.
   */
  async requestReset(submittedEmail: unknown): Promise<{ message: string }> {
    const configuredEmail = this.getConfiguredEmail();
    const email =
      typeof submittedEmail === 'string' ? normalizeDashboardLoginEmail(submittedEmail) : '';

    if (!configuredEmail || !email || email !== configuredEmail) {
      return { message: PASSWORD_RESET_GENERIC_MESSAGE };
    }

    const rawToken = createDashboardPasswordResetToken();
    const tokenHash = hashDashboardPasswordResetToken(rawToken, process.env.API_KEY_PEPPER);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + DASHBOARD_PASSWORD_RESET_TTL_MS);

    // Invalidate prior unused tokens for this account.
    await this.tokenRepo
      .createQueryBuilder()
      .update(DashboardPasswordResetToken)
      .set({ usedAt: now })
      .where('emailNormalized = :email', { email })
      .andWhere('usedAt IS NULL')
      .execute();

    await this.tokenRepo.save(
      this.tokenRepo.create({
        tokenHash,
        emailNormalized: email,
        expiresAt,
        usedAt: null,
      }),
    );

    const baseUrl = (process.env.BASE_URL || '').replace(/\/$/, '');
    if (!baseUrl.startsWith('https://') && process.env.NODE_ENV === 'production') {
      this.logger.warn('Password reset aborted: BASE_URL must be https in production');
      return { message: PASSWORD_RESET_GENERIC_MESSAGE };
    }
    const origin = baseUrl || 'http://localhost:2785';
    const resetUrl = `${origin}/reset-password?token=${encodeURIComponent(rawToken)}`;

    const subject = 'Reset your AJ ACADEMY dashboard password';
    const text =
      `AJ ACADEMY\n\n` +
      `We received a request to reset your dashboard password.\n\n` +
      `Open this link to choose a new password (expires in 30 minutes):\n${resetUrl}\n\n` +
      `If you did not request this, you can ignore this email.`;
    const html =
      `<div style="font-family:Arial,sans-serif;line-height:1.5;color:#111">` +
      `<h2 style="margin:0 0 12px">AJ ACADEMY</h2>` +
      `<p>We received a request to reset your dashboard password.</p>` +
      `<p><a href="${resetUrl}" style="display:inline-block;padding:10px 16px;background:#111;color:#fff;text-decoration:none;border-radius:6px">Reset Password</a></p>` +
      `<p style="font-size:13px;color:#555">This link expires after 30 minutes.</p>` +
      `<p style="font-size:13px;color:#555">If you did not request a reset, you can ignore this email.</p>` +
      `</div>`;

    const send = await this.mailService.sendMail({
      to: email,
      subject,
      text,
      html,
    });

    if (!send.sent) {
      this.logger.warn('Password reset email was not delivered', {
        reason: send.reason,
        provider: 'resend',
      });
      // Public body stays generic (anti-enumeration). Delivery was not confirmed.
      return { message: PASSWORD_RESET_GENERIC_MESSAGE };
    }

    this.logger.log('Password reset email accepted by Resend');
    return { message: PASSWORD_RESET_GENERIC_MESSAGE };
  }

  async validateToken(rawToken: unknown): Promise<{ valid: boolean }> {
    const row = await this.findActiveToken(rawToken);
    return { valid: Boolean(row) };
  }

  async confirmReset(input: {
    token: unknown;
    password: unknown;
    confirmPassword: unknown;
  }): Promise<{ ok: true } | { ok: false; reason: string }> {
    const policy = evaluateDashboardPasswordPolicy(input.password, input.confirmPassword);
    if (!policy.ok) return { ok: false, reason: policy.reason };

    const row = await this.findActiveToken(input.token);
    if (!row) return { ok: false, reason: 'token_invalid' };

    const configuredEmail = this.getConfiguredEmail();
    if (!configuredEmail || row.emailNormalized !== configuredEmail) {
      return { ok: false, reason: 'token_invalid' };
    }

    const passwordHash = hashDashboardPassword(policy.password);
    let credential = await this.resolveCredentialForAuthorizedEmail(configuredEmail);
    if (!credential) {
      credential = this.credentialRepo.create({
        emailNormalized: configuredEmail,
        passwordHash,
      });
    } else {
      credential.passwordHash = passwordHash;
    }
    await this.credentialRepo.save(credential);

    row.usedAt = new Date();
    await this.tokenRepo.save(row);

    // Invalidate all dashboard browser sessions for the login ADMIN API key(s).
    await this.revokeDashboardSessions();

    this.logger.log('Dashboard password reset completed');
    return { ok: true };
  }

  private async findActiveToken(rawToken: unknown): Promise<DashboardPasswordResetToken | null> {
    if (typeof rawToken !== 'string' || !rawToken.trim()) return null;
    const tokenHash = hashDashboardPasswordResetToken(rawToken.trim(), process.env.API_KEY_PEPPER);
    const now = new Date();
    return this.tokenRepo.findOne({
      where: {
        tokenHash,
        usedAt: IsNull(),
        expiresAt: MoreThan(now),
      },
    });
  }

  private async revokeDashboardSessions(): Promise<void> {
    const candidates = resolveDashboardLoginApiKeyCandidates(
      process.env.DASHBOARD_LOGIN_API_KEY,
      process.env.API_MASTER_KEY,
    );
    for (const raw of candidates) {
      try {
        const key = await this.authService.validateApiKey(raw, undefined, undefined, {
          recordUsage: false,
        });
        await this.browserSessionService.revokeByApiKeyId(key.id);
      } catch {
        // Key may not resolve; continue other candidates.
      }
    }
  }

  /** Test helper / ops: expose whether env hash is overridden — never returns hash material. */
  async hasCredentialOverride(): Promise<boolean> {
    const email = this.getConfiguredEmail();
    if (!email) return false;
    const row = await this.resolveCredentialForAuthorizedEmail(email);
    return Boolean(row && readDashboardLoginPasswordHash(row.passwordHash));
  }

  async pruneExpiredTokens(now = new Date()): Promise<number> {
    const result = await this.tokenRepo.delete({ expiresAt: LessThan(now) });
    return result.affected ?? 0;
  }
}
