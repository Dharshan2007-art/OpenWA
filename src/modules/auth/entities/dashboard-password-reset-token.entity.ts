import { randomUUID } from 'node:crypto';
import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';
import { DateTransformer } from '../../../common/transformers/date.transformer';
import { dateColumnType } from '../../../common/utils/column-types';

/**
 * Single-use dashboard password-reset tokens. Only the hash is stored.
 * Associated email must match the configured DASHBOARD_LOGIN_EMAIL (normalized).
 */
@Entity('dashboard_password_reset_tokens')
@Index('UQ_dashboard_password_reset_tokens_tokenHash', ['tokenHash'], { unique: true })
@Index('IDX_dashboard_password_reset_tokens_email', ['emailNormalized'])
@Index('IDX_dashboard_password_reset_tokens_expiresAt', ['expiresAt'])
export class DashboardPasswordResetToken {
  /** App-generated: PG migrations use varchar PK without DB uuid default (TypeORM 1.x). */
  @PrimaryColumn('varchar', { length: 36 })
  id!: string;

  @BeforeInsert()
  assignId(): void {
    if (!this.id) this.id = randomUUID();
  }

  @Column({ type: 'varchar', length: 64 })
  tokenHash!: string;

  @Column({ type: 'varchar', length: 320 })
  emailNormalized!: string;

  @CreateDateColumn()
  createdAt!: Date;

  @Column({ type: dateColumnType(), transformer: DateTransformer })
  expiresAt!: Date;

  @Column({ type: dateColumnType(), nullable: true, transformer: DateTransformer })
  usedAt!: Date | null;
}
