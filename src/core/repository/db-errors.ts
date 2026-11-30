/**
 * Whether `error` is Postgres's unique_violation (23505), optionally on one
 * named constraint or index. Services use it to turn a lost race against a
 * unique index into the same 409 a pre-check would have given.
 */
export function isUniqueViolation(
  error: unknown,
  constraint?: string,
): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, constraint: name } = error as {
    code?: unknown;
    constraint?: unknown;
  };
  return code === "23505" && (constraint === undefined || name === constraint);
}
