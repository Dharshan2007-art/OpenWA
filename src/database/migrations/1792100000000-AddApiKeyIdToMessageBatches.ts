import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class AddApiKeyIdToMessageBatches1792100000000 implements MigrationInterface {
  name = 'AddApiKeyIdToMessageBatches1792100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const exists = await queryRunner.hasColumn('message_batches', 'api_key_id');

    if (!exists) {
      await queryRunner.addColumn(
        'message_batches',
        new TableColumn({
          name: 'api_key_id',
          type: 'varchar',
          length: '36',
          isNullable: true,
        }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const exists = await queryRunner.hasColumn('message_batches', 'api_key_id');

    if (exists) {
      await queryRunner.dropColumn('message_batches', 'api_key_id');
    }
  }
}
