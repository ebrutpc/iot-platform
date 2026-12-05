const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Ids arrive from clients as free text. Postgres rejects a malformed UUID with
 * an error; repositories check first and treat it as "not found" instead.
 */
export function isUuid(value: string): boolean {
  return UUID.test(value);
}
