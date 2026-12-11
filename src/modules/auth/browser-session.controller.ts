import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Logger,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { CurrentApiKey, HeaderAuthOnly, Public } from './decorators/auth.decorators';
import { ApiKey, ApiKeyRole } from './entities/api-key.entity';
import { AuthService, UnresolvedApiKeyException } from './auth.service';
import { resolveClientIp } from '../../common/utils/ip';
import { BrowserSessionLogoutResponseDto, BrowserSessionResponseDto } from './dto';
import { BrowserSessionService } from './browser-session.service';
import {
  assertBrowserCsrfSafe,
  extractBrowserSessionCookie,
  formatSessionClearCookie,
  formatSessionSetCookie,
  isSecureCookieRequest,
} from './browser-session.util';
import {
  dashboardLoginApiKeyMatchesMaster,
  describeDashboardEmailMismatch,
  evaluateDashboardEmailPassword,
  resolveDashboardLoginApiKeyCandidates,
} from './dashboard-email-login';
import { DashboardPasswordResetService } from './dashboard-password-reset.service';
import { EngineFactory } from '../../engine/engine.factory';
import { presentedApiKey } from '../../common/security/bearer-token';

@ApiTags('auth')
@Controller('auth')
export class BrowserSessionController {
  private readonly logger = new Logger(BrowserSessionController.name);

  constructor(
    private readonly browserSessionService: BrowserSessionService,
    private readonly engineFactory: EngineFactory,
    private readonly configService: ConfigService,
    private readonly authService: AuthService,
    private readonly passwordResetService: DashboardPasswordResetService,
  ) {}

