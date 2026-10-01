/**
 * Bots going to man an emplacement (docs/tracks/emplacements.md): a bot out of a fight that passes near a free MG
 * nest of its side (or no side) goes to hold the line from it, now and then (MAN.chance); a mortar pit it mans when
 * its team knows of enemies within the pit's reach (sim/team-sight.ts: the same sightings the targeting view shows).
 * It walks to where the seat stands and presses E there (sim/seats/seats.ts); once seated, sim/bot-operator.ts works
 * the gun. Having left one, or chosen to walk on by, it does not think of it again for a while (`manCooldown`).
 *
 * Nothing here draws a random number on a map without emplacements (the golden master's).
 */
import type { Vec2 } from "../core/math";
import * as smath from "../core/smath";
import { BUTTON } from "./command";
import { EMPLACEMENTS } from "./content";
import type { SimContext } from "./context";
import { navigate } from "./bot-nav";
import { tilesClear } from "./los";
import { nextRandom } from "./random";
import { EMPLACEMENT } from "./seats/emplacement";
import { seatSpot } from "./seats/mount";
import { canSit, freeSeat } from "./seats/seats";
import type { EmplacementEntity } from "./seats/types";
import type { BotBrain, Soldier } from "./state";
import { hostile } from "./teams/teams";
import { TICK_DT } from "./types";
import { mortarTargets, shells } from "./bot-operator";

export const MAN = {
  /** How near (m) a free nest must be for a passing bot to think of manning it; a pit (with targets for it). */
  near: 14,
  nearPit: 30,
  /** The chance a bot passing a free nest goes to hold the line from it (a pit with targets: always). */
  chance: 0.55,
  /** Seconds before it thinks of it again when it walks on by. */
  pass: 20,
} as const;

/** What a bot on its way to man a gun wants this tick (null: it is not going to man one). */
export interface ManIntent {
  move: Vec2;
  aim: number;
  aimDist: number;
  buttons: number;
}

const ZERO: Vec2 = { x: 0, y: 0 };
const spot = { x: 0, y: 0 };

/** May `s` man `e`: a free seat, its side's (or nobody's), not an enemy's. */
function mayMan(ctx: SimContext, s: Soldier, e: EmplacementEntity): boolean {
  if (freeSeat(e) < 0) return false;
  return e.team < 0 || !hostile(ctx.state, s, { id: -1, team: e.team });
}

/** The emplacement a bot out of a fight would go and man now, if any: the nearest it may, a pit only with targets in its reach. */
function choose(ctx: SimContext, s: Soldier): EmplacementEntity | null {
  let best: EmplacementEntity | null = null;
  let bestD = Infinity;
  for (const e of ctx.world.all(EMPLACEMENT)) {
    if (!mayMan(ctx, s, e)) continue;
    const pit = shells(EMPLACEMENTS.get(e.def));
    const d = smath.hypot(e.x - s.x, e.y - s.y);
    if (d > (pit ? MAN.nearPit : MAN.near) || d >= bestD) continue;
    if (pit && mortarTargets(ctx, s, e, 0).length === 0) continue;
    best = e;
    bestD = d;
  }
  return best;
}

/**
 * A bot out of a fight (patrolling or searching): on its way to a gun to man it — walking to where its seat stands,
 * then pressing E — or null (none to man, or not now).
 */
export function manIntent(ctx: SimContext, s: Soldier, b: BotBrain): ManIntent | null {
  const all = ctx.world.all(EMPLACEMENT);
  if (all.length === 0) return null;
  b.manCooldown = Math.max(0, b.manCooldown - TICK_DT);
  if (b.manCooldown > 0 || !canSit(s)) return null;
  let e = b.manGoal >= 0 ? (ctx.world.get(b.manGoal) as EmplacementEntity | undefined) : undefined;
  if (e && (e.kind !== EMPLACEMENT.id || !mayMan(ctx, s, e))) e = undefined;
  if (!e) {
    b.manGoal = -1;
    const pick = choose(ctx, s);
    if (!pick) return null;
    const pit = shells(EMPLACEMENTS.get(pick.def));
    if (!pit && nextRandom(ctx.state) > MAN.chance) {
      b.manCooldown = MAN.pass;
      return null;
    }
    e = pick;
    b.manGoal = e.id;
  }
  const def = EMPLACEMENTS.get(e.def);
  const seat = def.seats[freeSeat(e)]!;
  seatSpot(e, def.mounts, seat, spot);
  const d = smath.hypot(e.x - s.x, e.y - s.y);
  // In reach with a clear floor line: E (a press: up last tick).
  if (d <= def.reach - 0.25 && tilesClear(ctx.map, s.x, s.y, e.x, e.y)) {
    const press = (s.buttons & BUTTON.Use) !== 0 ? 0 : BUTTON.Use;
    return { move: ZERO, aim: e.angle, aimDist: 8, buttons: press };
  }
  const nav = navigate(ctx, s, b, spot.x, spot.y);
  if (nav.failed) {
    b.manGoal = -1;
    b.manCooldown = MAN.pass;
    return null;
  }
  if (nav.arrived) return { move: { x: (e.x - s.x) / Math.max(d, 1e-6), y: (e.y - s.y) / Math.max(d, 1e-6) }, aim: e.angle, aimDist: 8, buttons: 0 };
  return { move: { x: nav.mx, y: nav.my }, aim: smath.atan2(nav.my, nav.mx), aimDist: 4, buttons: 0 };
}
