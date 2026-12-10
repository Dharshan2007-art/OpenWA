import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWhatsAppCloudWebhookEvents1794000000000 implements MigrationInterface {
  name = 'AddWhatsAppCloudWebhookEvents1794000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const isPostgres = queryRunner.dataSource.options.type === 'postgres';
    const ts = isPostgres ? 'timestamp' : 'datetime';
    const now = isPostgres ? 'NOW()' : "(datetime('now'))";

    if (!(await queryRunner.hasTable('whatsapp_cloud_webhook_events'))) {
      await queryRunner.query(
        `CREATE TABLE "whatsapp_cloud_webhook_events" (` +
          `"id" varchar PRIMARY KEY NOT NULL, ` +
          `"eventKey" varchar(512) NOT NULL, ` +
          `"eventType" varchar(64) NOT NULL, ` +
          `"payloadHash" varchar(64), ` +
          `"createdAt" ${ts} NOT NULL DEFAULT ${now})`,
      );
      await queryRunner.query(
        `CREATE UNIQUE INDEX "UQ_whatsapp_cloud_webhook_events_eventKey" ON "whatsapp_cloud_webhook_events" ("eventKey")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_whatsapp_cloud_webhook_events_createdAt" ON "whatsapp_cloud_webhook_events" ("createdAt")`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_whatsapp_cloud_webhook_events_createdAt"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_whatsapp_cloud_webhook_events_eventKey"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "whatsapp_cloud_webhook_events"`);
  }
}
