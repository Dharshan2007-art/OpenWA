import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequireRole, RequireUnscopedKey } from '../auth/decorators/auth.decorators';
import { ApiKeyRole } from '../auth/entities/api-key.entity';
import { GeminiAiAdminService } from './gemini-ai-admin.service';
import type { GeminiKnowledgeKind } from './entities/gemini-ai-knowledge.entity';
import type { GeminiBusinessHours, GeminiReplyPriority } from './entities/gemini-ai-connection-config.entity';

@ApiTags('gemini-ai')
@Controller('gemini-ai')
@RequireUnscopedKey()
export class GeminiAiController {
  constructor(private readonly admin: GeminiAiAdminService) {}

  @Get('status')
  @RequireRole(ApiKeyRole.ADMIN)
  @ApiOperation({ summary: 'Gemini env status (no secrets)' })
  status() {
    return this.admin.globalStatus();
  }

  @Get('configs')
  @RequireRole(ApiKeyRole.ADMIN)
  listConfigs() {
    return this.admin.listConfigs();
  }

  @Get('configs/:connectionKey')
  @RequireRole(ApiKeyRole.ADMIN)
  getConfig(@Param('connectionKey') connectionKey: string) {
    return this.admin.getConfig(decodeURIComponent(connectionKey));
  }

  @Put('configs/:connectionKey')
  @RequireRole(ApiKeyRole.ADMIN)
  updateConfig(
    @Param('connectionKey') connectionKey: string,
    @Body()
    body: Partial<{
      enabled: boolean;
      model: string | null;
      systemInstructions: string | null;
      welcomeMessage: string | null;
      fallbackMessage: string | null;
      responseLanguage: string;
      maxResponseLength: number;
      responseDelayMs: number;
      temperature: number | null;
      replyPriority: GeminiReplyPriority;
      maxRepliesPerConversation: number;
      memoryMessageLimit: number;
      businessHours: GeminiBusinessHours | null;
    }>,
  ) {
    return this.admin.updateConfig(decodeURIComponent(connectionKey), body ?? {});
  }

  @Get('knowledge/:connectionKey')
  @RequireRole(ApiKeyRole.ADMIN)
  listKnowledge(@Param('connectionKey') connectionKey: string) {
    return this.admin.listKnowledge(decodeURIComponent(connectionKey));
  }

  @Post('knowledge/:connectionKey')
  @RequireRole(ApiKeyRole.ADMIN)
  createKnowledge(
    @Param('connectionKey') connectionKey: string,
    @Body()
    body: {
      kind?: GeminiKnowledgeKind;
      title?: string;
      content?: string;
      enabled?: boolean;
      sortOrder?: number;
    },
  ) {
    return this.admin.createKnowledge({
      connectionKey: decodeURIComponent(connectionKey),
      kind: body?.kind ?? 'other',
      title: body?.title ?? '',
      content: body?.content ?? '',
      enabled: body?.enabled,
      sortOrder: body?.sortOrder,
    });
  }

  @Put('knowledge/item/:id')
  @RequireRole(ApiKeyRole.ADMIN)
  updateKnowledge(
    @Param('id') id: string,
    @Body()
    body: Partial<{
      kind: GeminiKnowledgeKind;
      title: string;
      content: string;
      enabled: boolean;
      sortOrder: number;
    }>,
  ) {
    return this.admin.updateKnowledge(id, body ?? {});
  }

  @Delete('knowledge/item/:id')
  @RequireRole(ApiKeyRole.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteKnowledge(@Param('id') id: string) {
    await this.admin.deleteKnowledge(id);
  }

  @Get('conversations/:connectionKey')
  @RequireRole(ApiKeyRole.ADMIN)
  listConversations(
    @Param('connectionKey') connectionKey: string,
    @Query('customerKey') customerKey?: string,
    @Query('limit') limit?: string,
  ) {
    return this.admin.listConversations(
      decodeURIComponent(connectionKey),
      customerKey,
      limit ? Number.parseInt(limit, 10) : 50,
    );
  }

  @Delete('conversations/:connectionKey')
  @RequireRole(ApiKeyRole.ADMIN)
  clearConversation(
    @Param('connectionKey') connectionKey: string,
    @Query('customerKey') customerKey: string,
  ) {
    return this.admin.clearConversation(decodeURIComponent(connectionKey), customerKey);
  }

  @Get('handovers/:connectionKey')
  @RequireRole(ApiKeyRole.ADMIN)
  listHandovers(@Param('connectionKey') connectionKey: string) {
    return this.admin.listHandovers(decodeURIComponent(connectionKey));
  }

  @Put('handovers/:connectionKey')
  @RequireRole(ApiKeyRole.ADMIN)
  setHandover(
    @Param('connectionKey') connectionKey: string,
    @Body() body: { customerKey?: string; state?: 'bot' | 'human' | 'paused'; reason?: string },
  ) {
    return this.admin.setHandover(
      decodeURIComponent(connectionKey),
      body?.customerKey ?? '',
      body?.state ?? 'bot',
      body?.reason,
    );
  }

  @Get('usage/:connectionKey')
  @RequireRole(ApiKeyRole.ADMIN)
  usage(@Param('connectionKey') connectionKey: string) {
    return this.admin.usage(decodeURIComponent(connectionKey));
  }

  @Post('test/:connectionKey')
  @RequireRole(ApiKeyRole.ADMIN)
  test(
    @Param('connectionKey') connectionKey: string,
    @Body() body: { message?: string; customerKey?: string },
  ) {
    return this.admin.test(
      decodeURIComponent(connectionKey),
      body?.message ?? '',
      body?.customerKey,
    );
  }

  @Get('meta/cloud-key')
  @RequireRole(ApiKeyRole.ADMIN)
  cloudKey() {
    return { connectionKey: this.admin.defaultCloudKey() };
  }
}
