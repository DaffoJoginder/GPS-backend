import type { Knex } from "knex";

/**
 * Takes a transaction-scoped Postgres advisory lock for `key` without waiting.
 * Returns false when another session holds it. The lock is released when the
 * transaction ends, so callers run their single-instance work inside `trx`.
 * `namespace` keeps unrelated features' keys from colliding.
 */
export async function tryAdvisoryXactLock(
  trx: Knex.Transaction,
  key: string,
  namespace: number,
): Promise<boolean> {
  const { rows } = (await trx.raw(
    "SELECT pg_try_advisory_xact_lock(hashtextextended(?, ?)) AS locked",
    [key, namespace],
  )) as { rows: { locked: boolean }[] };
  return rows[0]?.locked === true;
}
