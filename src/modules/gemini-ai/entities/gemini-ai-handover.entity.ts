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
import { DateTransformer } from '../../../common/transformers/date.transformer';
import { dateColumnType } from '../../../common/utils/column-types';

export type GeminiHandoverState = 'bot' | 'human' | 'paused';

@Entity('gemini_ai_handovers')
@Index('UQ_gemini_ai_handovers_conn_customer', ['connectionKey', 'customerKey'], { unique: true })
export class GeminiAiHandover {
  @PrimaryColumn('varchar', { length: 36 })
  id!: string;

  @BeforeInsert()
  assignId(): void {
    if (!this.id) this.id = randomUUID();
  }

  @Column({ type: 'varchar', length: 200 })
  connectionKey!: string;

  @Column({ type: 'varchar', length: 320 })
  customerKey!: string;

  @Column({ type: 'varchar', length: 16, default: 'bot' })
  state!: GeminiHandoverState;

  @Column({ type: 'varchar', length: 200, nullable: true })
  reason!: string | null;

  @Column({ type: dateColumnType(), nullable: true, transformer: DateTransformer })
  changedAt!: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
