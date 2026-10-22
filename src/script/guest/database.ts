/** Persistent SQL for this custom game on a Bun server. Browser single-player has no database.
 * Each call is atomic; a later script throw does not undo a completed call. See docs/scripting-sqlite.md.
 */
import { N } from "./_natives";
export type SqlValue = string | number | null;
export type SqlParams = readonly SqlValue[] | Readonly<Record<string, SqlValue>>;
export interface SqlStatement { readonly sql: string; readonly params?: SqlParams; }
export interface SqlResult {
  readonly rows: Readonly<Record<string, SqlValue>>[];
  readonly changes: number;
  readonly lastInsertRowid: number;
}
function request(statements: readonly SqlStatement[]): SqlResult[] {
  const reply = JSON.parse(N.sql(JSON.stringify(statements))) as { results?: SqlResult[]; error?: string };
  if (reply.error !== undefined) throw new Error(reply.error);
  return reply.results!;
}
/** Parameters bind values, never identifiers. Integers must fit JS safe integers; blobs are unsupported.
 * transaction executes the whole list on one connection and rolls it all back on any SQL/result-limit error.
 * Queries, DML, ordinary schema changes, CTEs, joins and indexes are supported; file/extension/PRAGMA/virtual-table
 * operations and explicit transaction SQL are forbidden. Calls are synchronous and should be infrequent.
 */
export const database = Object.freeze({
  query(sql: string, params: SqlParams = []): SqlResult["rows"] { return request([{ sql, params }])[0]!.rows; },
  execute(sql: string, params: SqlParams = []): SqlResult { return request([{ sql, params }])[0]!; },
  transaction(statements: readonly SqlStatement[]): SqlResult[] { return request(statements); },
});
