import { randomUUID } from 'node:crypto';
import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { jsonColumnType } from '../../../common/utils/column-types';

/** Reply priority between existing automation_rules and Gemini. */
export type GeminiReplyPriority = 'rules_then_ai' | 'ai_then_rules' | 'rules_only' | 'ai_only';

/** `session:<uuid>` for Baileys/wwebjs, or `cloud:default` for Meta Cloud API. */
export type GeminiConnectionKey = string;

export type GeminiBusinessHours = {
  enabled: boolean;
  /** 0=Sunday … 6=Saturday */
  days: number[];
  startHour: number;
  endHour: number;
  timezone: string;
  closedMessage: string;
};

/**
 * Per-connection Gemini AI automation settings (data DB).
 * Env supplies API key / defaults; this row holds operator-tunable behaviour.
 */
@Entity('gemini_ai_connection_configs')
@Index('UQ_gemini_ai_connection_configs_key', ['connectionKey'], { unique: true })
export class GeminiAiConnectionConfig {
  /** App-generated: PG migrations use varchar PK without DB uuid default (TypeORM 1.x). */
  @PrimaryColumn('varchar', { length: 36 })
  id!: string;

  @BeforeInsert()
  assignId(): void {
    if (!this.id) this.id = randomUUID();
  }

  @Column({ type: 'varchar', length: 200 })
  connectionKey!: string;

  @Column({ type: 'boolean', default: false })
  enabled!: boolean;

  @Column({ type: 'varchar', length: 120, nullable: true })
  model!: string | null;

  @Column({ type: 'text', nullable: true })
  systemInstructions!: string | null;

  @Column({ type: 'text', nullable: true })
  welcomeMessage!: string | null;

  @Column({ type: 'text', nullable: true })
  fallbackMessage!: string | null;

  @Column({ type: 'varchar', length: 32, default: 'auto' })
  responseLanguage!: string;

  @Column({ type: 'int', default: 800 })
  maxResponseLength!: number;

  @Column({ type: 'int', default: 0 })
  responseDelayMs!: number;

  @Column({ type: 'float', nullable: true })
  temperature!: number | null;

  @Column({ type: 'varchar', length: 32, default: 'rules_then_ai' })
  replyPriority!: GeminiReplyPriority;

  @Column({ type: 'int', default: 20 })
  maxRepliesPerConversation!: number;

  @Column({ type: 'int', default: 12 })
  memoryMessageLimit!: number;

  @Column({ type: jsonColumnType(), nullable: true })
  businessHours!: GeminiBusinessHours | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
