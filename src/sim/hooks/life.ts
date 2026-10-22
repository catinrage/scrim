import { contentAllowed } from "../script-content";
/**
 * A soldier's life (M10 SC2): who joins and on which side, where and how it spawns, whether a death is one, and how
 * long it stays down. Each point puts a plain proposal to its hooks (sim/hooks/list.ts `propose`).
 *
 * - **join** (the `addSoldier` action, sim/sim.ts `join`: a player's, a bot's): change the `team` (one in play);
 *   cancel refuses the join (the action answers -1, as for a team that is none).
 * - **spawn**: change where (`x`, `y`, `angle`: put there as said — the script answers for the room), the spawn
 *   protection (`protection`, s) and the kit (`kit`: item ids; one named twice is a stack of two). Asked of a respawn
 *   before it happens (sim/respawn.ts: cancel keeps the dead soldier down — `respawnTimer` NO_RESPAWN, until the
 *   script or the mode brings it back), and of a join's spawn and a new round's (Strike's) once it is placed — those
 *   are the mode's to make, and a cancel there changes nothing.
 * - **death** (a player's, not a summon's, not a change of sides): change who is credited (`killerId`), with what
 *   (`source`) and whether it was a headshot; cancel and **it survives at 1 hp** — the blow landed (its `hit` was told,
 *   its armour is spent), but nothing of a death happens: no death event, nothing scored, nothing dropped.
 * - **respawnDelay**: as a player dies, the seconds it stays down (its mode's; -1: until the mode brings it back).
 *   Change `delay` (below 0: kept down). The mode's own minimum before Space works stays the mode's.
 */
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import type { DamageInfo } from "../damage/types";
import type { LoadoutEntry } from "../items/inventory";
import { resetLoadout } from "../loadout";
import type { Soldier } from "../state";
import { isTeam } from "../teams/teams";
import { propose, type Changes, type HookList, type Intervene } from "./list";

/** A soldier joining (the `addSoldier` action). */
export interface JoinProposal {
  readonly name: string;
  readonly isBot: boolean;
  /** The team it joins (a team in play). */
  readonly team: number;
}
export type JoinHook = Intervene<JoinProposal>;
const JOIN_CHANGES: Changes<JoinProposal> = { team: "int" };

/** How a soldier spawns (see the file's comment). */
export interface SpawnProposal {
  readonly soldierId: number;
  readonly team: number;
  /** "join": its first; "respawn": back from the dead; "round": a new round's (a mode's reset). */
  readonly why: "join" | "respawn" | "round";
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  /** Seconds of spawn protection. */
  readonly protection: number;
  /** What it carries, by item id (a stack of n: named n times). */
  readonly kit: readonly string[];
}
export type SpawnHook = Intervene<SpawnProposal>;
const SPAWN_CHANGES: Changes<SpawnProposal> = { x: "number", y: "number", angle: "number", protection: "scale", kit: "strings" };

/** A player's death about to happen (see the file's comment). */
export interface DeathProposal {
  readonly victimId: number;
  /** Who is credited (-1: the world). */
  readonly killerId: number;
  readonly source: string;
  readonly damageType: string;
  readonly headshot: boolean;
}
export type DeathHook = Intervene<DeathProposal>;
const DEATH_CHANGES: Changes<DeathProposal> = { killerId: "int", source: "string", headshot: "boolean" };

/** How long a player who just died stays down. */
export interface RespawnProposal {
  readonly soldierId: number;
  /** Seconds (-1: until its mode brings it back). */
  readonly delay: number;
}
export type RespawnHook = Intervene<RespawnProposal>;
const RESPAWN_CHANGES: Changes<RespawnProposal> = { delay: "number" };

/** The team a join is to go to (`team` as asked, or a hook's), or null: refused. */
export function askJoin(ctx: SimContext, list: HookList<JoinHook>, name: string, isBot: boolean, team: number): number | null {
  if (list.size === 0) return team;
  const p = propose(ctx, list, { name, isBot, team }, JOIN_CHANGES);
  if (!p) return null;
  return isTeam(ctx.state, p.team) ? p.team : team;
}

/** A kit as a list of item ids. */
const kitOf = (entries: readonly LoadoutEntry[]): string[] => entries.flatMap((e) => Array<string>(Math.max(1, e.count ?? 1)).fill(e.item));

