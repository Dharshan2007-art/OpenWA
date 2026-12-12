import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddGeminiAiAutomation1796000000000 implements MigrationInterface {
  name = 'AddGeminiAiAutomation1796000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const isPostgres = queryRunner.dataSource.options.type === 'postgres';
    const ts = isPostgres ? 'timestamptz' : 'datetime';
    const now = isPostgres ? 'NOW()' : "(datetime('now'))";
    const boolTrue = isPostgres ? 'true' : '1';
    const boolFalse = isPostgres ? 'false' : '0';

    if (!(await queryRunner.hasTable('gemini_ai_connection_configs'))) {
      await queryRunner.query(
        `CREATE TABLE "gemini_ai_connection_configs" (` +
          `"id" varchar PRIMARY KEY NOT NULL, ` +
          `"connectionKey" varchar(200) NOT NULL, ` +
          `"enabled" boolean NOT NULL DEFAULT ${boolFalse}, ` +
          `"model" varchar(120), ` +
          `"systemInstructions" text, ` +
          `"welcomeMessage" text, ` +
          `"fallbackMessage" text, ` +
          `"responseLanguage" varchar(32) NOT NULL DEFAULT 'auto', ` +
          `"maxResponseLength" integer NOT NULL DEFAULT 800, ` +
          `"responseDelayMs" integer NOT NULL DEFAULT 0, ` +
          `"temperature" float, ` +
          `"replyPriority" varchar(32) NOT NULL DEFAULT 'rules_then_ai', ` +
          `"maxRepliesPerConversation" integer NOT NULL DEFAULT 20, ` +
          `"memoryMessageLimit" integer NOT NULL DEFAULT 12, ` +
          `"businessHours" text, ` +
          `"createdAt" ${ts} NOT NULL DEFAULT ${now}, ` +
          `"updatedAt" ${ts} NOT NULL DEFAULT ${now})`,
      );
      await queryRunner.query(
        `CREATE UNIQUE INDEX "UQ_gemini_ai_connection_configs_key" ON "gemini_ai_connection_configs" ("connectionKey")`,
      );
    }

    if (!(await queryRunner.hasTable('gemini_ai_knowledge'))) {
      await queryRunner.query(
        `CREATE TABLE "gemini_ai_knowledge" (` +
          `"id" varchar PRIMARY KEY NOT NULL, ` +
          `"connectionKey" varchar(200) NOT NULL, ` +
          `"kind" varchar(32) NOT NULL, ` +
          `"title" varchar(200) NOT NULL, ` +
          `"content" text NOT NULL, ` +
          `"enabled" boolean NOT NULL DEFAULT ${boolTrue}, ` +
          `"sortOrder" integer NOT NULL DEFAULT 0, ` +
          `"createdAt" ${ts} NOT NULL DEFAULT ${now}, ` +
          `"updatedAt" ${ts} NOT NULL DEFAULT ${now})`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_gemini_ai_knowledge_connection" ON "gemini_ai_knowledge" ("connectionKey")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_gemini_ai_knowledge_kind" ON "gemini_ai_knowledge" ("connectionKey", "kind")`,
      );
    }

    if (!(await queryRunner.hasTable('gemini_ai_conversation_messages'))) {
      await queryRunner.query(
        `CREATE TABLE "gemini_ai_conversation_messages" (` +
          `"id" varchar PRIMARY KEY NOT NULL, ` +
          `"connectionKey" varchar(200) NOT NULL, ` +
          `"customerKey" varchar(320) NOT NULL, ` +
          `"role" varchar(16) NOT NULL, ` +
          `"content" text NOT NULL, ` +
          `"waMessageId" varchar(256), ` +
          `"createdAt" ${ts} NOT NULL DEFAULT ${now})`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_gemini_ai_conv_lookup" ON "gemini_ai_conversation_messages" ("connectionKey", "customerKey", "createdAt")`,
      );
      await queryRunner.query(
        `CREATE UNIQUE INDEX "IDX_gemini_ai_conv_wa_message" ON "gemini_ai_conversation_messages" ("connectionKey", "waMessageId")`,
      );
    }

    if (!(await queryRunner.hasTable('gemini_ai_handovers'))) {
      await queryRunner.query(
        `CREATE TABLE "gemini_ai_handovers" (` +
          `"id" varchar PRIMARY KEY NOT NULL, ` +
          `"connectionKey" varchar(200) NOT NULL, ` +
          `"customerKey" varchar(320) NOT NULL, ` +
          `"state" varchar(16) NOT NULL DEFAULT 'bot', ` +
          `"reason" varchar(200), ` +
          `"changedAt" ${ts}, ` +
          `"createdAt" ${ts} NOT NULL DEFAULT ${now}, ` +
          `"updatedAt" ${ts} NOT NULL DEFAULT ${now})`,
      );
      await queryRunner.query(
        `CREATE UNIQUE INDEX "UQ_gemini_ai_handovers_conn_customer" ON "gemini_ai_handovers" ("connectionKey", "customerKey")`,
      );
    }

    if (!(await queryRunner.hasTable('gemini_ai_usage_events'))) {
      await queryRunner.query(
        `CREATE TABLE "gemini_ai_usage_events" (` +
          `"id" varchar PRIMARY KEY NOT NULL, ` +
          `"connectionKey" varchar(200) NOT NULL, ` +
          `"customerKey" varchar(320), ` +
          `"kind" varchar(32) NOT NULL, ` +
          `"model" varchar(120), ` +
          `"latencyMs" integer, ` +
          `"promptChars" integer, ` +
          `"outputChars" integer, ` +
          `"detail" varchar(500), ` +
          `"createdAt" ${ts} NOT NULL DEFAULT ${now})`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_gemini_ai_usage_connection_created" ON "gemini_ai_usage_events" ("connectionKey", "createdAt")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_gemini_ai_usage_kind" ON "gemini_ai_usage_events" ("kind", "createdAt")`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_gemini_ai_usage_kind"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_gemini_ai_usage_connection_created"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "gemini_ai_usage_events"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_gemini_ai_handovers_conn_customer"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "gemini_ai_handovers"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_gemini_ai_conv_wa_message"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_gemini_ai_conv_lookup"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "gemini_ai_conversation_messages"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_gemini_ai_knowledge_kind"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_gemini_ai_knowledge_connection"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "gemini_ai_knowledge"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_gemini_ai_connection_configs_key"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "gemini_ai_connection_configs"`);
  }
}
