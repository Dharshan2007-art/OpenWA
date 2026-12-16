import { Controller, Get, Post, Req, Res } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../auth/decorators/auth.decorators';
import { metaHubParamsFromUrl } from './whatsapp-cloud-signature';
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
  async verify(@Req() req: Request, @Res() res: Response): Promise<void> {
    const result = await this.webhooks.verifySubscription(metaHubParamsFromUrl(req.originalUrl || req.url));
    res.status(result.status);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(result.body ?? '');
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
