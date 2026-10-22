# SQLite for custom games (SDK 1.7.0)

```ts
import { database } from "scrim";
database.execute("CREATE TABLE IF NOT EXISTS profiles (name TEXT PRIMARY KEY, coins INTEGER)");
const results = database.transaction([
  { sql: "INSERT INTO profiles VALUES ($name, 10) ON CONFLICT(name) DO UPDATE SET coins=coins+10", params: { name: "Ada" } },
  { sql: "SELECT coins FROM profiles WHERE name=?", params: ["Ada"] },
]);
const coins = results[1].rows[0].coins;
const rows = database.query("SELECT name, coins FROM profiles ORDER BY coins DESC LIMIT ?", [10]);
```

No dependencies, database names, connections or file management are needed. The server owns one persistent file per
custom game's **script id**: `<server working directory>/script-data/sqlite/<id>.sqlite`. IDs are the existing loader's
normalized filename without its extension; rename a script and it gets a new database. A bundled custom game's id
(e.g. `deadwatch`) is its namespace. Two versions of the same id share data; duplicate active ids are refused. Multiple
modules of one script share its database. Separate independently loaded scripts have separate databases. Use versioned
schema migrations in your script. Back up the directory while the server is stopped; do not copy just a live database
without its journal. Existing JSON `saved` files remain independent and unchanged.

Dedicated servers and the Bun server spawned by desktop **Host a game** support this API, including compiled server
programs. Their working directory is the storage root (the desktop host chooses its profile directory). A remote
browser or desktop client can join normally: only the server executes SQL. **Browser single-player and desktop local
single-player running in the renderer do not provide SQLite**; calls throw an explicit unavailable error. Use Host a
game for persistent SQL. Replay playback works in every scripting runtime and needs no SQLite.

`query(sql, params?)` returns rows. `execute(sql, params?)` returns `{rows, changes, lastInsertRowid}` (rows includes
`RETURNING`). `transaction([{sql, params?}, ...])` returns one such result per statement. Positional arrays and named
objects (`{name: ...}` or `{$name: ...}` for `$name`, likewise `:`/`@`) bind values, never identifiers. Values/results are
strings, finite numbers (integers must be safe JS integers), or null; use `hex()` for BLOB results. SQLite's `changes()`
and `last_insert_rowid()` semantics apply, including their connection-local previous values on SELECT/DDL statements.

Each call is synchronous and atomic on a fresh Bun SQLite connection. Any SQL, parameter or result-size failure rolls
back the **whole batch**, including schema writes. No transaction spans guest callbacks or ticks; explicit BEGIN,
COMMIT, ROLLBACK and SAVEPOINT SQL are refused. A successful call commits before returning. **A later script throw,
interrupt, unload or failed script initialization does not undo completed calls**. Put related writes in one batch.
Catch SQL errors in the script where recovery is appropriate; uncaught errors use the normal script failure policy.
If a worker dies or its deadline expires, the caller gets an error; a kill before commit rolls back, but a failure
after commit and before delivery has an unknown outcome. Use application operation keys/unique constraints if retries
must be idempotent. No asynchronous jobs or open connections outlive a call, match change or host shutdown.

SQL supports ordinary schema operations, indexes, CTEs, joins, aggregates, window functions and DML. A SQL tokenizer
rejects file/extension capabilities, ATTACH/DETACH, VACUUM, PRAGMA (including pragma table functions), virtual tables,
multiple statements (including trigger bodies) and transaction control, including quoted/comment variants. Capability names are reserved even
when quoted as SQL literals; bind literal values instead. Extensions are never enabled, trusted schema is off, and
temporary storage stays in memory. Paths come only from the server; symlink/hardlink database files and sidecars are
refused. This protects the script boundary; the server operator controls its filesystem and must keep the data folder
private (concurrent malicious filesystem replacement by an OS user is outside this boundary).

Limits: 32,768 characters of request JSON, 16,384 characters of SQL per statement, 32 statements, 256 parameters per statement, 256 returned rows
per statement, 48,000 characters of rows per statement, 65,536 characters of batch response, four calls per script per tick (including
initialization), a 900,000-character replay journal budget with worst-case response space reserved before execution,
16 MiB SQLite heap, 64 MiB database at the default 4 KiB page size, 1 MiB page cache, 50 ms lock wait and a 1 s worker
deadline including startup (excluded from the guest CPU wall-clock backstop). The database cap is 16,384 pages if an operator changes the page size. Queries run in a
separate process so expensive SQL is killable. Calls can delay a tick; prefer infrequent profile/migration/round writes,
small indexed queries and pagination. Limits return errors; they do not silently truncate results.

Every accepted call's tick, exact request and success/error response is external input in `ScriptRef.input.database`, beside
the existing saved-store/rule inputs. It is bounded, carried through replay JSON/tapes and copied when a recording is
exported. A server-only script-data cursor (`$sqlCursor`, reserved for the host) is snapshotted and hashed; replay/seek
uses the recorded operation at that cursor and verifies the request matches. The replay resolver always discards live
SQL executors, even if one is supplied. Playback neither opens databases nor repeats writes; missing/mismatched inputs
fail the call and cause verification to detect divergence. Database results can contain private player data: treat
server replays containing these external inputs as private too, just like saved-store replay inputs.

Working example: `examples/scripts/sqlite-player-data.ts`. Start a server with
`bun run server --mode=dm --map=dust-yard --script=examples/scripts/sqlite-player-data.ts`, join, type `!profile`, restart
the server from the same directory, and type it again. Each visit credits ten coins atomically. Display names are demo
keys, not secure account identities. Existing versioned replay runtimes remain checked; SDK 1.7.0 replays require this
build's matching QuickJS/library runtime fingerprint.
