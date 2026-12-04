import { visible } from "../hooks/control-visibility";
/**
 * Who sees what: the one rule (docs/plan M2.1; principle 3 "one rule, one implementation"), built from the pieces
 * that were asked for separately by the bots, the teams' sight, the gunners and the pings.
 *
 * A soldier **sees another** (`canSee`) when all of this holds:
 * - both are alive, and the viewer is not blinded past the limit;
 * - the other is on its **screen** (sim/perception/view.ts: the rules' view round it, leaned along its aim, shrunk
 *   by a whiteout);
 * - within the **weather's visibility** (sim/weather.ts: mist, rain and snow shorten it for everyone alike);
 * - made out in the **dark** (sim/dark-sight.ts: on a dark night, past the dark-sight range, only a `lit` soldier —
 *   unless the viewer wears night vision or thermal goggles, on);
 * - not hidden by its **veil** (sim/veil.ts: a veiled body is made out only close by — the stealth modifier);
 * - the **line between their eyes** is clear (sim/los.ts: the 2.5D line rule, each eye at its stance's height — over
 *   crates, sandbags and low walls, never through walls, tall blocks or thin posts) and no **dense smoke** hides
 *   one from the other (its carved holes let sight through) — smoke hides nothing from eyes that see **heat**
 *   (sim/thermal-sight.ts);
 * - or all of that through a linked pair of **portals** (sim/portals/sight.ts: the entry's window on its screen).
 *
 * With **fog of war off**, the screen and whiteout still bound a soldier's perception, but weather, darkness,
 * veils, walls and smoke hide nothing, as in the player's unobscured view (player.ts `all`). Physical lines
 * (`eyeToEye`, shot-line.ts) keep their ordinary collision rules.
 *
 * It sees **a point** (`canSeePoint`) by the same screen, weather and smoke, from its eye to the point at its own
 * height — the floor just behind a low wall is in its shadow. A point up in the sky (at or over the roofs' height: a
 * drone) is seen by the sky's rule (sim/drone/sky.ts): what sees down sees up — no **roof** over the viewer, no palm's
 * **canopy** across the line, no dense smoke round its foot — and as far as it truly is (its height counts). The dark
 * rule is the soldiers' (`lit`): a point has none.
 *
 * What the service does not decide is whom to look at: a bot's field of view, the spawn guard, friend or foe and
 * the nearest-first choice are the bot's (sim/bot-senses.ts); what a team keeps of a sighting is team sight's
 * (sim/team-sight.ts). Both ask the parts here in their own order — the cheap half first (`makesOut`), the line last
 * (`eyeToEye`) — inside a look (sim/perception/look.ts), so a pair's line is traced once.
 *
 * Pure questions: nothing is written but the look's cache, no randomness is drawn.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { seenInDark } from "../dark-sight";
import { skyClear } from "../drone/sky";
import { lineOfSight } from "../los";
import { COVERED_ROOF_HEIGHT } from "../map-types";
import { bodyThrough, spotX, spotY } from "../portals/sight";
import { links, type Link } from "../portals/transit";
import { eyeHeight } from "../stance";
import type { SimRules, SimState, SmokeCloud } from "../state";
import { NO_SMOKE } from "../thermal-sight";
import { veiledFrom } from "../veil";
import { withinVisibility } from "../weather";
import { lineBlockers } from "../world/blockers";
import { eyeLine, eyeOf, heatOf, onScreen, type Eye } from "./look";
import type { KnownSoldier } from "../known";

/**
 * `target` is in the view of `eye` (`viewer`'s): on its screen as its whiteout leaves it, within the weather's
 * visibility, made out in the dark (fog off: on its screen alone). Everything but the line, which costs the most
 * and is asked last.
 */
export function makesOut(rules: Readonly<SimRules>, eye: Readonly<Eye>, viewer: Readonly<KnownSoldier>, target: Readonly<KnownSoldier>): boolean {
  if (eye.scale <= 0 || !onScreen(eye, target.x, target.y)) return false;
  if (!rules.fogOfWar) return true;
  const dx = target.x - viewer.x;
  const dy = target.y - viewer.y;
  return withinVisibility(rules, dx, dy) && seenInDark(rules, viewer, target, dx, dy) && !veiledFrom(target, dx, dy);
}

/** The line between their eyes is clear to `viewer`'s: no wall, tall block or thin post — nor dense smoke, unless its eyes see heat. */
export function eyeToEye(ctx: SimContext, eye: Eye, viewer: Readonly<KnownSoldier>, target: Readonly<KnownSoldier>): boolean {
  return eyeLine(ctx, viewer, target, !heatOf(ctx, eye, viewer));
}

