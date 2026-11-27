import { MigrationInterface, QueryRunner } from 'typeorm';
import { applyInitialSchema } from '../apply-sql.js';

export class InitialSchema1700000000001 implements MigrationInterface {
  name = 'InitialSchema1700000000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await applyInitialSchema(queryRunner);
  }

  async down(): Promise<void> {}
}
