import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';
import { DateTransformer } from '../../../common/transformers/date.transformer';
import { dateColumnType } from '../../../common/utils/column-types';

@Entity('uploaded_media')
@Index('IDX_uploaded_media_owner_session', ['apiKeyId', 'sessionId'])
@Index('IDX_uploaded_media_expires_at', ['expiresAt'])
@Index('UQ_uploaded_media_storage_key', ['storageKey'], { unique: true })
export class UploadedMedia {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  // API key belongs to the separate main database; intentionally no cross-database FK.
  @Column({ type: 'varchar', length: 36 })
  apiKeyId!: string;

  @Column({ type: 'varchar', length: 100 })
  sessionId!: string;

  // Private storage key, never a public URL.
  @Column({ type: 'varchar', length: 512 })
  storageKey!: string;

  @Column({ type: 'varchar', length: 255 })
  filename!: string;

  @Column({ type: 'varchar', length: 127 })
  mimetype!: string;

  @Column({ type: 'int' })
  sizeBytes!: number;

  @Column({
    type: dateColumnType(),
    transformer: DateTransformer,
  })
  expiresAt!: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
