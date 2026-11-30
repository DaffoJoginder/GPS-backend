import type { Knex } from "knex";

/**
 * Runs `work` in one database transaction, handing it repositories bound to
 * that transaction. A service gets one of these from its route wiring, so it
 * can make several writes atomically without ever touching Knex itself.
 */
export type TransactionRunner<R> = <T>(
  work: (repos: R) => Promise<T>,
) => Promise<T>;

export function createTransactionRunner<R>(
  db: Knex,
  makeRepos: (trx: Knex) => R,
): TransactionRunner<R> {
  return (work) => db.transaction((trx) => work(makeRepos(trx)));
}
