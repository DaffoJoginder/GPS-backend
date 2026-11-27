import { ConfigService } from '@nestjs/config';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { InitialSchema1700000000001 } from '../database/migrations/1700000000001-InitialSchema.js';
import { Phase3GenericModel1700000000002 } from '../database/migrations/1700000000002-Phase3GenericModel.js';
import { ApproximatePositions1700000000003 } from '../database/migrations/1700000000003-ApproximatePositions.js';

export const buildTypeOrmOptions = (config: ConfigService): TypeOrmModuleOptions => ({
  type: 'postgres',
  host: config.get<string>('database.host'),
  port: config.get<number>('database.port'),
  username: config.get<string>('database.username'),
  password: config.get<string>('database.password'),
  database: config.get<string>('database.name'),
  ssl: config.get<boolean>('database.ssl') ? { rejectUnauthorized: false } : false,
  logging: config.get<boolean>('database.logging'),
  autoLoadEntities: true,
  // Numbered SQL migrations only — RLS policies and PostGIS types stay in those files.
  synchronize: false,
  migrationsRun: true,
  migrationsTransactionMode: 'each',
  migrations: [InitialSchema1700000000001, Phase3GenericModel1700000000002, ApproximatePositions1700000000003],
});
