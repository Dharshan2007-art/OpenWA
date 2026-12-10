import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Dedup oracle for Meta Cloud API webhook deliveries.
 * UNIQUE(eventKey) — eventKey is derived from message id / status id+status+timestamp.
 * Payload content is NOT stored (privacy); only a hash and event type metadata.
 *
 * createdAt uses bare @CreateDateColumn() (same as ingress_events) so the SQLite dialect
 * matches the migration's datetime column and does not invent a text/datetime rebuild cycle.
 */
@Entity('whatsapp_cloud_webhook_events')
@Index('UQ_whatsapp_cloud_webhook_events_eventKey', ['eventKey'], { unique: true })
@Index('IDX_whatsapp_cloud_webhook_events_createdAt', ['createdAt'])
export class WhatsAppCloudWebhookEvent {
  @PrimaryColumn()
  id!: string;

  /** Stable dedup key (e.g. `msg:wamid.xxx` or `status:wamid.xxx:delivered:123`). */
  @Column({ type: 'varchar', length: 512 })
  eventKey!: string;

  @Column({ type: 'varchar', length: 64 })
  eventType!: string;

  /** sha256 hex of the raw body — correlation without storing content. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  payloadHash!: string | null;

  @CreateDateColumn()
  createdAt!: Date;
}
