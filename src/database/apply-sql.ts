import type { DataSource, QueryRunner } from 'typeorm';
import { PHASE3_SCHEMA_STATEMENTS } from './phase3-schema.sql.js';
import { INITIAL_SCHEMA_SQLS } from './schema-bundle.js';

type SqlClient = Pick<DataSource, 'query'> | Pick<QueryRunner, 'query'>;

export async function applySql(client: SqlClient, sql: string) {
  for (const statement of sql.split(';').map((part) => part.trim()).filter(Boolean)) {
    await client.query(statement);
  }
}

export async function applyInitialSchema(client: SqlClient) {
  for (const sql of INITIAL_SCHEMA_SQLS) {
    await applySql(client, sql);
  }
}

export async function applyPhase3Schema(client: SqlClient) {
  for (const statement of PHASE3_SCHEMA_STATEMENTS) {
    await client.query(statement);
  }
}
