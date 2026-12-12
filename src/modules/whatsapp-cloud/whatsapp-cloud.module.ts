import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WhatsAppCloudWebhookEvent } from './entities/cloud-webhook-event.entity';
import { WhatsAppCloudGraphClient } from './whatsapp-cloud-graph.client';
import { WhatsAppCloudMessagesService } from './whatsapp-cloud-messages.service';
import { WhatsAppCloudWebhookService } from './whatsapp-cloud-webhook.service';
import { WhatsAppCloudWebhookController } from './whatsapp-cloud-webhook.controller';
import { WhatsAppCloudAdminController } from './whatsapp-cloud-admin.controller';
import { GeminiAiModule } from '../gemini-ai/gemini-ai.module';

/**
 * Official Meta WhatsApp Cloud API integration.
 * Coexists with Baileys / whatsapp-web.js engines; does not replace them.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([WhatsAppCloudWebhookEvent], 'data'),
    forwardRef(() => GeminiAiModule),
  ],
  controllers: [WhatsAppCloudWebhookController, WhatsAppCloudAdminController],
  providers: [WhatsAppCloudGraphClient, WhatsAppCloudMessagesService, WhatsAppCloudWebhookService],
  exports: [WhatsAppCloudMessagesService, WhatsAppCloudWebhookService],
})
export class WhatsAppCloudModule {}
