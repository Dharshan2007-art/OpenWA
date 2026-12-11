import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDashboardPasswordReset1795000000000 implements MigrationInterface {
  name = 'AddDashboardPasswordReset1795000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const isPostgres = queryRunner.dataSource.options.type === 'postgres';
    const ts = isPostgres ? 'timestamptz' : 'datetime';
    const now = isPostgres ? 'NOW()' : "(datetime('now'))";

    if (!(await queryRunner.hasTable('dashboard_login_credentials'))) {
      await queryRunner.query(
        `CREATE TABLE "dashboard_login_credentials" (` +
          `"id" varchar PRIMARY KEY NOT NULL, ` +
          `"emailNormalized" varchar(320) NOT NULL, ` +
          `"passwordHash" varchar(200) NOT NULL, ` +
          `"createdAt" ${ts} NOT NULL DEFAULT ${now}, ` +
          `"updatedAt" ${ts} NOT NULL DEFAULT ${now})`,
      );
      await queryRunner.query(
        `CREATE UNIQUE INDEX "UQ_dashboard_login_credentials_email" ON "dashboard_login_credentials" ("emailNormalized")`,
      );
    }

    if (!(await queryRunner.hasTable('dashboard_password_reset_tokens'))) {
      await queryRunner.query(
        `CREATE TABLE "dashboard_password_reset_tokens" (` +
          `"id" varchar PRIMARY KEY NOT NULL, ` +
          `"tokenHash" varchar(64) NOT NULL, ` +
          `"emailNormalized" varchar(320) NOT NULL, ` +
          `"createdAt" ${ts} NOT NULL DEFAULT ${now}, ` +
          `"expiresAt" ${ts} NOT NULL, ` +
          `"usedAt" ${ts})`,
      );
      await queryRunner.query(
        `CREATE UNIQUE INDEX "UQ_dashboard_password_reset_tokens_tokenHash" ON "dashboard_password_reset_tokens" ("tokenHash")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_dashboard_password_reset_tokens_email" ON "dashboard_password_reset_tokens" ("emailNormalized")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_dashboard_password_reset_tokens_expiresAt" ON "dashboard_password_reset_tokens" ("expiresAt")`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_dashboard_password_reset_tokens_expiresAt"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_dashboard_password_reset_tokens_email"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_dashboard_password_reset_tokens_tokenHash"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "dashboard_password_reset_tokens"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_dashboard_login_credentials_email"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "dashboard_login_credentials"`);
  }
}
