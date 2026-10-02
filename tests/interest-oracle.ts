/**
 * Who sees what, by the rule's statement (not a test file itself): what a player may know, worked out from the
 * line primitives alone — `lineOfSight`, `skyClear`, the portals' windows, a veil's reach, a sound's — beside the
 * filter that a server uses (sim/interest/), so a test can hold the one against the other tick by tick.
 *
 * - `eyesSee(sim, me, s)`: the player who is `me` sees soldier `s` with its own eyes — the exact rule.
 * - `knows(sim, me, ear, s)`: it knows `s`'s body: its own, a friend's, its eyes', its team's, its ears'.
 * - `maySee(sim, me, x, y, r)`: could it see anything at all within `r` m of (x, y)? A generous answer — smoke and the
 *   dark hide nothing from it, any height counts — so what it denies is surely unseen: a change that reaches a player
 *   where even this says no is a leak.
 */
import { darkSightRange, seesInDark } from "../src/sim/dark-sight";
import { skyClear } from "../src/sim/drone/sky";
import { bodyHum } from "../src/sim/interest";
import { lineOfSight } from "../src/sim/los";
import { sightReach } from "../src/sim/perception/player";
import { flownBy, playerScreen } from "../src/sim/perception/screen";
import { heardThrough } from "../src/sim/portals/hearing";
import { inWindow, peekX, peekY, seesWindow, spotX, spotY } from "../src/sim/portals/sight";
import { links } from "../src/sim/portals/transit";
import type { Sim } from "../src/sim/sim";
import { eyeAt, eyeHeight } from "../src/sim/stance";
import type { SmokeCloud, Soldier } from "../src/sim/state";
import { sightingOf } from "../src/sim/team-sight";
import { friendly, sharesSight } from "../src/sim/teams/teams";
import { seesHeat } from "../src/sim/thermal-sight";
import { EYE_HEIGHT } from "../src/sim/types";
import { veiledFrom } from "../src/sim/veil";

const NO_SMOKE: readonly SmokeCloud[] = [];

interface Eye {
  x: number;
  y: number;
  z: number;
  sky: boolean;
  heat: boolean;
  dark: number;
}

/** Where the player who is `me` looks from: the drone it flies, else its soldier — dead, from where it fell, as it stood. */
function eyeOf(sim: Sim, me: Readonly<Soldier>): Eye {
  const flown = flownBy(sim, me);
  if (flown) return { x: flown.x, y: flown.y, z: flown.z, sky: true, heat: (flown as { thermal?: boolean }).thermal === true, dark: Infinity };
  return { x: me.x, y: me.y, z: me.alive ? eyeHeight(me) : eyeAt(0), sky: false, heat: me.alive && seesHeat(me), dark: me.alive && seesInDark(me) ? Infinity : darkSightRange(sim.rules) };
}

const onScreen = (s: { x: number; y: number; halfWidth: number; halfHeight: number }, x: number, y: number, pad = 0): boolean => Math.abs(x - s.x) <= s.halfWidth + pad && Math.abs(y - s.y) <= s.halfHeight + pad;

/** The player who is `me` sees soldier `s` with its own eyes (the fog of war lifted for nobody: ask `lifted` first). */
export function eyesSee(sim: Sim, me: Readonly<Soldier>, s: Readonly<Soldier>): boolean {
  if (s.hidden) return false;
  const eye = eyeOf(sim, me);
  // A veil: a living body past its veil's reach of the eye is not made out, straight or through a window.
  if (s.alive && veiledFrom(s, s.x - eye.x, s.y - eye.y)) return false;
  const screen = playerScreen(sim, me);
  const sight = sightReach(sim.rules);
  const smokes = eye.heat ? NO_SMOKE : sim.world.sightBlockers();
  const z = s.alive ? eyeHeight(s) : EYE_HEIGHT;
  const d = Math.hypot(s.x - eye.x, s.y - eye.y);
  // The dark hides a living body that is not lit, past the range the eye makes one out at.
  const shown = !s.alive || s.lit || eye.dark === Infinity;
  if (onScreen(screen, s.x, s.y) && d <= sight) {
    if (eye.sky) {
      if (z >= eye.z || skyClear(sim.map, smokes, eye.x, eye.y, eye.z, s.x, s.y, z)) return true;
    } else if ((shown || d <= eye.dark) && lineOfSight(sim.map, smokes, eye.x, eye.y, s.x, s.y, eye.z, z)) return true;
  }
  if (eye.sky) return false;
  // Through a linked pair of portals: the near window on its screen and in its line, the body in the far one's.
  for (const l of links(sim.world)) {
    if (!inWindow(l.to, s.x, s.y)) continue;
    const sx = spotX(l.from);
    const sy = spotY(l.from);
    if (!onScreen(screen, sx, sy) || !seesWindow(sim.map, smokes, l.from, eye.x, eye.y, eye.z, sight)) continue;
    if (!lineOfSight(sim.map, smokes, peekX(l.to), peekY(l.to), s.x, s.y, EYE_HEIGHT, z)) continue;
    if (shown || Math.hypot(sx - eye.x, sy - eye.y) <= eye.dark) return true;
  }
  return false;
}

