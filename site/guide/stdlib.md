# Standard Library (`scrim/std`)

The `"scrim/std"` module ships inside the QuickJS-NG sandbox alongside `"scrim"`. It is written **100% on top of the public `"scrim"` SDK** — zero hidden engine hooks or native shortcuts — so you can use its helpers out of the box or replace any piece with your own logic.

## Available Helpers

| Export | Purpose |
| --- | --- |
| `kitLoadout(primary?, base?)` | Builds a tactical loadout honoring a player's chosen `player.spawnPrimary` |
| `useSandboxLoadout(extra?)` | Hooks `spawn` so every player spawns with their chosen loadout + optional extra items |
| `useDmSpawns()` | Hooks `spawn` so respawns pick a safe random walkable spot away from enemies |
| `scoreEnemyKill(e, opts?)` | Processes a `"death"` event: credits kills, assists, and optional team score while ignoring summons/team-switches/suicides |
| `teamLead()` | Returns `{ leader, score, tied }` across `match.teams()` |
| `soldierLead()` | Returns `{ leader, score, tied }` across living/dead non-summon players by kills |
| `runScoreMatch(config)` | Complete score + timer match loop (`play` → `over` → intermission → score clear + arena reset) |
| `runRoundMatch(config)` | Complete round-based elimination loop (`freeze` → `live` → `roundOver` → next round → match end) |

## Score-Based Matches (`runScoreMatch`)

`runScoreMatch` powers both **Team Deathmatch**, **Deathmatch (FFA)**, and objective modes like **Capture the Flag** (by setting `scoreKills: false` and driving `match.setScore(...)` from your objective logic):

```ts
import { match, rules } from "scrim";
import { runScoreMatch, useSandboxLoadout } from "scrim/std";

rules.set("infiniteAmmo", false);
match.setHud("default");
useSandboxLoadout();

runScoreMatch({
  title: "First to 20",
  scoreLimit: 20,      // Overridden automatically if user passes ?limit=N or --limit=N
  timeLimit: 600,      // Overridden automatically if user passes ?minutes=M or --minutes=M
  intermission: 10,
  ffa: false,          // true => evaluates individual kills via soldierLead()
  scoreKills: true,    // false => script manages team score manually (e.g. CTF)
  onStart: (matchNum) => {
    // Spawn objectives, reset custom tables, etc.
  },
  onEnd: (winner, reason) => {
    // Award XP, log stats, trigger fireworks VFX
  },
});
```

::: tip Respecting Server & URL Limits
`runScoreMatch` and `runRoundMatch` automatically read `match.option("scoreLimit")`, `match.option("timeLimit")`, `match.option("rounds")`, and `match.option("intermission")`. When an operator passes `--limit=50` or a player launches with `?limit=50`, your game honors it with zero extra code.
:::

## Round-Based Matches (`runRoundMatch`)

`runRoundMatch` handles freeze standby, zero mid-round respawns (`respawnDelay` returning `-1`), wipeout detection, round timer expiry, round-over celebrations, and full arena resets between rounds:

```ts
import { announce, match, rules } from "scrim";
import { runRoundMatch, useSandboxLoadout } from "scrim/std";

rules.set("infiniteAmmo", false);
match.setHud("default");
match.setHurry(false);
useSandboxLoadout();

runRoundMatch({
  title: "Tactical Elimination",
  scoreLimit: 8,       // First team to 8 round wins
  maxRounds: 15,       // Best-of-15
  freezeTime: 4,       // Standby before live play
  roundTime: 90,
  endDelay: 4,
  intermission: 10,
  onRoundStart: (round) => announce(`Round ${round} — Eliminate the enemy squad!`),
  onRoundEnd: (round, winner, reason) => {
    // Custom round-end bonuses or announcements
  },
});
```

## Custom Loadouts & Deathmatch Spawns

```ts
import { match } from "scrim";
import { useDmSpawns, useSandboxLoadout } from "scrim/std";

// Everyone gets their chosen primary + standard sidearm/knife + an extra frag & smoke:
useSandboxLoadout(["he", "smoke"]);

// Random safe spawns far from enemy sightlines:
useDmSpawns();

// Make every team hostile to itself for true Free-For-All:
for (const a of match.teams()) {
  for (const b of match.teams()) {
    match.setRelation(a.index, b.index, "enemy");
  }
}
```
