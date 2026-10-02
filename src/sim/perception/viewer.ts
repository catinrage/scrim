/**
 * A viewer that is no soldier (docs/plan/milestones/buildings.md "Fair automated buildings"; plan principle 6:
 * "bots, scripts and players perceive through the same service"): the eye of a thing that watches by itself — a
 * turret, a camera, a tower — as plain numbers: where its eye is and how high, the way it faces and the arc it
 * covers, how far it sees, whose it is, and whether it sees heat or in the dark. It sees by the soldiers' rules
 * (sim/perception/sight.ts), part for part:
 *
 * - its target is alive, and out in the open (one riding inside a hull is nobody's to see);
 * - inside its **arc and range** — a device's screen: what a soldier's view rectangle is to a soldier;
 * - within the **weather's visibility** (sim/weather.ts: mist, rain and snow shorten it for everyone alike);
 * - made out in the **dark** (sim/dark-sight.ts): within the range the light on its target gives it — a few metres
 *   in no light, any range in full light — unless it sees in the dark (`night`); and never through a **veil** past
 *   its reach (sim/veil.ts);
 * - the **line** from its eye to the target's eyes is clear (sim/los.ts: the 2.5D line rule — over low cover, never
 *   through walls, tall blocks or thin posts) and no **dense smoke** hides one from the other — smoke hides nothing
 *   from one that sees **heat** (`thermal`).
 *
 * So what blinds a player blinds it: smoke, darkness, weather, a wall. Not through portals (a soldier's sight is;
 * a device looks straight). A viewer is made by whoever owns the eye, each time it looks (nothing of it is state);
 * pure questions: nothing written, no randomness drawn.
 */
import { angleDiff } from "../../core/math";
import * as smath from "../../core/smath";
import type { SimRead } from "../context";
import { DARK_SIGHT, darkSightRange, sightInLight } from "../dark-sight";
import { clearLine, smokeClear } from "../los";
import { eyeHeight } from "../stance";
import { hostile } from "../teams/teams";
import { veiledFrom } from "../veil";
import { withinVisibility } from "../weather";
import type { KnownSoldier } from "../known";

export interface Viewer {
  /** Where its eye is (m), and how high over the floor. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** The way it faces (rad), and half the arc it covers either side of that (rad; π or more: all round). */
  readonly facing: number;
  readonly arc: number;
  /** How far it sees (m): held to the farthest anyone sees (DARK_SIGHT.far). */
  readonly range: number;
  /** Whose it is — the soldier credited (-1: nobody) and its team: whom it takes for a foe. */
  readonly owner: number;
  readonly team: number;
  /** It sees heat: smoke hides nothing from it (thermal goggles' rule, sim/thermal-sight.ts). Absent: it does not. */
  readonly thermal?: boolean;
  /** It sees in the dark: no dark-sight range limits it (night vision's rule, sim/dark-sight.ts). Absent: it does not. */
  readonly night?: boolean;
}

/** The point (x, y) is inside viewer `v`'s arc and range (its "screen"). */
export function inArc(v: Readonly<Viewer>, x: number, y: number): boolean {
  const dx = x - v.x;
  const dy = y - v.y;
  const range = Math.min(v.range, DARK_SIGHT.far);
  const d2 = dx * dx + dy * dy;
  if (d2 > range * range) return false;
  if (v.arc >= Math.PI || d2 < 1e-12) return true;
  return Math.abs(angleDiff(v.facing, smath.atan2(dy, dx))) <= v.arc;
}

/** Viewer `v` makes `target` out, a line aside: alive and in the open, in its arc and range, within the weather's visibility, shown by the dark. */
export function viewerMakesOut(ctx: Pick<SimRead, "state">, v: Readonly<Viewer>, target: Readonly<KnownSoldier>): boolean {
  if (!target.alive || target.hidden || !inArc(v, target.x, target.y)) return false;
  const rules = ctx.state.rules;
  const dx = target.x - v.x;
  const dy = target.y - v.y;
  if (!withinVisibility(rules, dx, dy)) return false;
  // A veil (sim/veil.ts): a veiled body is made out only close by — by a device's eye as by a soldier's.
  if (veiledFrom(target, dx, dy)) return false;
  // The dark: none to speak of (by day, a full moon), or an eye that sees in it — else as far as the light on it shows it.
  if (v.night === true || darkSightRange(rules) === Number.POSITIVE_INFINITY) return true;
  const dark = sightInLight(target.exposure);
  return dark === Number.POSITIVE_INFINITY || dx * dx + dy * dy <= dark * dark;
}

/** Viewer `v` sees soldier `target` now: the whole rule (see the file's comment). */
export function viewerSees(ctx: SimRead, v: Readonly<Viewer>, target: Readonly<KnownSoldier>): boolean {
  if (!viewerMakesOut(ctx, v, target)) return false;
  if (!clearLine(ctx.map, v.x, v.y, v.z, target.x, target.y, eyeHeight(target))) return false;
  return v.thermal === true || smokeClear(ctx.world.sightBlockers(), v.x, v.y, target.x, target.y);
}

/** Viewer `v` sees the point (x, y), `z` above the floor: in its arc and range, within the weather's visibility, the line from its eye clear. */
export function viewerSeesPoint(ctx: SimRead, v: Readonly<Viewer>, x: number, y: number, z = 0): boolean {
  if (!inArc(v, x, y) || !withinVisibility(ctx.state.rules, x - v.x, y - v.y)) return false;
  if (!clearLine(ctx.map, v.x, v.y, v.z, x, y, z)) return false;
  return v.thermal === true || smokeClear(ctx.world.sightBlockers(), v.x, v.y, x, y);
}

/**
 * The soldiers hostile to viewer `v`'s side that it sees now, in roster order, into `out` (cleared first): what a
 * turret picks its target from, what a camera spots for its team.
 */
export function viewerFoes<C extends SimRead>(ctx: C, v: Readonly<Viewer>, out: C["state"]["soldiers"][number][] = []): C["state"]["soldiers"][number][] {
  out.length = 0;
  const side = { id: v.owner, team: v.team };
  for (const s of ctx.state.soldiers) if (hostile(ctx.state, side, s) && viewerSees(ctx, v, s)) out.push(s);
  return out;
}
