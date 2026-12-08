/**
 * Possession in base war (the design: "any unit, free, leave anytime"): a player takes one of its side's units and
 * plays it as a full Scrim soldier, and gives it back when it likes. The player's own soldier is the body: off the
 * bench (bench.ts: a commander has none otherwise), it stands up in the unit's place, and the unit leaves the world
 * while it is ridden.
 *
 * - **Taking a unit** (the order "possess" [unit]): a living unit of the player's side, on foot (a vehicle or a drone
 *   waits for its hull: `possessable`). The soldier jumps to where the unit stands (sim/warp.ts: `warp`, "possess"),
 *   faces where its gun faced, carries its gun and a knife, and is as hurt as it was; the unit is gone. The mode
 *   keeps who rides what (`BaseWarState.riders`, public): the client's view turns into the soldier's.
 * - **Leaving** (the order "release" []): the unit is back where the soldier stands, as hurt as the soldier is, on
 *   its lane and in its squad; the soldier goes back to the bench.
 * - **Dying** ends it: the unit died with the soldier (the soldier's death is the ordinary one: its bounty), and the
 *   soldier is on the bench again. A player whose body goes to a bot (away, gone) leaves it first; a new match
 *   clears them.
 *
 * Free: nothing is paid either way. Bots never possess (the design's bot commander does not).
 */
import { ITEMS, UNITS } from "../content";
import { RIDER_EXTRAS } from "../content/basewar";
import type { SimContext } from "../context";
import { PICKUP } from "../drops";
import type { ItemInstance } from "../items/inventory";
import { resetLoadout } from "../loadout";
import { hpMax } from "../scripts/tune";
import type { Soldier } from "../state";
import { actorOf } from "../teams/actors";
import { friendly } from "../teams/teams";
import { loadoutFor, type JsonValue } from "../teams/mode-registry";
import { LANE_KIND, spawnSquad, UNIT, UNIT_KIND, type LaneEntity, type UnitDef, type UnitEntity } from "../units";
import { roomNear, unseat, warpSoldier } from "../warp";
import { gone } from "../world/entity";
import { bench, unbench } from "./bench";
import type { BaseWarRider, BaseWarState } from "./types";

/** How far off the unit's spot the soldier may be pushed to fit (m). */
const NUDGE = 1.5;
/** Seconds a player must wait after releasing or losing a possessed unit before possessing again. */
export const POSSESS_COOLDOWN = 3;

type PossessState = BaseWarState & { possessAt?: Record<string, number> };

function onCooldown(st: BaseWarState, soldierId: number, now: number): boolean {
  const ps = st as PossessState;
  const map = ps.possessAt;
  if (!map) return false;
  const until = map[String(soldierId)];
  if (until === undefined) return false;
  if (now >= until || until > now + POSSESS_COOLDOWN) {
    delete map[String(soldierId)];
    if (Object.keys(map).length === 0) delete ps.possessAt;
    return false;
  }
  return true;
}

function setCooldown(st: BaseWarState, soldierId: number, now: number): void {
  const ps = st as PossessState;
  (ps.possessAt ??= {})[String(soldierId)] = now + POSSESS_COOLDOWN;
}

function pruneCooldowns(st: BaseWarState, now: number): void {
  const ps = st as PossessState;
  const map = ps.possessAt;
  if (!map) return;
  let left = 0;
  for (const k in map) {
    const until = map[k]!;
    if (now >= until || until > now + POSSESS_COOLDOWN) delete map[k];
    else left++;
  }
  if (left === 0) delete ps.possessAt;
}

function copyWeaponState(dst: ItemInstance, src: Readonly<ItemInstance>): void {
  dst.mag = src.mag;
  dst.reserve = src.reserve;
  dst.ammo = src.ammo;
  dst.heat = src.heat;
  dst.spin = src.spin;
  dst.mode = src.mode;
  dst.on = src.on;
  dst.locked = src.locked;
  dst.regen = src.regen;
}

/** A unit of this def may be possessed: one on foot with a gun a soldier carries (not a vehicle's, not a drone). */
export function possessable(def: UnitDef): boolean {
  if (def.flies || !def.item || def.tags.includes("vehicle") || !ITEMS.has(def.item)) return false;
  return !ITEMS.get(def.item).tags.includes("mounted");
}

/** Who soldier `id` rides (its record), or null. */
export const riderOf = (st: BaseWarState, id: number): BaseWarRider | null => st.riders.find((r) => r.soldier === id) ?? null;

const spot = { x: 0, y: 0 };

