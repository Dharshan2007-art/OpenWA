import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class AddRetryOfBatchIdToMessageBatches1793000000000 implements MigrationInterface {
  name = 'AddRetryOfBatchIdToMessageBatches1793000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const exists = await queryRunner.hasColumn('message_batches', 'retry_of_batch_id');
    if (!exists) {
      await queryRunner.addColumn(
        'message_batches',
        new TableColumn({ name: 'retry_of_batch_id', type: 'varchar', length: '100', isNullable: true }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const exists = await queryRunner.hasColumn('message_batches', 'retry_of_batch_id');
    if (exists) {
      await queryRunner.dropColumn('message_batches', 'retry_of_batch_id');
    }
  }
}