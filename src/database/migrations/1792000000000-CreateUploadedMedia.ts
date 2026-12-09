
import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUploadedMedia1792000000000 implements MigrationInterface {
  name = 'CreateUploadedMedia1792000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const isPostgres = queryRunner.dataSource.options.type === 'postgres';

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "uploaded_media" (
        "id" ${isPostgres ? 'uuid' : 'varchar(36)'} PRIMARY KEY,
        "apiKeyId" varchar(36) NOT NULL,
        "sessionId" varchar(100) NOT NULL,
        "storageKey" varchar(512) NOT NULL,
        "filename" varchar(255) NOT NULL,
        "mimetype" varchar(127) NOT NULL,
        "sizeBytes" integer NOT NULL,
        "expiresAt" ${isPostgres ? 'timestamp' : 'text'} NOT NULL,
        "created_at" ${isPostgres ? 'timestamp' : 'text'} NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_uploaded_media_storage_key"
      ON "uploaded_media" ("storageKey")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_uploaded_media_owner_session"
      ON "uploaded_media" ("apiKeyId", "sessionId")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_uploaded_media_expires_at"
      ON "uploaded_media" ("expiresAt")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "UQ_uploaded_media_storage_key"');
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_uploaded_media_owner_session"');
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_uploaded_media_expires_at"');
    await queryRunner.query('DROP TABLE IF EXISTS "uploaded_media"');
  }
}
