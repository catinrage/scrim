/** SQL capability policy. Tokenize comments, literals and quoted identifiers before applying the policy.
 * No extensions are loaded, and temp files are disabled. Reject indirect PRAGMA table functions as well.
 */
import type { SqlStatement, SqlValue } from "../src/script/guest/database";
const FORBIDDEN = /^(attach|detach|vacuum|pragma.*|load_extension|readfile|writefile|edit|fts3_tokenizer|eval|zipfile|sqlar|virtual)$/i;
export function statementsOf(request: string): SqlStatement[] {
  if (request.length > 32_768) throw new Error("SQL request too large");
  const list: unknown = JSON.parse(request);
  if (!Array.isArray(list) || list.length < 1 || list.length > 32) throw new Error("SQL batch needs 1–32 statements");
  return list.map((entry) => {
    if (!entry || typeof entry.sql !== "string" || entry.sql.length > 16_384 || entry.sql.includes("\0")) throw new Error("invalid SQL");
    const sql = entry.sql as string;
    const tokens: string[] = [];
    let i = 0;
    while (i < sql.length) {
      const c = sql[i]!;
      if (/\s/.test(c)) { i++; continue; }
      if (sql.startsWith("--", i)) { const end = sql.indexOf("\n", i); i = end < 0 ? sql.length : end + 1; continue; }
      if (sql.startsWith("/*", i)) { const end = sql.indexOf("*/", i + 2); if (end < 0) throw new Error("unfinished SQL comment"); i = end + 2; continue; }
      if (c === "'" || c === '"' || c === "`" || c === "[") {
        const end = c === "[" ? "]" : c;
        let word = "", closed = false; i++;
        while (i < sql.length) {
          if (sql[i] === end) {
            i++;
            if (c !== "[" && sql[i] === end) { word += end; i++; continue; }
            closed = true; break;
          }
          word += sql[i++];
        }
        if (!closed) throw new Error("unfinished SQL quote");
        // SQLite accepts single-quoted function/table names in some contexts. Check all quoted words.
        if (FORBIDDEN.test(word)) throw new Error("SQL capability is forbidden");
        tokens.push(c === "'" ? "literal" : word); continue;
      }
      const word = /^[\w$]+/.exec(sql.slice(i));
      if (word) { tokens.push(word[0]); i += word[0].length; continue; }
      tokens.push(c); i++;
    }
    if (!/^(select|with|insert|update|delete|replace|create|alter|drop|explain)$/i.test(tokens[0] ?? "")) throw new Error("SQL operation is forbidden");
    if (tokens.some((t) => FORBIDDEN.test(t)) || tokens.slice(0, -1).includes(";")) throw new Error("SQL capability or multiple statements are forbidden");
    const params: unknown = entry.params ?? [];
    if (!params || typeof params !== "object") throw new Error("invalid SQL parameters");
    const values = Object.values(params);
    if (values.length > 256 || !values.every((v): v is SqlValue => v === null || typeof v === "string" || (typeof v === "number" && Number.isFinite(v) && (!Number.isInteger(v) || Number.isSafeInteger(v))))) throw new Error("SQL parameters must be finite numbers, strings or null");
    return { sql, params: params as SqlStatement["params"] };
  });
}
