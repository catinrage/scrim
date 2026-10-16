/**
 * Bots and the vehicles (docs/tracks/vehicles.md "Bots"):
 *
 * - **Getting in**: a bot out of a fight that passes near a vehicle of its side (or nobody's) with its gun free goes
 *   to man it, now and then (RIDE.chance, as a nest: sim/bot-man.ts); a friend at a vehicle's gun with nobody at the
 *   wheel is always driven — a bot nearby goes to take the wheel. It walks to the seat's door and presses E there
 *   (sim/vehicles/vehicle.ts: E takes the wheel first), then moves to the seat it wanted (`Command.seat`).
 * - **The gun**: worked as an emplacement's (sim/bot-operator.ts) — it holds on while someone drives.
 * - **The wheel**: with a friend at the gun it drives from patrol point to patrol point along the bots' paths
 *   (sim/bot-nav.ts), at a sane speed slowing into its turns, backing off a moment when it is stuck against
 *   something; with nobody at the gun it climbs up to the gun itself.
 * - **Its switches** at the wheel: its engine on (the throttle starts it; the engine key, should it be off while the
 *   bot already presses on), its lights on after dark and off by day (F until they agree: sim/vehicles/switches.ts).
 * - **Bailing out**: once the hull burns, E — out while it can.
 * - **A pillion** (a quad's: the "hands" seat, sim/seats/hands-seat.ts) is its gun seat: a passing bot climbs on
 *   behind (E takes the wheel first; it moves back), a friend nearby comes to drive it, and it fights from the saddle
 *   with its own weapon — the soldier brain's fight, its legs the seat's (`ride` answers FIGHT: sim/bots.ts). Nobody
 *   at the bars and nothing to shoot for RIDE.wait s, it climbs off.
 *
 * Nothing here draws a random number on a map without vehicles (the golden master's).
 */
import { angleDiff } from "../core/math";
import * as smath from "../core/smath";
import { MAN, type ManIntent } from "./bot-man";
import { navigate, patrolPoints, setGoal, NAV } from "./bot-nav";
import { operate } from "./bot-operator";
import { BUTTON, type Command } from "./command";
import { VEHICLES } from "./content";
import type { SimContext } from "./context";
import { tilesClear } from "./los";
import { botRandom } from "./random";
import { inFrame } from "./seats/mount";
import { canSit, seatedIn } from "./seats/seats";
import type { BotBrain, Soldier } from "./state";
import { friendly, hostile } from "./teams/teams";
import { TICK_DT } from "./types";
import { forwardSpeed } from "./vehicles/drive";
import { VEHICLE_STATE, type VehicleDef, type VehicleEntity } from "./vehicles/types";
import { driverOf, toHull, VEHICLE } from "./vehicles/vehicle";
import { LIGHTS_FROM, lightsLit } from "./vehicles/switches";

export const RIDE = {
  /** How near (m) a vehicle with its gun free must be for a passing bot to think of it; a friend's needing a driver. */
  near: MAN.near,
  nearWheel: 30,
  /** The chance a passing bot goes to man a free gun on a hull (a friend needing a driver: always). */
  chance: MAN.chance,
  /** Seconds before it thinks of a vehicle again when it walks on by, or after bailing out. */
  pass: MAN.pass,
  /** Its cruising speed (m/s), down to this share of it in a sharp turn; how hard it holds the speed (throttle per m/s). */
  cruise: 8,
  turnShare: 0.35,
  hold: 0.6,
  /** How hard it steers for a radian off its way. */
  steer: 2.2,
  /** Stuck: pressing on this long (s) slower than `crawl` (m/s); then it backs off this long (s). */
  stuck: 1.5,
  crawl: 0.4,
  back: 1.2,
  /** A pillion with nobody at the bars and nothing to shoot climbs off after this long (s). */
  wait: 12,
  /** A goal this near the hull (m) is reached: a nimble hull would only circle it, never closing on it to a soldier's step. */
  reach: 4,
} as const;

/** What `ride` answers for a pillion that fights from its saddle with its own weapon: the soldier brain's fight (sim/bots.ts). */
export const FIGHT = "fight";

const clamp1 = (v: number): number => Math.max(-1, Math.min(1, v));
/** A press: the button down this tick only if it was up last tick. */
const edge = (s: Soldier, bit: number): number => ((s.buttons & bit) !== 0 ? 0 : bit);
const still = (s: Soldier, buttons = 0): Command => ({ moveX: 0, moveY: 0, aimAngle: s.aim, aimDist: 8, buttons, slot: -1 });

/** The index of `def`'s first seat that fights — with a gun, else with its own hands (a quad's pillion) —, and of its wheel (-1: none). */
function gunSeat(def: VehicleDef): number {
  const gun = def.seats.findIndex((q) => q.mounts.length > 0);
  return gun >= 0 ? gun : def.seats.findIndex((q) => q.control === "hands");
}
const wheelSeat = (def: VehicleDef): number => def.seats.findIndex((q) => q.control === "drive");

