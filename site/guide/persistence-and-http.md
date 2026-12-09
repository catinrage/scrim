# Persistence, SQLite & Server HTTP

Scrim provides three progressively richer storage layers plus non-blocking server-side HTTP for leaderboards, Discord webhooks, or external match APIs.

## 1. Match Store (`store`) — Single Match

`store` holds deterministic JSON state for the current match (included in snapshots & replays, cleared on full restart):

```ts
import { store } from "scrim";

store.set("ctf:captures", { red: 2, blue: 1 });
const caps = store.get("ctf:captures");
store.has("ctf:captures"); // true
store.keys();              // ["ctf:captures"]
```

## 2. Saved Store (`saved`) — Across Matches

`saved` persists JSON automatically to disk (under `script-data/` on dedicated servers or local storage in solo play) across match restarts:

```ts
import { on, player, saved } from "scrim";

on("death", (e) => {
  const killer = player(e.killerId);
  if (!killer || killer.isBot) return;
  const key = `kills:${killer.name.toLowerCase()}`;
  saved.set(key, ((saved.get(key) as number) || 0) + 1);
});
```

## 3. Isolated SQLite Database (`database`)

Every script gets its own isolated SQLite database with strict parameterization (zero SQL injection, no filesystem escape or `PRAGMA` abuse):

```ts
import { command, database } from "scrim";

database.execute(`
  CREATE TABLE IF NOT EXISTS leaderboard (
    name TEXT PRIMARY KEY,
    wins INTEGER NOT NULL DEFAULT 0,
    kills INTEGER NOT NULL DEFAULT 0
  )
`);

function recordWin(name: string, kills: number): void {
  database.transaction([
    {
      sql: `INSERT INTO leaderboard (name, wins, kills) VALUES (?, 1, ?)
            ON CONFLICT(name) DO UPDATE SET wins = wins + 1, kills = kills + excluded.kills`,
      params: [name, kills],
    },
  ]);
}

command("!top", () => {
  const rows = database.query("SELECT name, wins, kills FROM leaderboard ORDER BY wins DESC LIMIT 5");
  if (rows.length === 0) return "No leaderboard entries yet.";
  return rows.map((r, i) => `${i + 1}. ${r.name} — ${r.wins}W / ${r.kills}K`).join(" | ");
});
```

## 4. Non-Blocking Server HTTP (`fetch` + `onFetch`)

Dedicated servers can opt in allowed origins per game. Responses arrive inside a recorded script action via a named callback registered at module top level so replays remain deterministic:

```ts
import { fetch, log, onFetch } from "scrim";

// Register callback at top level (just like timer()):
onFetch("post-match-result", (res, data) => {
  if (!res.ok) {
    log("Webhook failed:", res.status, res.error);
    return;
  }
  log("Posted match result:", data, res.body.slice(0, 120));
});

export function reportMatch(winnerName: string): void {
  fetch(
    "https://api.example.com/scrim/matches",
    "post-match-result",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ winner: winnerName }),
      timeoutMs: 5000,
    },
    { winner: winnerName },
  );
}
```
