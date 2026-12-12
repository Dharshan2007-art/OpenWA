import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AutomationModule } from '../automation/automation.module';
import { WhatsAppCloudModule } from '../whatsapp-cloud/whatsapp-cloud.module';
import { GeminiAiConnectionConfig } from './entities/gemini-ai-connection-config.entity';
import { GeminiAiKnowledge } from './entities/gemini-ai-knowledge.entity';
import { GeminiAiConversationMessage } from './entities/gemini-ai-conversation-message.entity';
import { GeminiAiHandover } from './entities/gemini-ai-handover.entity';
import { GeminiAiUsageEvent } from './entities/gemini-ai-usage-event.entity';
import { GeminiClientService } from './gemini-client.service';
import { GeminiOrchestratorService } from './gemini-orchestrator.service';
import { GeminiAiInboundService } from './gemini-ai-inbound.service';
import { GeminiCloudInboundService } from './gemini-cloud-inbound.service';
import { GeminiAiAdminService } from './gemini-ai-admin.service';
import { GeminiAiController } from './gemini-ai.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature(
      [
        GeminiAiConnectionConfig,
        GeminiAiKnowledge,
        GeminiAiConversationMessage,
        GeminiAiHandover,
        GeminiAiUsageEvent,
      ],
      'data',
    ),
    forwardRef(() => AutomationModule),
    forwardRef(() => WhatsAppCloudModule),
  ],
  controllers: [GeminiAiController],
  providers: [
    GeminiClientService,
    GeminiOrchestratorService,
    GeminiAiInboundService,
    GeminiCloudInboundService,
    GeminiAiAdminService,
  ],
  exports: [GeminiAiInboundService, GeminiCloudInboundService, GeminiOrchestratorService, GeminiClientService],
})
export class GeminiAiModule {}
