/**
 * Team pings (Dota 2's, the user's ask: a spot pinged shows "on the player and their allies' view and both mini map"):
 * a soldier marks a spot for its side with its command's `ping` (sim/command.ts) — the plain ping or what the wheel
 * says ("Enemy here", "Go here", "Danger", "Defend here", "Need help": PINGS) — and the sim keeps it in `state.pings`
 * until it goes. The rules live here, so a server keeps them as the sandbox does:
 *
 * - **Who sees it**: the pinger and its allies (`pingSeenBy`; in a free-for-all the pinger alone). The client draws it
 *   in the world over the fog of war and on the radar, and plays its sound at the spot.
 * - **Context**: the plain ping or "Enemy here" on an enemy the pinger's side sees rides that enemy as "Enemy spotted":
 *   it follows it while they see it, then holds where it was last seen; the plain ping on a thing E acts on — a weapon
 *   on the floor, a crate, a gun, a vehicle — is "Item here" and follows it while it is there (PINGS `onEnemy`,
 *   `onThing`). A target that does not qualify leaves the ping on the spot.
 * - **How long**: its kind's `life` (5 s); one riding an enemy at least that, and `hold` s after it was last seen.
 * - **How often**: at most PING.burst pings in PING.window s per soldier; one more is refused (`pingRefused`, the
 *   pinger's soft cue).
 * - **Bots**: a player's ping sends its side's bots as its kind says (sim/bot-orders.ts); and a bot that spots an enemy
 *   first for a side with a player on it pings it, now and then (`botSpots`). Bots never answer bots' pings, so a game
 *   of bots alone plays as before.
 *
 * Once a tick, after team sight (sim/sim.ts): the pings up follow what they ride and the spent ones go; then this tick's
 * pings are placed in roster order, then the bots' sightings. Nothing random; nothing else in the state is touched but
 * the bots' orders and the pingers' `pinged`.
 */
import * as smath from "../core/smath";
import { orderBots } from "./bot-orders";
import { PINGS, VEHICLES } from "./content";
import type { PingCommand } from "./command";
import type { SimContext } from "./context";
import type { SimEvent } from "./events";
import { COVERED_ROOF_HEIGHT } from "./map-types";
import { canSee, canSeePoint } from "./perception/sight";
import type { PingDef, TeamPing } from "./ping-types";
import type { SimState, Soldier } from "./state";
import { teamSees } from "./team-sight";
import { friendly, hostile, sharesSight, type Side, type TeamsView } from "./teams/teams";
import type { Entity } from "./world/entity";
import { kindOf } from "./world/kind-registry";

export const PING = {
  /** At most `burst` pings in `window` s per soldier. */
  burst: 3,
  window: 4,
  /** How long a soldier's ping times are kept (s): the rate limit's window, a bot's spacing. */
  memory: 10,
  /** A bot pings an enemy it spotted first at most once in this many seconds. */
  botEvery: 10,
} as const;

/** The kind a bot pings an enemy it spotted with (one that rides an enemy). */
export const BOT_SPOT_PING = "spotted";

/** A ping asked for this tick: by whom, and its command's. */
export interface PingAsk {
  readonly soldier: Soldier;
  readonly ping: PingCommand;
}

/** `viewer` sees ping `p`: it is the pinger, or the pinger's team is its ally (a free-for-all's: the pinger alone). */
export const pingSeenBy = (t: TeamsView, viewer: Readonly<Side>, p: Readonly<Pick<TeamPing, "by" | "team">>): boolean => friendly(t, viewer, { id: p.by, team: p.team });

/** The ping up with this id (undefined: gone). */
export function pingById(st: Readonly<SimState>, id: number): TeamPing | undefined {
  for (const p of st.pings) if (p.id === id) return p;
  return undefined;
}

/** The tick's pings: those up follow what they ride, the spent ones go, then this tick's are placed (`events`: the step's log so far). */
export function stepPings(ctx: SimContext, asks: readonly PingAsk[], events: readonly SimEvent[]): void {
  follow(ctx);
  expire(ctx.state);
  for (const a of asks) ask(ctx, a.soldier, a.ping);
  // A bot that was first to see an enemy for its side (this tick's sightings, sim/team-sight.ts) may ping it.
  for (let i = 0, n = events.length; i < n; i++) {
    const e = events[i]!;
    if (e.type === "sighting" && e.seen) botSpots(ctx, e.soldierId, e.by);
  }
}

/** A command's ping: what it becomes where it was asked for (`resolve`), placed if the pinger may ping again. */
function ask(ctx: SimContext, s: Soldier, cmd: PingCommand): void {
  const def = PINGS.all[cmd.kind];
  if (!def) return;
  const x = Math.max(0, Math.min(ctx.map.w, cmd.x));
  const y = Math.max(0, Math.min(ctx.map.h, cmd.y));
  const r = resolve(ctx, s, def, cmd.target);
  place(ctx, s, r.def, r.on, r.on ? r.on.x : x, r.on ? r.on.y : y);
}

