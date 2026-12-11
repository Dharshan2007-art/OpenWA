import { Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

/**
 * Durable dashboard operator password override (scrypt salt:hash).
 * Lives on the data DB so Free-tier ephemeral main.sqlite redeploys do not wipe resets.
 * Authorized email remains DASHBOARD_LOGIN_EMAIL from env.
 */
@Entity('dashboard_login_credentials')
@Index('UQ_dashboard_login_credentials_email', ['emailNormalized'], { unique: true })
export class DashboardLoginCredential {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 320 })
  emailNormalized!: string;

  /** Format: `<16-byte-salt-hex>:<64-byte-scrypt-digest-hex>` */
  @Column({ type: 'varchar', length: 200 })
  passwordHash!: string;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