/** A list of item ids as a loadout: known items only, a repeated one stacked. */
function loadoutOf(ctx:SimContext,kit: readonly string[]): LoadoutEntry[] {
  const out: { item: string; count: number }[] = [];
  for (const id of kit) {
    if (!ITEMS.find(id) || !contentAllowed(ctx.state,id,"item")) continue;
    const had = out.find((e) => e.item === id);
    if (had) had.count++;
    else out.push({ item: id, count: 1 });
  }
  return out;
}

/** The proposal of soldier `s` spawning at (x, y) facing `angle` with `kit`. */
function spawnOf(ctx: SimContext, s: Readonly<Soldier>, why: SpawnProposal["why"], x: number, y: number, angle: number, kit: readonly LoadoutEntry[]): SpawnProposal {
  return { soldierId: s.id, team: s.team, why, x, y, angle, protection: Math.max(0, ctx.state.rules.spawnProtection), kit: kitOf(kit) };
}

/**
 * A respawn about to happen at (x, y, angle) with `kit`: the proposal as the hooks leave it — `base` beside it, what
 * they were handed — or null: cancelled. Undefined: no hook (nothing is made).
 */
export function askRespawn(ctx: SimContext, list: HookList<SpawnHook>, s: Readonly<Soldier>, x: number, y: number, angle: number, kit: readonly LoadoutEntry[]): { readonly base: SpawnProposal; readonly p: Readonly<SpawnProposal> } | null | undefined {
  if (list.size === 0) return undefined;
  const base = spawnOf(ctx, s, "respawn", x, y, angle, kit);
  const p = propose(ctx, list, base, SPAWN_CHANGES);
  return p ? { base, p } : null;
}

/** A spawn made (a join's, a round's): its hooks asked, and what they changed done. A cancel changes nothing. */
export function askSpawned(ctx: SimContext, list: HookList<SpawnHook>, s: Soldier, why: "join" | "round"): void {
  if (list.size === 0) return;
  const base = { ...spawnOf(ctx, s, why, s.x, s.y, s.aim, []), protection: s.spawnGuard, kit: s.items.flatMap((it) => Array<string>(Math.max(1, it.count)).fill(it.def)) };
  const p = propose(ctx, list, base, SPAWN_CHANGES);
  if (p) applySpawn(ctx, s, base, p);
}

/** What the hooks changed of a spawn (`p` against what they were handed, `base`), done to `s`. */
export function applySpawn(ctx: SimContext, s: Soldier, base: Readonly<SpawnProposal>, p: Readonly<SpawnProposal>): void {
  if (p === base) return;
  if (p.x !== base.x || p.y !== base.y) {
    s.x = p.x;
    s.y = p.y;
    s.vx = 0;
    s.vy = 0;
  }
  if (p.angle !== base.angle) s.aim = p.angle;
  if (p.protection !== base.protection) s.spawnGuard = p.protection;
  if (p.kit !== base.kit) resetLoadout(ctx.state, s, loadoutOf(ctx,p.kit));
}

/** A player's death about to happen by `blow`: the blow it dies of as the hooks leave it, or null — it survives (see the file's comment). */
export function askDeath(ctx: SimContext, list: HookList<DeathHook>, victim: Readonly<Soldier>, blow: DamageInfo): DamageInfo | null {
  if (list.size === 0) return blow;
  const base: DeathProposal = { victimId: victim.id, killerId: blow.attackerId, source: blow.source, damageType: blow.type, headshot: blow.headshot ?? false };
  const p = propose(ctx, list, base, DEATH_CHANGES);
  if (!p) return null;
  return p === base ? blow : { ...blow, attackerId: p.killerId, source: p.source, headshot: p.headshot };
}

/** The seconds a player who just died stays down: `delay` (its mode's; -1: kept down), or what the hooks say. */
export function askRespawnDelay(ctx: SimContext, list: HookList<RespawnHook>, s: Readonly<Soldier>, delay: number): number {
  if (list.size === 0) return delay;
  const p = propose(ctx, list, { soldierId: s.id, delay }, RESPAWN_CHANGES);
  return p === null ? delay : p.delay < 0 ? -1 : p.delay;
}

/** A player asks to die. Cancel or set `refusal` to leave the player entirely unchanged. */
export interface SuicideProposal {
  readonly soldierId: number;
  readonly refusal: string;
}
export type SuicideHook = Intervene<SuicideProposal>;
