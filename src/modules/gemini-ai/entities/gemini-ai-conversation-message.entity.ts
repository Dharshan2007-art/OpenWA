import { randomUUID } from 'node:crypto';
import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';

export type GeminiConversationRole = 'user' | 'model' | 'system';

@Entity('gemini_ai_conversation_messages')
@Index('IDX_gemini_ai_conv_lookup', ['connectionKey', 'customerKey', 'createdAt'])
@Index('IDX_gemini_ai_conv_wa_message', ['connectionKey', 'waMessageId'], { unique: true })
export class GeminiAiConversationMessage {
  @PrimaryColumn('varchar', { length: 36 })
  id!: string;

  @BeforeInsert()
  assignId(): void {
    if (!this.id) this.id = randomUUID();
  }

  @Column({ type: 'varchar', length: 200 })
  connectionKey!: string;

  /** Stable customer id (Baileys chatId or Cloud wa_id). */
  @Column({ type: 'varchar', length: 320 })
  customerKey!: string;

  @Column({ type: 'varchar', length: 16 })
  role!: GeminiConversationRole;

  @Column({ type: 'text' })
  content!: string;

  /** Inbound WhatsApp message id when role=user — dedup oracle. */
  @Column({ type: 'varchar', length: 256, nullable: true })
  waMessageId!: string | null;

  @CreateDateColumn()
  createdAt!: Date;
}
