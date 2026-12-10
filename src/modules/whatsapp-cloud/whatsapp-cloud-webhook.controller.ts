import { Controller, Get, Post, Query, Req, Res } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../auth/decorators/auth.decorators';
import { WhatsAppCloudWebhookService } from './whatsapp-cloud-webhook.service';

/**
 * Meta WhatsApp Cloud API callback endpoints.
 *
 * Distinct from OpenWA's outbound webhook management API (`/api/sessions/:id/webhooks`)
 * and from Integration Fabric ingress (`/api/ingress/...`).
 *
 * @Public — Meta cannot present an OpenWA API key. Auth is verify-token (GET) /
 * X-Hub-Signature-256 (POST) using the App Secret.
 */
@ApiTags('whatsapp-cloud')
@Public()
@SkipThrottle()
@Controller('whatsapp-cloud/webhook')
export class WhatsAppCloudWebhookController {
  constructor(private readonly webhooks: WhatsAppCloudWebhookService) {}

  @Get()
  @ApiOperation({ summary: 'Meta webhook verification (hub.challenge)' })
  @ApiResponse({ status: 200, description: 'Plain-text hub.challenge echo on success' })
  @ApiResponse({ status: 403, description: 'Invalid verify token or hub.mode' })
  @ApiResponse({ status: 503, description: 'Cloud API disabled or not configured' })
  verify(
    @Query('hub.mode') mode: string | undefined,
    @Query('hub.verify_token') verifyToken: string | undefined,
    @Query('hub.challenge') challenge: string | undefined,
    @Res() res: Response,
  ): void {
    const result = this.webhooks.verifySubscription({
      'hub.mode': typeof mode === 'string' ? mode : Array.isArray(mode) ? String(mode[0] ?? '') : '',
      'hub.verify_token':
        typeof verifyToken === 'string' ? verifyToken : Array.isArray(verifyToken) ? String(verifyToken[0] ?? '') : '',
      'hub.challenge':
        typeof challenge === 'string' ? challenge : Array.isArray(challenge) ? String(challenge[0] ?? '') : '',
    });
    res.type('text/plain').status(result.status).send(result.body ?? '');
  }

  @Post()
  @ApiOperation({ summary: 'Receive Meta WhatsApp Cloud API webhook events' })
  @ApiResponse({ status: 200, description: 'Event accepted' })
  @ApiResponse({ status: 401, description: 'Invalid X-Hub-Signature-256' })
  @ApiResponse({ status: 400, description: 'Malformed payload' })
  @ApiResponse({ status: 503, description: 'Cloud API disabled or not configured' })
  async receive(
    @Req() req: Request & { rawBody?: Buffer },
    @Res() res: Response,
  ): Promise<void> {
    const rawBody = req.rawBody?.toString('utf8') ?? '';
    const signature = req.headers['x-hub-signature-256'];
    const signatureHeader = Array.isArray(signature) ? signature[0] : signature;
    const result = await this.webhooks.receive(rawBody, signatureHeader);
    res.type('text/plain').status(result.status).send(result.body ?? '');
  }
}
