# Networking, Input, Widgets & Storage Reference

Import `tables`, `ui`, `input`, `screen`, `store`, `saved`, `show`, `database`, `fetch`, `onFetch`, and `cancelFetch` from `"scrim"`.

---

## Replicated SyncTables (`tables`)

SyncTables replicate structured JSON state from server scripts to clients' sandboxed Scrim Surface UIs (`window.ScrimUI.tables`), respecting strict interest filtering (**owner > team > public**).

> **Naming Rule**: Table names must match `^[A-Za-z0-9_.-]{1,48}$` (no colons `:` — use underscores like `"std_shop"` or `"my_hud"`).

| Method | Signature | Description |
| --- | --- | --- |
| `tables.set(table, key, value)` | `(table: string, key: string, value: Json) => void` | Sets a **public** key visible to every connected client. |
| `tables.setFor(who, table, key, value)` | `(who: Player, table: string, key: string, value: Json) => void` | Sets an **owner-private** key visible ONLY to `who`. |
| `tables.setTeam(team, table, key, value)` | `(team: number, table: string, key: string, value: Json) => void` | Sets a **team-scoped** key visible ONLY to players on `team`. |
| `tables.get` / `getFor` / `getTeam` | `(..., table, key) => Json \| undefined` | Reads a key from public, owner, or team scope. |
| `tables.delete` / `deleteFor` / `deleteTeam` | `(..., table, key) => void` | Deletes a single key from that scope. |
| `tables.keys(table)` | `(table: string) => string[]` | Lists all public keys currently set in `table`. |
| `tables.clear(table)` | `(table: string) => void` | Clears **all** keys (public, team, and owner) in `table`. |
| `tables.clearFor(who, table)` | `(who: Player, table: string) => void` | Clears all owner-private keys for `who` in `table`. |
| `tables.clearTeam(team, table)` | `(team: number, table: string) => void` | Clears all team-scoped keys for `team` in `table`. |

---

## Bidirectional UI Events (`ui`)

Typed JSON message channel between server scripts and sandboxed Surface UIs (`ScrimUI.send` / `ScrimUI.on`). Incoming client payloads are strictly validated (authenticated player, `<= 4 KB` JSON, rate-limited).

| Method | Signature | Description |
| --- | --- | --- |
| `ui.send(who, event, payload?)` | `(who: Player, event: string, payload?: Json) => void` | Sends a one-shot event to `who`'s Surface UI. |
| `ui.sendTeam(team, event, payload?)` | `(team: number, event: string, payload?: Json) => void` | Sends an event to every player on `team`. |
| `ui.broadcast(event, payload?)` | `(event: string, payload?: Json) => void` | Broadcasts an event to every connected client. |
| `ui.on(event, fn)` | `(event: string, fn: (who: Player, payload: Json) => void) => Off` | Listens for authenticated events sent by a client via `ScrimUI.send(event, payload)`. Always validate permissions/phase/money server-side! |

---

## Custom Keybound Actions (`input`)

```ts
input.registerAction(name: string, spec: ActionSpec, fn: (who: Player) => void): void;
```

| `ActionSpec` Field | Type | Default | Description |
| --- | --- | --- | --- |
| `label` | `string` | *Required* | Human-readable label shown in the Game Actions control panel. |
| `defaultKey` | `string?` | — | Suggested `KeyboardEvent.code` token (e.g. `"KeyB"`, `"KeyQ"`, `"KeyF"`). Existing user bindings always take priority. |
| `cooldown` | `number?` | `0.25` | Server-enforced cooldown in simulation seconds. |
| `claim` | `boolean?` | `false` | Claims `defaultKey` over default game controls (e.g. `KeyQ` for an ability when quick-swap is unused). |
| `listed` | `boolean?` | `true` | If `false`, hides from the Game Actions panel (when your Surface UI renders its own ability key bar). |

---

## Declarative Server Widgets (`screen`)

Quick zero-HTML server-driven panels, menus, dialogs, and structured survival HUDs (all button commands route through registered `!`/`/` chat commands):

| Method | Signature | Spec Shape |
| --- | --- | --- |
| `screen.panel(who, id, spec)` | `(who: Player, id: string, spec: PanelSpec \| null) => void` | `{ title, anchor?: "right" \| "top", text?: string[], bars?: { label, value, max }[], buttons?: { label, command, disabled? }[] }` |
| `screen.menu(who, id, spec)` | `(who: Player, id: string, spec: MenuSpec \| null) => void` | `{ title, text?: string[], options: { label, command, disabled? }[] }` |
| `screen.dialog(who, id, spec)` | `(who: Player, id: string, spec: DialogSpec \| null) => void` | `{ title, message, choices: { label, command, disabled? }[] }` |
| `screen.set(who, view)` | `(who: Player, view: GameScreen \| null) => void` | Structured survival/RPG dashboard (`title`, `phase`, `stage`, `balance`, `shop`, `tree`, `upgrades`, `bestiary`, `squad`, `markers`). Pass `null` to clear. |

---

## Match Store (`store`), Server Persistence (`saved`) & Visibility (`show`)

| Export | Scope & Lifetime | Methods |
| --- | --- | --- |
| `store` | Per-match deterministic JSON store (included in snapshots & replays; cleared on restart). | `get(key)`, `set(key, value)`, `has(key)`, `keys()` |
| `saved` | Cross-match persistent server JSON store. | `get(key)`, `set(key, value)`, `has(key)`, `keys()` |
| `show(key, who)` | Controls which clients receive `store` / `player.data` / `entity.data` key `key`: `"public"`, `"team"`, `"owner"`, `"presence"`, or `"server"` (hidden, default). | `show(key: string, who: Visibility): void` |

---

## Per-Package SQLite (`database`)

Each server package gets an isolated local SQLite database. Calls are synchronous; keep queries indexed and infrequent (e.g. player join, round end, match end). Parameters bind **values only** (never SQL identifiers). `PRAGMA`, file extensions, and explicit `BEGIN`/`COMMIT` SQL are forbidden — use `database.transaction()`.

| Method | Signature | Returns |
| --- | --- | --- |
| `database.query(sql, params?)` | `(sql: string, params?: SqlParams) => Readonly<Record<string, SqlValue>>[]` | Array of result row objects (`SqlValue = string \| number \| null`). |
| `database.execute(sql, params?)` | `(sql: string, params?: SqlParams) => SqlResult` | `{ rows, changes, lastInsertRowid }`. |
| `database.transaction(statements)` | `(statements: readonly { sql: string; params?: SqlParams }[]) => SqlResult[]` | Executes all statements atomically; rolls back everything on any error. |

---

## Non-Blocking Server HTTP (`fetch`, `onFetch`, `cancelFetch`)

Allowlisted per-game outbound HTTP(S) from the server without blocking the 64 Hz loop. Uses a **named-callback** pattern (not Promises) so responses replay cleanly as recorded script actions.

| Function | Signature | Description |
| --- | --- | --- |
| `onFetch(name, fn)` | `(name: string, fn: (response: FetchResponse, data: Json) => void) => void` | Registers a named response handler at module top level. `FetchResponse` has `{ ok, status, statusText, url, headers, body, error, json<T>() }`. |
| `fetch(url, callback, options?, data?)` | `(url: string, callback: string, options?: FetchOptions, data?: Json) => number` | Dispatches an HTTP request (`options`: `{ method?, headers?, body?, timeoutMs? }`). Returns request ID. |
| `cancelFetch(id)` | `(id: number) => boolean` | Aborts a pending request and cancels its callback. |