/**
 * What a ping becomes on `target`: on an enemy the pinger's side sees, the kind that rides an enemy (the kind itself,
 * or its `onEnemy`); on a thing E acts on, the one that rides a thing; else the kind on the spot — a riding kind with
 * nothing to ride, its `fallback`.
 */
function resolve(ctx: SimContext, s: Soldier, def: PingDef, target: number): { def: PingDef; on: Soldier | Entity | null } {
  const enemy = target >= 0 ? seenEnemy(ctx, s, target) : null;
  const onEnemy = def.attach === "enemy" ? def : def.onEnemy ? PINGS.get(def.onEnemy) : null;
  if (enemy && onEnemy) return { def: onEnemy, on: enemy };
  const thing = target >= 0 && !enemy ? usable(ctx, s, target) : null;
  const onThing = def.attach === "thing" ? def : def.onThing ? PINGS.get(def.onThing) : null;
  if (thing && onThing) return { def: onThing, on: thing };
  return { def: def.attach ? PINGS.get(def.fallback ?? PINGS.all[0]!.id) : def, on: null };
}

/** Soldier `id`, if it is an enemy of `s` its side sees now. */
function seenEnemy(ctx: SimContext, s: Soldier, id: number): Soldier | null {
  const t = soldierById(ctx.state, id);
  return t && hostile(ctx.state, s, t) && sideSees(ctx, s.team, s, t) ? t : null;
}

const HULL_CORNERS: readonly (readonly [number, number])[] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const DOOR_OFFSETS: readonly (readonly [number, number])[] = [
  [0.55, 0],
  [-0.55, 0],
  [0, 0.55],
  [0, -0.55],
];

/** Entity `id`, if E acts on its kind and `s`'s side currently perceives it (respects fog of war). */
function usable(ctx: SimContext, s: Soldier, id: number): Entity | null {
  const e = ctx.world.get(id);
  return e && kindOf(e).interact && sideSeesThing(ctx, s.team, s, e) ? e : null;
}

/** Whether `viewer` directly sees entity `e` using its kind's geometry/height. */
function seesEntity(ctx: SimContext, viewer: Soldier, e: Entity): boolean {
  if (!viewer.alive) return false;
  if (e.kind === "vehicle") {
    const hull = VEHICLES.find((e as { def?: string }).def ?? "")?.hull;
    if (hull) {
      const z = hull.height * 0.6;
      if (canSeePoint(ctx, viewer, e.x, e.y, z)) return true;
      const c = smath.cos(e.angle);
      const n = smath.sin(e.angle);
      const hl = hull.length / 2;
      const hw = hull.width / 2;
      for (const [u, w] of HULL_CORNERS) if (canSeePoint(ctx, viewer, e.x + c * u * hl - n * w * hw, e.y + n * u * hl + c * w * hw, z)) return true;
      return false;
    }
  }
  if (e.kind === "door") {
    if (canSeePoint(ctx, viewer, e.x, e.y, e.z + 0.5)) return true;
    for (const [dx, dy] of DOOR_OFFSETS) if (canSeePoint(ctx, viewer, e.x + dx, e.y + dy, 1)) return true;
    return false;
  }
  if (e.kind === "pickup") return canSeePoint(ctx, viewer, e.x, e.y, e.z + 0.15);
  if (e.z >= COVERED_ROOF_HEIGHT) return canSeePoint(ctx, viewer, e.x, e.y, e.z);
  return canSeePoint(ctx, viewer, e.x, e.y, e.z + 0.15) || canSeePoint(ctx, viewer, e.x, e.y, e.z + 0.9);
}

/** Whether `team` (or `by` alone when sight is not shared) sees entity `e` now. */
function sideSeesThing(ctx: SimContext, team: number, by: Soldier | undefined, e: Entity): boolean {
  const st = ctx.state;
  if (!st.rules.fogOfWar) return true;
  if (e.team >= 0 && friendly(st, { id: by?.id ?? -1, team }, { id: e.owner, team: e.team })) return true;
  if (e.team < 0 && by !== undefined && e.owner === by.id) return true;
  if (e.kind === "bomb") {
    const state = (e as { state?: string }).state;
    if (state === "planted" || state === "defused") return true;
  }
  if (e.kind === "loot") {
    const carrier = (e as { carrier?: number }).carrier ?? -1;
    if (carrier >= 0) {
      const c = soldierById(st, carrier);
      return c !== undefined && (friendly(st, { id: by?.id ?? -1, team }, c) || sideSees(ctx, team, by, c));
    }
  }
  if (e.kind === "cuffs") {
    const on = (e as { on?: number }).on ?? -1;
    if (on >= 0) {
      const c = soldierById(st, on);
      return c !== undefined && (friendly(st, { id: by?.id ?? -1, team }, c) || sideSees(ctx, team, by, c));
    }
  }
  if (sharesSight(st, team)) {
    const side: Side = { id: by?.id ?? -1, team };
    for (const o of st.soldiers) {
      if (o.alive && o.summon === null && friendly(st, side, o) && seesEntity(ctx, o, e)) return true;
    }
    return false;
  }
  return by !== undefined && seesEntity(ctx, by, e);
}

