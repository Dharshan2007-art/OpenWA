import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { RequireRole, RequireUnscopedKey } from '../auth/decorators/auth.decorators';
import { ApiKeyRole } from '../auth/entities/api-key.entity';
import {
  buildWhatsAppCloudStatusView,
  resolveWhatsAppCloudConfig,
} from './whatsapp-cloud.config';
import { WhatsAppCloudMessagesService } from './whatsapp-cloud-messages.service';
import { SendCloudTextDto } from './dto/send-text.dto';
import { SendCloudTemplateDto } from './dto/send-template.dto';
import { SendCloudMediaDto } from './dto/send-media.dto';

/**
 * Authenticated management + outbound send surface for WhatsApp Cloud API.
 * Secrets are never returned — only configuration status and masked IDs.
 */
@ApiTags('whatsapp-cloud')
@RequireUnscopedKey()
@Controller('whatsapp-cloud')
export class WhatsAppCloudAdminController {
  constructor(
    private readonly messages: WhatsAppCloudMessagesService,
    private readonly configService: ConfigService,
  ) {}

  @Get('status')
  @RequireRole(ApiKeyRole.ADMIN)
  @ApiOperation({ summary: 'WhatsApp Cloud API configuration status (secrets redacted)' })
  @ApiResponse({ status: 200, description: 'Safe status view' })
  getStatus() {
    const config = resolveWhatsAppCloudConfig();
    const port = this.configService.get<number>('port', 2785);
    const baseUrl = process.env.BASE_URL || `http://localhost:${port}`;
    return buildWhatsAppCloudStatusView(config, baseUrl);
  }

  @Post('test-connection')
  @RequireRole(ApiKeyRole.ADMIN)
  @ApiOperation({ summary: 'Verify Graph API access token + phone number id' })
  @ApiResponse({ status: 200, description: 'Connection ok' })
  @ApiResponse({ status: 401, description: 'Invalid or expired access token' })
  @ApiResponse({ status: 503, description: 'Cloud API disabled or incomplete config' })
  testConnection() {
    return this.messages.testConnection();
  }

  @Post('messages/text')
  @RequireRole(ApiKeyRole.OPERATOR)
  @ApiOperation({ summary: 'Send a Cloud API text message' })
  @ApiResponse({ status: 201, description: 'Message accepted by Meta' })
  async sendText(@Body() dto: SendCloudTextDto) {
    return this.messages.sendText(dto);
  }

  @Post('messages/template')
  @RequireRole(ApiKeyRole.OPERATOR)
  @ApiOperation({ summary: 'Send a Cloud API template message' })
  @ApiResponse({ status: 201, description: 'Template message accepted by Meta' })
  async sendTemplate(@Body() dto: SendCloudTemplateDto) {
    return this.messages.sendTemplate(dto);
  }

  @Post('messages/media')
  @RequireRole(ApiKeyRole.OPERATOR)
  @ApiOperation({ summary: 'Send a Cloud API media message (link or media id)' })
  @ApiResponse({ status: 201, description: 'Media message accepted by Meta' })
  async sendMedia(@Body() dto: SendCloudMediaDto) {
    return this.messages.sendMedia(dto);
  }
}
