# `"scrim/std"` Module Reference

The `"scrim/std"` standard library provides battle-tested, reusable game building blocks written **100% on top of the public `"scrim"` SDK**.

```ts
import {
  kitLoadout,
  teamLead,
  soldierLead,
  scoreEnemyKill,
  useSandboxLoadout,
  useDmSpawns,
  runScoreMatch,
  runRoundMatch,
} from "scrim/std";
```

## `kitLoadout(primary?, base?)`

```ts
function kitLoadout(primary?: string, base?: readonly string[]): string[]
```

Builds a tactical loadout array starting from `base` (defaults to `match.defaultKit()`), replacing the primary weapon slot with `primary` when valid.

## `useSandboxLoadout(extra?)`

```ts
function useSandboxLoadout(extra?: readonly string[]): () => void
```

Registers a `spawn` hook that equips every spawning player with `kitLoadout(player.spawnPrimary)` plus any `extra` item ids (e.g. `["he", "smoke"]`). Returns an unsubscribe function.

## `useDmSpawns()`

```ts
function useDmSpawns(): () => void
```

Registers a `spawn` hook that places respawning soldiers using `world.findDmSpawn(soldierId)` (safe walkable spots maximally distant from hostile line of sight). Returns an unsubscribe function.

## `scoreEnemyKill(e, opts?)`

```ts
interface ScoreKillOptions {
  readonly teamScore?: boolean; // default true
  readonly points?: number;     // default 1
}

function scoreEnemyKill(e: ScrimEvents["death"], opts?: ScoreKillOptions): boolean
```

Credits a hostile kill from a `"death"` event:
- Ignores summons (`e.summon`), team switches (`e.switched`), non-soldier victims, self-kills, and friendly fire (`!match.enemies(...)`).
- Increments `killer.kills`, optional `assister.assists`, and (when `teamScore !== false`) `match.setScore(killer.team, ...)`.
- Returns `true` if a valid hostile kill was scored.

## `teamLead()` & `soldierLead()`

```ts
interface Standing {
  readonly leader: number; // Team index (teamLead) or soldier id (soldierLead); -1 if empty
  readonly score: number;
  readonly tied: boolean;
}

function teamLead(): Standing
function soldierLead(): Standing
```

## `runScoreMatch(config)`

```ts
interface ScoreMatchConfig {
  readonly title: string;
  readonly scoreLimit?: number;  // 0 = unlimited; overridden by match.option("scoreLimit")
  readonly timeLimit?: number;   // seconds, 0 = unlimited; overridden by match.option("timeLimit")
  readonly intermission?: number;
  readonly ffa?: boolean;        // default false
  readonly scoreKills?: boolean; // default true
  readonly lead?: () => Standing;
  readonly onStart?: (matchNumber: number) => void;
  readonly onEnd?: (winner: number, reason: string) => void;
}

function runScoreMatch(config: ScoreMatchConfig): () => void
```

Manages the full score/time match lifecycle:
1. Initializes `match.setState(...)` and calls `onStart(matchNumber)`.
2. Optionally scores hostile kills via `scoreEnemyKill`.
3. Monitors score limit and time limit every tick; when reached, freezes play (`match.setFrozen(true)`), sets `phase: "over"`, emits `match.emitMode("end", winner, matchNumber)`, and fires `onEnd`.
4. After `intermission` seconds, clears scores, resets the arena (`match.resetRound(true)`), unfreezes, and starts the next match.

## `runRoundMatch(config)`

```ts
interface RoundMatchConfig {
  readonly title: string;
  readonly scoreLimit?: number;   // default 8
  readonly maxRounds?: number;    // default 15
  readonly freezeTime?: number;   // default 4 s
  readonly roundTime?: number;    // default 90 s
  readonly endDelay?: number;     // default 4 s
  readonly intermission?: number; // default 10 s
  readonly onRoundStart?: (round: number) => void;
  readonly onRoundEnd?: (round: number, winner: number, reason: string) => void;
  readonly onMatchEnd?: (winner: number, reason: string) => void;
}

function runRoundMatch(config: RoundMatchConfig): () => void
```

Manages the complete round-based elimination lifecycle:
- **`freeze`**: Holds players in `standBy(true)` and pauses bots (`setBotsThink(false)`) for `freezeTime` seconds.
- **`live`**: Releases standby, disables mid-round respawns (`respawnDelay => -1`), detects single-team survivor wipeouts or round clock expiry.
- **`roundOver`**: Credits winning team +1, waits `endDelay` seconds, then advances to the next round or ends the match.
- **`over`**: Freezes match, waits `intermission` seconds, clears scores, and begins a fresh match.

## `runEconomy(config?)` & `defaultShopCatalog()` <span class="scrim-badge">SDK v1.18</span>

```ts
function defaultShopCatalog(): ShopOffer[]
function runEconomy(config?: EconomyConfig): EconomyHandle
```

Complete tactical economy and interactive **Scrim Surface Buy Menu** (`KeyB` by default, `tables: "std_shop"`, `ui: "std:buy"`):
- Tracks per-player money (`startMoney`, `maxMoney`), automatic hostile kill rewards (`killReward`), and escalating loss-streak round bonuses (`awardRound(winnerTeam)`).
- Automatically renders a live cash badge + categorized Armory Buy Menu modal inside Scrim's 100% Surface Standard HUD (`std/hud`).

## `runStormZone(config?)` <span class="scrim-badge">SDK v1.18</span>

```ts
function runStormZone(config?: StormZoneConfig): StormZoneHandle
```

Multi-phase deterministic shrinking safe zone (Battle Royale):
- Picks nested target safe zones via `dice`, smoothly shrinks across configurable `{ wait, shrink, radiusRatio, dps }` phases, deals continuous storm damage outside the circle, renders the map ring decal (`vfx.addDecal`), and replicates `tables: "std_storm"` so `std/hud` draws both the active storm ring and dashed next safe circle on the Surface Radar.

## `runWaveSurvival(config)` <span class="scrim-badge">SDK v1.18</span>

```ts
function runWaveSurvival(config: WaveSurvivalConfig): () => void
```

Complete PvE wave-survival loop (Nightfall / Horde modes):
- Prep phase (with survivor revives & healing) → spawns custom actor waves (`players.spawn`) → 1 Hz hunting AI (`bot.moveTo` + `bot.attack`) → per-archetype kill cash rewards → wave clear bonuses → victory or defeat.
