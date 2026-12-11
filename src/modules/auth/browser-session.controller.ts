import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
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
import { AuthService } from './auth.service';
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
import { evaluateDashboardEmailPassword, readDashboardLoginApiKey } from './dashboard-email-login';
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

    const passwordCheck = evaluateDashboardEmailPassword({
      configuredEmail: process.env.DASHBOARD_LOGIN_EMAIL,
      configuredHash: process.env.DASHBOARD_LOGIN_PASSWORD_HASH,
      configuredApiKey: process.env.DASHBOARD_LOGIN_API_KEY,
      submittedEmail: body?.email,
      submittedPassword: body?.password,
    });
    if (!passwordCheck.ok) {
      // Reason codes only — never log email, password, hash, or API key material.
      this.logger.warn(`Dashboard email login rejected (${passwordCheck.reason})`);
      throw new UnauthorizedException('Invalid email or password');
    }

    const configuredApiKey = readDashboardLoginApiKey(process.env.DASHBOARD_LOGIN_API_KEY);
    const clientIp = resolveClientIp(req, trustedProxies);
    let apiKey: ApiKey;

    try {
      apiKey = await this.authService.validateApiKey(configuredApiKey, clientIp, undefined, {
        recordUsage: false,
      });
    } catch {
      this.logger.warn('Dashboard email login rejected (api_key_invalid)');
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