/** A friend of `s`'s (not `s` itself) at `e`'s gun. */
function friendAtGun(ctx: SimContext, s: Soldier, e: VehicleEntity, def: VehicleDef): boolean {
  const gun = gunSeat(def);
  const id = gun >= 0 ? e.seats[gun]! : -1;
  const g = id >= 0 && id !== s.id ? ctx.world.soldier(id) : undefined;
  return g !== undefined && g.alive && friendly(ctx.state, s, g);
}

/** The seat a bot of `s`'s side would take in `e` (-1: none): its gun while free, else its wheel for a friend at the gun. */
function wantedSeat(ctx: SimContext, s: Soldier, e: VehicleEntity, def: VehicleDef): number {
  if (e.dead || e.state >= VEHICLE_STATE.Burning) return -1;
  if (e.team >= 0 && hostile(ctx.state, s, { id: -1, team: e.team })) return -1;
  const gun = gunSeat(def);
  if (gun >= 0 && e.seats[gun] === -1) return gun;
  const wheel = wheelSeat(def);
  return wheel >= 0 && e.seats[wheel] === -1 && friendAtGun(ctx, s, e, def) ? wheel : -1;
}

/** The vehicle a bot out of a fight would get into now, if any: the nearest with a seat for it, in reach. */
function choose(ctx: SimContext, s: Soldier, all: readonly VehicleEntity[]): VehicleEntity | null {
  let best: VehicleEntity | null = null;
  let bestD = Infinity;
  for (const e of all) {
    const def = VEHICLES.get(e.def);
    const want = wantedSeat(ctx, s, e, def);
    if (want < 0) continue;
    const d = smath.hypot(e.x - s.x, e.y - s.y);
    if (d >= bestD || d > (want === gunSeat(def) ? RIDE.near : RIDE.nearWheel)) continue;
    best = e;
    bestD = d;
  }
  return best;
}

const door = { x: 0, y: 0 };

/** A bot out of a fight on its way into a vehicle — walking to the door of the seat it wants, then pressing E — or null. */
export function rideIntent(ctx: SimContext, s: Soldier, b: BotBrain): ManIntent | null {
  const all = ctx.world.all(VEHICLE);
  if (all.length === 0) return null;
  b.rideCooldown = Math.max(0, b.rideCooldown - TICK_DT);
  if (b.rideCooldown > 0 || !canSit(s)) return null;
  let e = b.rideGoal >= 0 ? (ctx.world.get(b.rideGoal) as VehicleEntity | undefined) : undefined;
  if (e && (e.kind !== VEHICLE.id || wantedSeat(ctx, s, e, VEHICLES.get(e.def)) < 0)) e = undefined;
  if (!e) {
    b.rideGoal = -1;
    const pick = choose(ctx, s, all);
    if (!pick) return null;
    const def = VEHICLES.get(pick.def);
    if (wantedSeat(ctx, s, pick, def) === gunSeat(def) && botRandom(ctx.state) > RIDE.chance) {
      b.rideCooldown = RIDE.pass;
      return null;
    }
    e = pick;
    b.rideGoal = e.id;
  }
  const def = VEHICLES.get(e.def);
  // At the hull, a clear floor line to it: E.
  if (toHull(e, s) <= def.reach - 0.2 && tilesClear(ctx.map, s.x, s.y, e.x, e.y)) return { move: { x: 0, y: 0 }, aim: e.angle, aimDist: 8, buttons: edge(s, BUTTON.Use) };
  const seat = def.seats[wantedSeat(ctx, s, e, def)]!;
  inFrame(e.x, e.y, e.angle, seat.exit ?? seat.at, door);
  const nav = navigate(ctx, s, b, door.x, door.y);
  if (nav.failed) {
    b.rideGoal = -1;
    b.rideCooldown = RIDE.pass;
    return null;
  }
  if (nav.arrived) {
    const d = Math.max(smath.hypot(e.x - s.x, e.y - s.y), 1e-6);
    return { move: { x: (e.x - s.x) / d, y: (e.y - s.y) / d }, aim: e.angle, aimDist: 8, buttons: 0 };
  }
  return { move: { x: nav.mx, y: nav.my }, aim: smath.atan2(nav.my, nav.mx), aimDist: 4, buttons: 0 };
}

/**
 * A bot seated in a vehicle: its command (null: it sits in something else — an emplacement's, sim/bot-operator.ts).
 * Out once it burns; to the gun while it is free, to the wheel for a friend at the gun; then the gun or the wheel.
 */
