import { MigrationInterface, QueryRunner } from 'typeorm';
import { applyPhase3Schema } from '../apply-sql.js';

export class Phase3GenericModel1700000000002 implements MigrationInterface {
  name = 'Phase3GenericModel1700000000002';

  async up(queryRunner: QueryRunner): Promise<void> {
    await applyPhase3Schema(queryRunner);
    await queryRunner.query(`
      UPDATE subscriptions
      SET status = 'TRIAL'
      WHERE kind = 'TRIAL' AND status = 'ACTIVE'
    `);
  }

  async down(): Promise<void> {}
}
