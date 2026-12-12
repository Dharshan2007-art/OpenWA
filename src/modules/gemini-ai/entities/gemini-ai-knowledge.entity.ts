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

export type GeminiKnowledgeKind =
  | 'business'
  | 'faq'
  | 'product'
  | 'pricing'
  | 'course'
  | 'admission'
  | 'contact'
  | 'hours'
  | 'other';

@Entity('gemini_ai_knowledge')
@Index('IDX_gemini_ai_knowledge_connection', ['connectionKey'])
@Index('IDX_gemini_ai_knowledge_kind', ['connectionKey', 'kind'])
export class GeminiAiKnowledge {
  @PrimaryColumn('varchar', { length: 36 })
  id!: string;

  @BeforeInsert()
  assignId(): void {
    if (!this.id) this.id = randomUUID();
  }

  @Column({ type: 'varchar', length: 200 })
  connectionKey!: string;

  @Column({ type: 'varchar', length: 32 })
  kind!: GeminiKnowledgeKind;

  @Column({ type: 'varchar', length: 200 })
  title!: string;

  @Column({ type: 'text' })
  content!: string;

  @Column({ type: 'boolean', default: true })
  enabled!: boolean;

  @Column({ type: 'int', default: 0 })
  sortOrder!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