export function ride(ctx: SimContext, s: Soldier, b: BotBrain): Command | typeof FIGHT | null {
  const seated = seatedIn(ctx, s);
  if (!seated || seated.e.kind !== VEHICLE.id) return null;
  const e = seated.e as VehicleEntity;
  const def = VEHICLES.get(e.def);
  if (e.state >= VEHICLE_STATE.Burning) {
    b.rideGoal = -1;
    b.rideCooldown = RIDE.pass;
    return still(s, edge(s, BUTTON.Use));
  }
  const seat = def.seats[s.seatIndex]!;
  const gun = gunSeat(def);
  const wheel = wheelSeat(def);
  if (seat.mounts.length === 0 && gun >= 0 && e.seats[gun] === -1) return { ...still(s), seat: gun };
  if (seat.control !== "drive" && wheel >= 0 && e.seats[wheel] === -1 && friendAtGun(ctx, s, e, def)) return { ...still(s), seat: wheel };
  if (seat.mounts.length > 0) {
    const c = operate(ctx, s, b);
    // Someone drives: it holds on to the gun (an emplacement's gunner gets up after a while with nothing to shoot).
    if ((c.buttons & BUTTON.Use) !== 0 && driverOf(e, def) >= 0) {
      b.manIdle = 0;
      b.manCooldown = 0;
      return { ...c, buttons: c.buttons & ~BUTTON.Use };
    }
    return c;
  }
  if (seat.control === "drive") return switches(ctx, s, e, drive(ctx, s, b, e));
  if (seat.control === "hands") return pillion(s, b, e, def);
  return still(s);
}

/**
 * A pillion (a "hands" seat): it fights from the saddle (FIGHT) — but with nobody at the bars and nothing to shoot for
 * RIDE.wait s it climbs off (E), and leaves vehicles alone a while.
 */
function pillion(s: Soldier, b: BotBrain, e: VehicleEntity, def: VehicleDef): Command | typeof FIGHT {
  b.manIdle = driverOf(e, def) >= 0 || b.mode === "engage" ? 0 : b.manIdle + TICK_DT;
  if (b.manIdle <= RIDE.wait) return FIGHT;
  b.manIdle = 0;
  b.rideGoal = -1;
  b.rideCooldown = RIDE.pass;
  return still(s, edge(s, BUTTON.Use));
}

/** At the wheel, its switches as `c` drives: the engine on while it presses on, the lights on after dark. */
function switches(ctx: SimContext, s: Soldier, e: VehicleEntity, c: Command): Command {
  let buttons = c.buttons;
  // (A fresh press of the throttle starts it; one held from before needs the key.)
  if (!e.engine && c.moveY !== 0 && e.throttle !== 0) buttons |= edge(s, BUTTON.Engine);
  if (VEHICLES.get(e.def).headlight && lightsLit(ctx.state.rules, e) !== ctx.state.rules.dark >= LIGHTS_FROM) buttons |= edge(s, BUTTON.Flashlight);
  return buttons === c.buttons ? c : { ...c, buttons };
}

/** A patrol point for the drive (another than the one it headed for). */
function nextGoal(ctx: SimContext, s: Soldier, b: BotBrain): void {
  const points = patrolPoints(ctx.map);
  if (points.length === 0) return setGoal(b, s.x, s.y);
  const i = Math.floor(botRandom(ctx.state) * points.length) % points.length;
  const p = points[i === b.waypoint && points.length > 1 ? (i + 1) % points.length : i]!;
  b.waypoint = points.indexOf(p);
  setGoal(b, p.x, p.y);
}

/** At the wheel: along the path to its goal at a sane speed, slowing into turns; stuck, it backs off a moment. */
function drive(ctx: SimContext, s: Soldier, b: BotBrain, e: VehicleEntity): Command {
  const fwd = forwardSpeed(e);
  if (b.goalX < 0) nextGoal(ctx, s, b);
  const nav = navigate(ctx, s, b, b.goalX, b.goalY);
  if (nav.arrived || nav.failed || smath.hypot(b.goalX - e.x, b.goalY - e.y) < RIDE.reach) {
    nextGoal(ctx, s, b);
    return { ...still(s), moveY: clamp1(fwd * RIDE.hold) };
  }
  const off = angleDiff(e.angle, smath.atan2(nav.my, nav.mx));
  if (b.driveBack > 0) {
    b.driveBack = Math.max(0, b.driveBack - TICK_DT);
    return { ...still(s), moveX: -Math.sign(off), moveY: 0.8 };
  }
  const want = RIDE.cruise * Math.max(RIDE.turnShare, smath.cos(Math.min(Math.abs(off), Math.PI / 2)));
  const throttle = clamp1((want - fwd) * RIDE.hold);
  b.driveStuck = throttle > 0.3 && Math.abs(fwd) < RIDE.crawl ? b.driveStuck + TICK_DT : 0;
  if (b.driveStuck > RIDE.stuck) {
    b.driveStuck = 0;
    b.driveBack = RIDE.back;
    // A few times stuck on the way and the goal is given up (sim/bot-nav.ts NAV.giveUp).
    b.stuckCount = Math.min(NAV.giveUp, b.stuckCount + 1);
  }
  return { ...still(s), moveX: clamp1(off * RIDE.steer), moveY: -throttle };
}
