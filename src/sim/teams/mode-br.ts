/**
 * Battle Royale game mode (`battle-royale`, M17 / D29):
 * - Solo FFA up to 64 players (everyone hostile to everyone), no respawn.
 * - Plane drop across Riverbend (Space/E to jump, auto-jump at map edge, steerable glide).
 * - Multi-phase nested shrinking safe zone dealing rising damage outside through `applyDamage`.
 * - Registry-driven seeded ground loot & periodic sky airdrops.
 * - Live alive counter & placements (#1 .. #N), last survivor wins!
 */
import type { SimContext } from "../context";
import type { LoadoutEntry } from "../items/inventory";
import { removeRacks } from "../drops";
import { spawnInTurn } from "../respawn";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import { clearScores } from "./match";
import { scoreEnemyKill } from "./mode-sandbox";
import type { GameModeDef, ModeOptions } from "./mode-registry";
import { REL } from "./teams";
import { players } from "../summons/bond";
import { BR_BRAIN_ID, BR_MODE, type BrState } from "../br/types";
import { boardSoldier, initPlane, stepPlane } from "../br/plane";
import { initZone, stepZone } from "../br/zone";
import { buildLootPools, spawnInitialLoot, stepAirdrops } from "../br/loot";

const DEFAULT_INTERMISSION = 10;

let cachedStarter: readonly LoadoutEntry[] | null = null;
function starterLoadout(): readonly LoadoutEntry[] {
  if (!cachedStarter) {
    const melee = buildLootPools().starterMelee;
    cachedStarter = melee ? [{ item: melee }] : [];
  }
  return cachedStarter;
}

function countAlive(ctx: SimContext): { alive: number; survivor: Soldier | null } {
  let alive = 0;
  let survivor: Soldier | null = null;
  for (const s of players(ctx.state)) {
    if (s.alive) {
      alive++;
      survivor = s;
    }
  }
  return { alive, survivor };
}

function finishMatch(ctx: SimContext, st: BrState, winner: number, reason: string): void {
  if (st.phase === "over") return;
  st.phase = "over";
  st.winner = winner;
  st.reason = reason;
  st.overTimer = st.intermission;
  if (winner >= 0) st.placements[String(winner)] = 1;
  ctx.emit("mode", { mode: BR_MODE, what: "end", winner, match: st.match });
}

function restartBrMatch(ctx: SimContext, st: BrState, pace: number): void {
  clearScores(ctx);
  st.match++;
  st.phase = "drop";
  st.winner = -1;
  st.reason = "";
  st.overTimer = 0;
  st.placements = {};
  st.drops = {};
  st.airdrops = [];
  st.nextAirdropAt = ctx.state.time + 70 / Math.max(0.25, pace);
  st.plane = initPlane(ctx);
  st.zone = initZone(ctx, pace);
  st.lootSpawned = false;
  spawnInitialLoot(ctx, st);
  const roster = players(ctx.state);
  st.total = roster.length;
  st.alive = roster.length;
  for (const s of roster) {
    s.alive = true;
    s.hp = 100;
    s.armour = 0;
    s.helmet = false;
    s.respawnTimer = -1;
    boardSoldier(ctx, s, st);
  }
  ctx.emit("mode", { mode: BR_MODE, what: "start", winner: -1, match: st.match });
}

export const BATTLE_ROYALE: GameModeDef<BrState> = {
  id: BR_MODE,
  name: "Battle Royale",
  teams: ["everyone"],
  bots: [23],
  map: "riverbend",
  relations: () => REL.Enemy,
  rules: {
    infiniteAmmo: false,
    respawnDelay: 0,
    botRespawnDelay: 0,
    spawnProtection: 0,
    friendlyFire: true,
  },
  options: {
    intermission: DEFAULT_INTERMISSION,
    /** Zone & airdrop speed multiplier (1 = standard match, higher for fast tests). */
    pace: 1,
  },
  link: true,
  away: "bot",
  gone: "bot",
  late: "watches",
  watchers: "all",
  hurry: false,

  setup(ctx: SimContext, options: ModeOptions): BrState {
    removeRacks(ctx);
    const pace = Math.max(0.25, options.pace ?? 1);
    const st: BrState = {
      phase: "drop",
      alive: 0,
      total: 0,
      winner: -1,
      reason: "",
      overTimer: 0,
      intermission: Math.max(1, options.intermission ?? DEFAULT_INTERMISSION),
      pace,
      match: 1,
      lootSpawned: false,
      plane: initPlane(ctx),
      zone: initZone(ctx, pace),
      drops: {},
      placements: {},
      airdrops: [],
      nextAirdropAt: 70 / pace,
      nextAirdropId: 1,
    };
    spawnInitialLoot(ctx, st);
    return st;
  },

  loadout: () => starterLoadout(),

  spawnAt: (ctx, s, _st, joining) => (joining ? spawnInTurn(ctx, s, true) : null),

  onJoin(ctx, s, st) {
    if (s.summon) return;
    s.armour = 0;
    s.helmet = false;
    st.total = players(ctx.state).length;
    st.alive = countAlive(ctx).alive;
    boardSoldier(ctx, s, st);
  },

  respawnDelay: () => null,

  brain: () => BR_BRAIN_ID,

  onKill(ctx, victim, info, st, assist) {
    if (st.phase === "over" || victim.summon) return;
    scoreEnemyKill(ctx, victim, info, assist, false);
    const { alive, survivor } = countAlive(ctx);
    // Victim was just marked dead before onKill, so their placement is alive + 1.
    st.placements[String(victim.id)] = alive + 1;
    st.alive = alive;
    if (st.total >= 2 && alive <= 1) {
      finishMatch(ctx, st, survivor ? survivor.id : -1, survivor ? "last-standing" : "draw");
    }
  },

  frozen: (_ctx, st) => st.phase === "over",

  tick(ctx, st) {
    const pace = Math.max(0.25, st.pace ?? 1);
    if (st.phase === "over") {
      st.overTimer = Math.max(0, st.overTimer - TICK_DT);
      if (st.overTimer <= 0) restartBrMatch(ctx, st, pace);
      return;
    }
    stepPlane(ctx, st);
    stepZone(ctx, st, pace);
    stepAirdrops(ctx, st, pace);
    const { alive, survivor } = countAlive(ctx);
    st.alive = alive;
    if (st.total >= 2 && alive <= 1) {
      finishMatch(ctx, st, survivor ? survivor.id : -1, survivor ? "last-standing" : "draw");
    }
  },
};
