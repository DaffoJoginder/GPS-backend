import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { HealthStore } from './health.store.js';

@Injectable()
export class TypeOrmHealthStore implements HealthStore {
  constructor(private readonly dataSource: DataSource) {}

  async pingDatabase(): Promise<void> {
    await this.dataSource.query('SELECT 1');
  }
}