/**
 * The side of `team` sees `t` now: its team's sight (sim/team-sight.ts), or — a free-for-all's soldier, whose team
 * shares nothing — `by`'s own eyes.
 */
function sideSees(ctx: SimContext, team: number, by: Soldier | undefined, t: Soldier): boolean {
  const st = ctx.state;
  if (!t.alive || t.hidden) return false;
  if (sharesSight(st, team)) return teamSees(st, team, t.id);
  return by !== undefined && canSee(ctx, by, t);
}

/** Place a ping of `def` by `s` at (x, y), riding `on` (null: the spot) — or refuse it: too many lately. */
function place(ctx: SimContext, s: Soldier, def: PingDef, on: Soldier | Entity | null, x: number, y: number): void {
  const st = ctx.state;
  const now = st.time;
  if (!mayPing(s, now)) {
    ctx.emit("pingRefused", { soldierId: s.id, kind: def.id, x, y });
    return;
  }
  s.pinged.push(now);
  const target = on ? on.id : -1;
  const p: TeamPing = { id: st.nextPingId++, by: s.id, team: s.team, kind: def.id, x, y, target, seen: on !== null, at: now, until: now + Math.max(def.life, on ? (def.hold ?? 0) : 0) };
  st.pings.push(p);
  ctx.emit("ping", { pingId: p.id, soldierId: s.id, team: s.team, kind: def.id, x, y, target });
  // A player's ping sends its side's bots (a bot's never does: they share what they see already).
  if (!s.isBot && def.bots) orderBots(ctx, p, def.bots, s);
}

/** `s` may ping now: fewer than PING.burst in the last PING.window s (its old times forgotten first). */
function mayPing(s: Soldier, now: number): boolean {
  const kept = s.pinged;
  let k = 0;
  for (const t of kept) if (now - t < PING.memory) kept[k++] = t;
  kept.length = k;
  let recent = 0;
  for (const t of kept) if (now - t < PING.window) recent++;
  return recent < PING.burst;
}

/** Each ping riding something follows it: an enemy while the pinger's side sees it (holding on), a thing while it is there. */
function follow(ctx: SimContext): void {
  const st = ctx.state;
  for (const p of st.pings) {
    if (p.target < 0) continue;
    const def = PINGS.get(p.kind);
    if (def.attach === "enemy") {
      const t = soldierById(st, p.target);
      p.seen = t !== undefined && sideSees(ctx, p.team, soldierById(st, p.by), t);
      if (!p.seen) continue;
      p.x = t!.x;
      p.y = t!.y;
      p.until = Math.max(p.until, st.time + (def.hold ?? 0));
      continue;
    }
    const e = ctx.world.get(p.target);
    p.seen = e !== undefined && sideSeesThing(ctx, p.team, soldierById(st, p.by), e);
    if (!p.seen) continue;
    p.x = e!.x;
    p.y = e!.y;
  }
}

/** The pings whose time is up go (in place, in order). */
function expire(st: SimState): void {
  const list = st.pings;
  let k = 0;
  for (const p of list) if (p.until > st.time) list[k++] = p;
  list.length = k;
}

/**
 * Bot `byId` was first to see enemy `enemyId` for its side: it pings it ("Enemy spotted") for the players on its side —
 * if there is one, nobody on its side has that enemy pinged already, and the bot has not pinged in PING.botEvery s.
 */
function botSpots(ctx: SimContext, enemyId: number, byId: number): void {
  const st = ctx.state;
  const bot = soldierById(st, byId);
  if (!bot?.isBot || !bot.alive || !hasPlayer(st, bot)) return;
  const last = bot.pinged[bot.pinged.length - 1];
  if (last !== undefined && st.time - last < PING.botEvery) return;
  for (const p of st.pings) if (p.target === enemyId && pingSeenBy(st, bot, p)) return;
  const enemy = seenEnemy(ctx, bot, enemyId);
  if (enemy) place(ctx, bot, PINGS.get(BOT_SPOT_PING), enemy, enemy.x, enemy.y);
}

/** A player (not a bot) is on `s`'s side: someone its pings would show to. */
function hasPlayer(st: SimState, s: Soldier): boolean {
  for (const o of st.soldiers) if (!o.isBot && o.id !== s.id && friendly(st, s, o)) return true;
  return false;
}

/** The soldier with this id (the roster is short; no allocation). */
function soldierById(st: Readonly<SimState>, id: number): Soldier | undefined {
  for (const s of st.soldiers) if (s.id === id) return s;
  return undefined;
}