/** Nothing obscures an on-screen target with fog off; otherwise the physical eye-to-eye line decides. */
export function sightClear(ctx: SimContext, eye: Eye, viewer: Readonly<KnownSoldier>, target: Readonly<KnownSoldier>): boolean {
  return !ctx.state.rules.fogOfWar || eyeToEye(ctx, eye, viewer, target);
}

/** `viewer` (its eyes: `eye`) sees `target` straight: in its view, eye to eye. */
export function seesDirect(ctx: SimContext, eye: Eye, viewer: Readonly<KnownSoldier>, target: Readonly<KnownSoldier>): boolean {
  return makesOut(ctx.state.rules, eye, viewer, target) && sightClear(ctx, eye, viewer, target);
}

/** The smoke `viewer`'s own lines cross: the world's sight blockers — none for eyes that see heat. */
const smokesFor = (ctx: SimContext, eye: Eye, viewer: Readonly<KnownSoldier>): readonly SmokeCloud[] => (heatOf(ctx, eye, viewer) ? NO_SMOKE : ctx.world.sightBlockers());

/**
 * The linked pair of portals `viewer` sees `target` through (the first, in order; null: none): the entry's window on
 * its screen and within the weather's visibility, the target inside the exit's window and seen from it eye to eye,
 * made out in the dark from the entry (sim/portals/sight.ts).
 */
export function seesThrough(ctx: SimContext, eye: Eye, viewer: Readonly<KnownSoldier>, target: Readonly<KnownSoldier>): Link | null {
  const pairs = links(ctx.world);
  if (pairs.length === 0 || eye.scale <= 0) return null;
  const l = bodyThrough(ctx.map, smokesFor(ctx, eye, viewer), pairs, viewer.x, viewer.y, eye.z, target.x, target.y, eyeHeight(target), eye, eye.scale);
  if (!l) return null;
  const rules = ctx.state.rules;
  const dx = spotX(l.from) - viewer.x;
  const dy = spotY(l.from) - viewer.y;
  // (A veiled body is made out no further through a window than straight: from the viewer to it, as the crow flies.)
  return withinVisibility(rules, dx, dy) && seenInDark(rules, viewer, target, dx, dy) && !veiledFrom(target, target.x - viewer.x, target.y - viewer.y) ? l : null;
}

/** Soldier `viewer` sees soldier `target` now: the whole rule (see the file's comment), straight or through portals. */
export function canSee(ctx: SimContext, viewer: Readonly<KnownSoldier>, target: Readonly<KnownSoldier>): boolean {
  if (!viewer.alive || !target.alive) return false;
  const eye = eyeOf(ctx, viewer);
  return visible(ctx, viewer.id, target.id, seesDirect(ctx, eye, viewer, target) || seesThrough(ctx, eye, viewer, target) !== null);
}

/**
 * Soldier `viewer` sees the point (x, y), `z` above the floor (the floor itself by default): on its screen, within
 * the weather's visibility, the line from its eye clear — up in the sky (a drone), by the sky's rule.
 */
export function canSeePoint(ctx: SimContext, viewer: Readonly<KnownSoldier>, x: number, y: number, z = 0): boolean {
  if (!viewer.alive) return false;
  const eye = eyeOf(ctx, viewer);
  if (eye.scale <= 0) return false;
  const rules = ctx.state.rules;
  if (!rules.fogOfWar) return onScreen(eye, x, y);
  const dx = x - viewer.x;
  const dy = y - viewer.y;
  const smokes = smokesFor(ctx, eye, viewer);
  if (z >= COVERED_ROOF_HEIGHT) {
    // In the sky: as far as it truly is, and seen up to as it sees down — no roof over the viewer, no crown in the way.
    return onScreen(eye, x, y) && withinVisibility(rules, smath.hypot(dx, dy), z - eye.z) && skyClear(ctx.map, smokes, x, y, z, viewer.x, viewer.y, eye.z);
  }
  if (onScreen(eye, x, y) && withinVisibility(rules, dx, dy) && lineOfSight(ctx.map, smokes, viewer.x, viewer.y, x, y, eye.z, z, lineBlockers(ctx.world, { skip: viewer.seat, ignoreEnd: true }))) return true;
  const pairs = links(ctx.world);
  if (pairs.length === 0) return false;
  const l = bodyThrough(ctx.map, smokes, pairs, viewer.x, viewer.y, eye.z, x, y, z, eye, eye.scale);
  return l !== null && withinVisibility(rules, spotX(l.from) - viewer.x, spotY(l.from) - viewer.y);
}

/**
 * Soldier `a` has `b` in view: on its screen (shrunk by a whiteout), within the weather's visibility, made out in the
 * dark — `makesOut` for a caller with the state alone. The line of sight is the caller's.
 */
export const inView = (state: Readonly<SimState>, a: Readonly<KnownSoldier>, b: Readonly<KnownSoldier>): boolean => makesOut(state.rules, eyeOf({ state }, a), a, b);