/** The order "possess" [unit]: soldier `s` takes unit `args[0]` of its side ("" done, else why not). */
export function possess(ctx: SimContext, st: BaseWarState, s: Soldier, args: readonly JsonValue[]): string {
  const id = args[0];
  if (typeof id !== "number") return "args";
  if (s.isBot) return "bot";
  if (riderOf(st, s.id)) return "riding";
  if (onCooldown(st, s.id, ctx.state.time)) return "cooldown";
  const e = ctx.world.get(id);
  if (!e || gone(e) || e.kind !== UNIT_KIND || !friendly(ctx.state, e, s)) return "unit";
  const u = e as UnitEntity;
  const def = UNITS.get(u.def);
  if (!possessable(def)) return "kind";
  if (!roomNear(ctx, u.x, u.y, actorOf(s).radius, NUDGE, spot) || !unseat(ctx, s)) return "room";
  // Off the bench, up in the unit's place (a body that is up already just goes there).
  if (!s.alive) unbench(ctx, s, spot.x, spot.y, u.angle);
  const lane = u.lane >= 0 ? ctx.world.get(u.lane) : undefined;
  st.riders.push({ soldier: s.id, unit: def.id, team: u.team, owner: u.owner, lane: lane && lane.kind === LANE_KIND ? (lane as LaneEntity).index : -1, squad: u.squad });
  // The soldier is the unit now: its gun (preserving ammo/cooldown) and a knife, as hurt as it was, facing where it aimed.
  resetLoadout(ctx.state, s, [def.item, ...RIDER_EXTRAS].map((item) => ({ item })));
  const mount = u.mounts[0];
  const gun = s.items.find((it) => it.def === def.item);
  if (mount && gun) {
    copyWeaponState(gun, mount.item);
    s.fireCooldown = Math.max(s.fireCooldown, mount.fireCooldown);
  }
  s.hp = Math.max(1, Math.round((hpMax(s) * u.hp) / Math.max(1, u.maxHp)));
  s.aim = u.mounts[0]?.yaw ?? u.angle;
  s.vx = 0;
  s.vy = 0;
  const at = { x: u.x, y: u.y };
  ctx.world.remove(u, "possessed");
  warpSoldier(ctx, s, spot.x, spot.y, { how: "possess", item: "", sourceId: id, otherId: -1 });
  ctx.emit("basewar", { what: "possess", team: s.team, value: s.id, id, x: at.x, y: at.y });
  return "";
}

/** The order "release" []: soldier `s` gives back the unit it rides ("" done, else why not). */
export function release(ctx: SimContext, st: BaseWarState, s: Soldier): string {
  return letGo(ctx, st, s) ? "" : "riding";
}

/**
 * Soldier `s` lets go of what it rides (false: nothing): alive, the unit stands where it is again, as hurt as it is;
 * either way the soldier is on the bench.
 */
function letGo(ctx: SimContext, st: BaseWarState, s: Soldier): boolean {
  const at = st.riders.findIndex((r) => r.soldier === s.id);
  if (at < 0) return false;
  const r = st.riders[at]!;
  st.riders.splice(at, 1);
  setCooldown(st, s.id, ctx.state.time);
  if (!s.alive) {
    bench(ctx, s);
    return true;
  }
  const def = UNITS.get(r.unit);
  const gun = s.items.find((it) => it.def === def.item);
  // Reclaim any loose copy of the unit's weapon dropped by this rider so drop+release cannot duplicate weapons.
  let droppedGun: ItemInstance | null = null;
  for (const p of ctx.world.all(PICKUP)) {
    if (p.rack < 0 && p.owner === s.id && p.item.def === def.item) {
      if (!droppedGun) droppedGun = p.item;
      ctx.world.remove(p, "possess");
    }
  }
  const before = newest(ctx);
  spawnSquad(ctx, { unit: r.unit, team: r.team, owner: r.owner, x: s.x, y: s.y, angle: s.aim, lane: r.lane, count: 1 });
  const u = newest(ctx);
  if (u && u !== before) {
    u.hp = Math.max(1, Math.round((u.maxHp * s.hp) / Math.max(1, hpMax(s))));
    if (r.squad >= 0) u.squad = r.squad;
    const mount = u.mounts[0];
    if (mount) {
      const kept = gun ?? droppedGun;
      if (kept) copyWeaponState(mount.item, kept);
      else {
        mount.item.mag = 0;
        mount.item.reserve = 0;
        mount.item.count = 0;
      }
      mount.fireCooldown = s.fireCooldown;
    }
  }
  ctx.emit("basewar", { what: "release", team: s.team, value: s.id, id: u?.id ?? -1, x: s.x, y: s.y });
  resetLoadout(ctx.state, s, loadoutFor(ctx, s));
  bench(ctx, s);
  return true;
}

/** The unit put in last (the highest id): what `spawnSquad` just sent. */
function newest(ctx: SimContext): UnitEntity | null {
  let best: UnitEntity | null = null;
  for (const u of ctx.world.all(UNIT)) if (!best || u.id > best.id) best = u;
  return best;
}

/** Each tick: a rider that died has let go (the unit died with it: it is benched); one whose body is a bot's now gives it back. */
export function stepRiders(ctx: SimContext, st: BaseWarState): void {
  pruneCooldowns(st, ctx.state.time);
  for (let i = st.riders.length - 1; i >= 0; i--) {
    const r = st.riders[i]!;
    const s = ctx.state.soldiers.find((o) => o.id === r.soldier);
    if (!s) st.riders.splice(i, 1);
    else if (!s.alive || s.isBot) letGo(ctx, st, s);
  }
}
