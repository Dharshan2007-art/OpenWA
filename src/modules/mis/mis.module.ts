import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MisController } from './mis.controller';
import { MisService } from './mis.service';
import { Session } from '../session/entities/session.entity';
import { Message } from '../message/entities/message.entity';
import { MessageBatch } from '../message/entities/message-batch.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Session, Message, MessageBatch], 'data')],
  controllers: [MisController],
  providers: [MisService],
})
export class MisModule {}