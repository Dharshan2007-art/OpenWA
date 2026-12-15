import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UnauthorizedException,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { Public } from './decorators/auth.decorators';
import { assertBrowserCsrfSafe } from './browser-session.util';
import {
  DashboardPasswordResetService,
  PASSWORD_RESET_GENERIC_MESSAGE,
} from './dashboard-password-reset.service';

@ApiTags('auth')
@Controller('auth/password-reset')
export class DashboardPasswordResetController {
  constructor(
    private readonly resetService: DashboardPasswordResetService,
    private readonly configService: ConfigService,
  ) {}

  @Post('request')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({ short: { limit: 3, ttl: 60_000 }, medium: { limit: 10, ttl: 3_600_000 } })
  @ApiOperation({ summary: 'Request a dashboard password-reset email (generic response)' })
  async requestReset(
    @Body() body: { email?: unknown },
    @Req() req: Request,
  ): Promise<{ message: string }> {
    const trustedProxies = this.configService.get<string[]>('security.trustedProxies') ?? [];
    assertBrowserCsrfSafe(req, trustedProxies);

    if (!this.resetService.isMailConfigured()) {
      // Same public body for every email so missing Resend config cannot be used for enumeration.
      this.resetService.logMailUnavailable();
      throw new ServiceUnavailableException(
        'Password reset is temporarily unavailable. Contact your administrator.',
      );
    }

    const result = await this.resetService.requestReset(body?.email);
    return { message: result.message };
  }

  @Get('validate')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({ short: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Check whether a password-reset token is still usable' })
  async validate(@Query('token') token?: string): Promise<{ valid: boolean }> {
    return this.resetService.validateToken(token);
  }

  @Post('confirm')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({ short: { limit: 5, ttl: 60_000 }, medium: { limit: 20, ttl: 3_600_000 } })
  @ApiOperation({ summary: 'Set a new dashboard password using a one-time reset token' })
  async confirm(
    @Body() body: { token?: unknown; password?: unknown; confirmPassword?: unknown },
    @Req() req: Request,
  ): Promise<{ ok: true }> {
    const trustedProxies = this.configService.get<string[]>('security.trustedProxies') ?? [];
    assertBrowserCsrfSafe(req, trustedProxies);

    const result = await this.resetService.confirmReset({
      token: body?.token,
      password: body?.password,
      confirmPassword: body?.confirmPassword,
    });

    if (!result.ok) {
      if (
        result.reason === 'password_missing' ||
        result.reason === 'password_too_short' ||
        result.reason === 'password_too_long' ||
        result.reason === 'password_mismatch_confirm'
      ) {
        throw new BadRequestException(publicPasswordResetError(result.reason));
      }
      throw new UnauthorizedException('This reset link is invalid or has expired');
    }

    return { ok: true };
  }
}

function publicPasswordResetError(reason: string): string {
  switch (reason) {
    case 'password_too_short':
      return 'Password must be at least 8 characters';
    case 'password_too_long':
      return 'Password is too long';
    case 'password_mismatch_confirm':
      return 'Passwords do not match';
    case 'password_missing':
      return 'Password is required';
    default:
      return 'Unable to reset password';
  }
}
