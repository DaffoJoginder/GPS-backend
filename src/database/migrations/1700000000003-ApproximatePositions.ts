import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Positions located from cell towers / Wi-Fi (no GPS fix) are approximate:
 * record where each position came from and how accurate it is.
 * - source: 'GPS' (default, all existing rows) or 'LBS'
 * - accuracy_m: radius in metres for LBS positions, null for GPS
 */
export class ApproximatePositions1700000000003 implements MigrationInterface {
  name = 'ApproximatePositions1700000000003';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE positions ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'GPS'`);
    await queryRunner.query(`ALTER TABLE positions ADD COLUMN IF NOT EXISTS accuracy_m double precision`);
    await queryRunner.query(`ALTER TABLE vehicle_live_status ADD COLUMN IF NOT EXISTS location_source text`);
    await queryRunner.query(`ALTER TABLE vehicle_live_status ADD COLUMN IF NOT EXISTS accuracy_m double precision`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE vehicle_live_status DROP COLUMN IF EXISTS accuracy_m`);
    await queryRunner.query(`ALTER TABLE vehicle_live_status DROP COLUMN IF EXISTS location_source`);
    await queryRunner.query(`ALTER TABLE positions DROP COLUMN IF EXISTS accuracy_m`);
    await queryRunner.query(`ALTER TABLE positions DROP COLUMN IF EXISTS source`);
  }
}
