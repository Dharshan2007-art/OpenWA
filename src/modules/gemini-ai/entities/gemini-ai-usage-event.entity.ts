import { randomUUID } from 'node:crypto';
import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';

export type GeminiUsageKind =
  | 'success'
  | 'error'
  | 'timeout'
  | 'rate_limited'
  | 'quota'
  | 'disabled'
  | 'handover_skip'
  | 'rules_skip'
  | 'fallback'
  | 'welcome';

@Entity('gemini_ai_usage_events')
@Index('IDX_gemini_ai_usage_connection_created', ['connectionKey', 'createdAt'])
@Index('IDX_gemini_ai_usage_kind', ['kind', 'createdAt'])
export class GeminiAiUsageEvent {
  @PrimaryColumn('varchar', { length: 36 })
  id!: string;

  @BeforeInsert()
  assignId(): void {
    if (!this.id) this.id = randomUUID();
  }

  @Column({ type: 'varchar', length: 200 })
  connectionKey!: string;

  @Column({ type: 'varchar', length: 320, nullable: true })
  customerKey!: string | null;

  @Column({ type: 'varchar', length: 32 })
  kind!: GeminiUsageKind;

  @Column({ type: 'varchar', length: 120, nullable: true })
  model!: string | null;

  @Column({ type: 'int', nullable: true })
  latencyMs!: number | null;

  @Column({ type: 'int', nullable: true })
  promptChars!: number | null;

  @Column({ type: 'int', nullable: true })
  outputChars!: number | null;

  /** Safe error code/message — never secrets or full prompts. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  detail!: string | null;

  @CreateDateColumn()
  createdAt!: Date;
}