/** Nothing is hidden from the player who is `me` (undefined: a spectator): the match's rule is off. */
export const lifted = (sim: Sim, me: Readonly<Soldier> | undefined): boolean => !me || !sim.rules.fogOfWar;

/** The player who is `me` is in earshot of a thing at (x, y) that sounds `reach` m far all along (a loop: straight, walls or not). */
export const hums = (me: Readonly<Soldier>, x: number, y: number, reach: number): boolean => reach > 0 && Math.hypot(x - me.x, y - me.y) <= reach;

const through = { x: 0, y: 0 };

/**
 * The player who is `me` is in earshot of a sound at (x, y), `z` up, that carries `reach` m: straight — the audio
 * muffles through walls, it loses no sound to them — or by the way through a linked pair of portals.
 */
export function hears(sim: Sim, me: Readonly<Soldier>, x: number, y: number, z: number, reach: number): boolean {
  if (hums(me, x, y, reach)) return true;
  return reach > 0 && heardThrough(sim.map, links(sim.world), me.x, me.y, x, y, Math.max(0.5, z), through) && Math.hypot(through.x - me.x, through.y - me.y) <= reach;
}

/** How the player who is `me` knows soldier `s`'s body: "" for not at all. */
export function knows(sim: Sim, me: Readonly<Soldier> | undefined, s: Readonly<Soldier>): "" | "own" | "friend" | "open" | "team" | "eyes" | "ears" {
  if (!me) return "own";
  if (s.id === me.id) return "own";
  if (friendly(sim.state, me, s)) return "friend";
  if (lifted(sim, me)) return "open";
  if (sharesSight(sim.state, me.team) && sightingOf(sim.state, me.team, s.id)?.seen === true) return "team";
  if (eyesSee(sim, me, s)) return "eyes";
  return !s.hidden && hums(me, s.x, s.y, bodyHum(s)) ? "ears" : "";
}

const HEIGHTS = [0.1, 1, 1.6, 2] as const;

/**
 * Could the player who is `me` see anything within `r` m of (x, y)? Generous (see the file's comment): a grid of
 * points round it at several heights, any one in a clear line of the eye, smoke and the dark aside.
 */
export function maySee(sim: Sim, me: Readonly<Soldier> | undefined, x: number, y: number, r = 0): boolean {
  if (!me || lifted(sim, me)) return true;
  const eye = eyeOf(sim, me);
  const screen = playerScreen(sim, me);
  const reach = Math.max(r, 0.5);
  const sight = sightReach(sim.rules) + reach;
  const pairs = eye.sky ? [] : links(sim.world);
  for (let dx = -reach; dx <= reach; dx += 0.5) {
    for (let dy = -reach; dy <= reach; dy += 0.5) {
      const px = x + dx;
      const py = y + dy;
      for (const z of HEIGHTS) {
        if (onScreen(screen, px, py, 0.5) && Math.hypot(px - eye.x, py - eye.y) <= sight) {
          if (eye.sky ? z >= eye.z || skyClear(sim.map, NO_SMOKE, eye.x, eye.y, eye.z, px, py, z) : lineOfSight(sim.map, NO_SMOKE, eye.x, eye.y, px, py, eye.z, z)) return true;
        }
        for (const l of pairs) {
          if (inWindow(l.to, px, py) && seesWindow(sim.map, NO_SMOKE, l.from, eye.x, eye.y, eye.z, sight) && lineOfSight(sim.map, NO_SMOKE, peekX(l.to), peekY(l.to), px, py, EYE_HEIGHT, z)) return true;
        }
      }
    }
  }
  return false;
}
