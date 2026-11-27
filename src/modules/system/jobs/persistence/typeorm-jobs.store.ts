import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { JobsStore } from './jobs.store.js';

@Injectable()
export class TypeOrmJobsStore implements JobsStore {
  constructor(private readonly dataSource: DataSource) {}

  async createPositionsPartition(name: string, from: string, to: string): Promise<void> {
    await this.dataSource.query(
      `CREATE TABLE IF NOT EXISTS ${name} PARTITION OF positions FOR VALUES FROM ('${from}') TO ('${to}')`,
    );
  }

  async dropPositionsPartition(name: string): Promise<void> {
    await this.dataSource.query(`DROP TABLE IF EXISTS ${name}`);
  }
}
