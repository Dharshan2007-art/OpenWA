import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { MisService } from './mis.service';
import { MisQueryDto } from './dto/mis-query.dto';
import { RequireRole, RequireUnscopedKey } from '../auth/decorators/auth.decorators';
import { ApiKeyRole } from '../auth/entities/api-key.entity';

@ApiTags('mis')
@Controller('mis')
export class MisController {
  constructor(private readonly mis: MisService) {}

  @Get('summary')
  @RequireRole(ApiKeyRole.ADMIN)
  @RequireUnscopedKey()
  @ApiOperation({ summary: 'MIS summary: totals, per session, per type, daily and monthly (outgoing messages)' })
  summary(@Query() q: MisQueryDto) {
    return this.mis.getSummary(q);
  }

  @Get('campaigns')
  @RequireRole(ApiKeyRole.ADMIN)
  @RequireUnscopedKey()
  @ApiOperation({ summary: 'MIS campaign report (bulk batches) with delivered/read counts from stored receipts' })
  campaigns(@Query() q: MisQueryDto) {
    return this.mis.getCampaigns(q);
  }

  @Get('recipients')
  @RequireRole(ApiKeyRole.ADMIN)
  @RequireUnscopedKey()
  @ApiOperation({ summary: 'MIS recipient report: per chat outcome counts' })
  recipients(@Query() q: MisQueryDto) {
    return this.mis.getRecipients(q);
  }

  @Get('messages')
  @RequireRole(ApiKeyRole.ADMIN)
  @RequireUnscopedKey()
  @ApiOperation({ summary: 'MIS drill-down: the stored outgoing messages behind a report count, with the same filters' })
  messages(@Query() q: MisQueryDto) {
    return this.mis.getMessages(q);
  }
}