  @Post('session')
  @HeaderAuthOnly()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Exchange an API key header for an HttpOnly browser session cookie' })
  @ApiHeader({ name: 'X-API-Key', description: 'API key to exchange for a browser session' })
  @ApiResponse({ status: 200, description: 'Browser session established', type: BrowserSessionResponseDto })
  @ApiResponse({ status: 401, description: 'Invalid or missing API key header' })
  @ApiResponse({
    status: 403,
    description:
      'The key is valid but refused here: its allowedIps exclude this client, or it is restricted to selected chats',
  })
  async createSession(
    @CurrentApiKey() apiKey: ApiKey | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<BrowserSessionResponseDto> {
    if (!apiKey || !presentedApiKey(req.headers)) {
      throw new UnauthorizedException('API key header is required');
    }
    const priorToken = extractBrowserSessionCookie(req.headers?.cookie);
    if (priorToken) {
      await this.browserSessionService.revokeByToken(priorToken);
    }
    const { token, ttlMs } = await this.browserSessionService.createSession(apiKey);
    const trustedProxies = this.configService.get<string[]>('security.trustedProxies') ?? [];
    const secureOverride = this.configService.get<boolean | undefined>('auth.dashboardSessionCookieSecure');
    const secure = isSecureCookieRequest(req, trustedProxies, secureOverride);
    res.setHeader('Set-Cookie', formatSessionSetCookie(token, Math.floor(ttlMs / 1000), secure));
    res.setHeader('Cache-Control', 'no-store');
    return {
      valid: true,
      role: apiKey.role,
      engineType: this.engineFactory.getCurrentEngine(),
      scoped: (apiKey.allowedSessions?.length ?? 0) > 0,
      apiKeyId: apiKey.id,
    };
  }


  @Post('session/email')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Create a dashboard session using configured email and password' })
  async createEmailSession(
    @Body() body: { email?: unknown; password?: unknown },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<BrowserSessionResponseDto> {
    const trustedProxies = this.configService.get<string[]>('security.trustedProxies') ?? [];

    // Public routes bypass ApiKeyGuard, so enforce browser CSRF checks here.
    assertBrowserCsrfSafe(req, trustedProxies);

    const apiKeyCandidates = resolveDashboardLoginApiKeyCandidates(
      process.env.DASHBOARD_LOGIN_API_KEY,
      process.env.API_MASTER_KEY,
    );
    const effectiveHash = await this.passwordResetService.getEffectivePasswordHash();
    const passwordCheck = evaluateDashboardEmailPassword({
      configuredEmail: process.env.DASHBOARD_LOGIN_EMAIL,
      configuredHash: effectiveHash,
      // Any resolved candidate satisfies the "API key configured" gate; empty means neither env is set.
      configuredApiKey: apiKeyCandidates[0],
      submittedEmail: body?.email,
      submittedPassword: body?.password,
    });
    if (!passwordCheck.ok) {
      // Reason codes + safe length/shape flags only — never log email, password, hash, or API keys.
      if (passwordCheck.reason === 'email_mismatch') {
        const mismatch = describeDashboardEmailMismatch(
          process.env.DASHBOARD_LOGIN_EMAIL,
          body?.email,
        );
        this.logger.warn(
          `Dashboard email login rejected (email_mismatch; configuredPresent=${mismatch.configuredPresent}; submittedPresent=${mismatch.submittedPresent}; lengthsEqual=${mismatch.lengthsEqual}; bothHaveAt=${mismatch.bothHaveAt})`,
        );
      } else {
        this.logger.warn(`Dashboard email login rejected (${passwordCheck.reason})`);
      }
      throw new UnauthorizedException('Invalid email or password');
    }

    const clientIp = resolveClientIp(req, trustedProxies);
    let apiKey: ApiKey | undefined;
    let lastKeyFailure: string = 'api_key_invalid';

    for (let i = 0; i < apiKeyCandidates.length; i++) {
      const candidate = apiKeyCandidates[i];
      try {
        apiKey = await this.authService.validateApiKey(candidate, clientIp, undefined, {
          recordUsage: false,
        });
        if (i > 0) {
          // Safe ops signal: login key missed the DB; master key worked (common Free-tier seed mismatch).
          this.logger.warn(
            'Dashboard email login authenticated via API_MASTER_KEY after DASHBOARD_LOGIN_API_KEY miss',
          );
        }
        break;
      } catch (err) {
        const failureKind = describeDashboardApiKeyFailure(err);
        lastKeyFailure = failureKind;
        // Only try the next candidate when this one simply did not resolve to a stored key.
        if (!(err instanceof UnresolvedApiKeyException)) {
          this.logger.warn(`Dashboard email login rejected (${failureKind})`);
          throw new UnauthorizedException('Dashboard login is not configured correctly');
        }
      }
    }

    if (!apiKey) {
      const keysMatch = dashboardLoginApiKeyMatchesMaster(
        process.env.DASHBOARD_LOGIN_API_KEY,
        process.env.API_MASTER_KEY,
      );
      // Booleans only — never log key material, lengths of secrets, or hashes.
      this.logger.warn(
        `Dashboard email login rejected (${lastKeyFailure}; login_master_equal=${keysMatch})`,
      );
      throw new UnauthorizedException('Dashboard login is not configured correctly');
    }

    if (apiKey.role !== ApiKeyRole.ADMIN) {
      this.logger.warn('Dashboard email login rejected (api_key_not_admin)');
      throw new UnauthorizedException('Dashboard login is not configured correctly');
    }

    const priorToken = extractBrowserSessionCookie(req.headers?.cookie);
    if (priorToken) {
      await this.browserSessionService.revokeByToken(priorToken);
    }

    const { token, ttlMs } = await this.browserSessionService.createSession(apiKey);
    const secureOverride = this.configService.get<boolean | undefined>('auth.dashboardSessionCookieSecure');
    const secure = isSecureCookieRequest(req, trustedProxies, secureOverride);

    res.setHeader('Set-Cookie', formatSessionSetCookie(token, Math.floor(ttlMs / 1000), secure));
    res.setHeader('Cache-Control', 'no-store');

    return {
      valid: true,
      role: apiKey.role,
      engineType: this.engineFactory.getCurrentEngine(),
      scoped: (apiKey.allowedSessions?.length ?? 0) > 0,
      apiKeyId: apiKey.id,
    };
  }

  @Get('session')
  @ApiOperation({ summary: 'Validate the active browser session cookie or API key header' })
  @ApiResponse({ status: 200, description: 'Active session details', type: BrowserSessionResponseDto })
  @ApiResponse({ status: 401, description: 'Missing, expired, or revoked session' })
  @ApiResponse({ status: 403, description: 'Session key refused by IP or chat restrictions' })
  getSession(
    @CurrentApiKey() apiKey: ApiKey | undefined,
    @Res({ passthrough: true }) res: Response,
  ): BrowserSessionResponseDto {
    if (!apiKey) {
      throw new UnauthorizedException('Session is required');
    }
    res.setHeader('Cache-Control', 'no-store');
    return {
      valid: true,
      role: apiKey.role,
      engineType: this.engineFactory.getCurrentEngine(),
      scoped: (apiKey.allowedSessions?.length ?? 0) > 0,
      apiKeyId: apiKey.id,
    };
  }

  @Delete('session')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke the current browser session and clear the session cookie' })
  @ApiResponse({ status: 200, description: 'Session cleared', type: BrowserSessionLogoutResponseDto })
  @ApiResponse({ status: 403, description: 'CSRF check failed for a cookie-authenticated logout request' })
  async deleteSession(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<BrowserSessionLogoutResponseDto> {
    const trustedProxies = this.configService.get<string[]>('security.trustedProxies') ?? [];
    const token = extractBrowserSessionCookie(req.headers?.cookie);
    if (token) {
      assertBrowserCsrfSafe(req, trustedProxies);
      await this.browserSessionService.revokeByToken(token);
    }
    const secureOverride = this.configService.get<boolean | undefined>('auth.dashboardSessionCookieSecure');
    const secure = isSecureCookieRequest(req, trustedProxies, secureOverride);
    res.setHeader('Set-Cookie', formatSessionClearCookie(secure));
    res.setHeader('Cache-Control', 'no-store');
    return { ok: true };
  }
}

/** Map validateApiKey failures to stable reason codes — never include exception messages (may echo key material). */
function describeDashboardApiKeyFailure(err: unknown): string {
  if (err instanceof UnresolvedApiKeyException) return 'api_key_invalid';
  if (err instanceof HttpException) {
    const status = err.getStatus();
    if (status === HttpStatus.UNAUTHORIZED) return 'api_key_unauthorized';
    if (status === HttpStatus.FORBIDDEN) return 'api_key_forbidden';
    return `api_key_http_${status}`;
  }
  return 'api_key_unexpected';
}
