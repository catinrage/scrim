/**
 * Who sees what, by the rule's statement (not a test file itself): what a player may know, worked out from the
 * line primitives alone — `lineOfSight`, `skyClear`, the portals' windows, a veil's reach, a sound's — beside the
 * filter that a server uses (sim/interest/), so a test can hold the one against the other tick by tick.
 *
 * - `eyesSee(sim, me, s)`: the player who is `me` sees soldier `s` with its own eyes — the exact rule.
 * - `knows(sim, me, s)`: it knows `s`'s body: its own, a friend's, its eyes', its team's, its ears', or by its light.
 * - `maySee(sim, me, x, y, r)`: could it see anything at all within `r` m of (x, y)? A generous answer — smoke and the
 *   dark hide nothing from it, any height counts — so what it denies is surely unseen: a change that reaches a player
 *   where even this says no is a leak.
 */
import { darkSightRange, seesInDark } from "../src/sim/dark-sight";
import { skyClear } from "../src/sim/drone/sky";
import { bodyHum } from "../src/sim/interest";
import * as smath from "../src/core/smath";
import { STATUSES } from "../src/sim/content";
import { clearLine, lineOfSight } from "../src/sim/los";
import { sightReach } from "../src/sim/perception/player";
import { flownBy, playerScreen } from "../src/sim/perception/screen";
import { lampBeam, lampBeam0, shiningLamp } from "../src/sim/lamp";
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

/** A flash has the player's screen white (the `blinded` status at 0.95 or more: the client draws that share of white): it sees nothing. */
export const whitedOut = (me: Readonly<Soldier>): boolean => me.status.some((st) => st.id === "blinded" && st.amount >= 0.95);

const onScreen = (s: { x: number; y: number; halfWidth: number; halfHeight: number }, x: number, y: number, pad = 0): boolean => Math.abs(x - s.x) <= s.halfWidth + pad && Math.abs(y - s.y) <= s.halfHeight + pad;

/**
 * The player who is `me` sees soldier `s` with its own eyes (the fog of war lifted for nobody: ask `lifted` first).
 * A living one where it stands; one lying dead where it lies: where it stood, or 1 m or 2 m along the blow that
 * felled it.
 */
export function eyesSee(sim: Sim, me: Readonly<Soldier>, s: Readonly<Soldier>): boolean {
  const f = s.alive ? null : s.fell;
  if (!f || f.life !== s.deaths) return bodySeenAt(sim, me, s, s.x, s.y);
  return [0, 1, 2].some((d) => bodySeenAt(sim, me, s, s.x + smath.cos(f.angle) * d, s.y + smath.sin(f.angle) * d));
}

/** The player who is `me` sees soldier `s`'s body were it at (x, y). */
function bodySeenAt(sim: Sim, me: Readonly<Soldier>, s: Readonly<Soldier>, x: number, y: number): boolean {
  if (s.hidden || whitedOut(me)) return false;
  const eye = eyeOf(sim, me);
  // A veil: a living body past its veil's reach of the eye is not made out, straight or through a window.
  if (s.alive && veiledFrom(s, x - eye.x, y - eye.y)) return false;
  const screen = playerScreen(sim, me);
  const sight = sightReach(sim.rules);
  const smokes = eye.heat ? NO_SMOKE : sim.world.sightBlockers();
  const z = s.alive ? eyeHeight(s) : EYE_HEIGHT;
  const d = Math.hypot(x - eye.x, y - eye.y);
  // The dark hides a living body that is not lit, past the range the eye makes one out at.
  const shown = !s.alive || s.lit || eye.dark === Infinity;
  if (onScreen(screen, x, y) && d <= sight) {
    if (eye.sky) {
      if (z >= eye.z || skyClear(sim.map, smokes, eye.x, eye.y, eye.z, x, y, z)) return true;
    } else if ((shown || d <= eye.dark) && lineOfSight(sim.map, smokes, eye.x, eye.y, x, y, eye.z, z)) return true;
  }
  if (eye.sky) return false;
  // Through a linked pair of portals: the near window on its screen and in its line, the body in the far one's.
  for (const l of links(sim.world)) {
    if (!inWindow(l.to, x, y)) continue;
    const sx = spotX(l.from);
    const sy = spotY(l.from);
    if (!onScreen(screen, sx, sy) || !seesWindow(sim.map, smokes, l.from, eye.x, eye.y, eye.z, sight)) continue;
    if (!lineOfSight(sim.map, smokes, peekX(l.to), peekY(l.to), x, y, EYE_HEIGHT, z)) continue;
    if (shown || Math.hypot(sx - eye.x, sy - eye.y) <= eye.dark) return true;
  }
  return false;
}

/** The player who is `me` sees the point (x, y), `z` up, with its own eyes: on its screen, within sight, the line clear — or through a pair of portals. */
export function pointSeen(sim: Sim, me: Readonly<Soldier>, x: number, y: number, z: number): boolean {
  if (whitedOut(me)) return false;
  const eye = eyeOf(sim, me);
  const screen = playerScreen(sim, me);
  const sight = sightReach(sim.rules);
  const smokes = eye.heat ? NO_SMOKE : sim.world.sightBlockers();
  if (onScreen(screen, x, y) && Math.hypot(x - eye.x, y - eye.y) <= sight) {
    if (eye.sky ? z >= eye.z || skyClear(sim.map, smokes, eye.x, eye.y, eye.z, x, y, z) : lineOfSight(sim.map, smokes, eye.x, eye.y, x, y, eye.z, z)) return true;
  }
  if (eye.sky) return false;
  for (const l of links(sim.world)) {
    if (!inWindow(l.to, x, y)) continue;
    if (!onScreen(screen, spotX(l.from), spotY(l.from)) || !seesWindow(sim.map, smokes, l.from, eye.x, eye.y, eye.z, sight)) continue;
    if (lineOfSight(sim.map, smokes, peekX(l.to), peekY(l.to), x, y, EYE_HEIGHT, z)) return true;
  }
  return false;
}

/** (x, y) is on the screen of the player who is `me` — whatever stands between (a flash whole on it: nothing is). */
export function onItsScreen(sim: Sim, me: Readonly<Soldier>, x: number, y: number, pad = 0): boolean {
  return !whitedOut(me) && onScreen(playerScreen(sim, me), x, y, pad);
}

/**
 * The player who is `me` has living soldier `s`'s light before it: a glow or flashlight beam point that has clear
 * line from the light source AND is visible to `me`'s own eyes (`pointSeen` — never through unbroken solid walls).
 */
export function lightSeen(sim: Sim, me: Readonly<Soldier>, s: Readonly<Soldier>): boolean {
  if (!s.alive || s.hidden) return false;
  let glow = 0;
  for (const inst of s.status) if (inst.amount > 0) glow = Math.max(glow, STATUSES.get(inst.id).light ?? 0);
  if (glow > 0 && onItsScreen(sim, me, s.x, s.y, glow)) {
    for (const share of [0.5, 0.95]) {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + share;
        const px = s.x + smath.cos(a) * glow * share;
        const py = s.y + smath.sin(a) * glow * share;
        if (clearLine(sim.map, s.x, s.y, 1, px, py, 0.1) && pointSeen(sim, me, px, py, 0.1)) return true;
      }
    }
  }
  const lamp = shiningLamp(s);
  if (!lamp) return false;
  const b = lampBeam(s, lamp, lampBeam0(), sim.map);
  if (!onItsScreen(sim, me, b.x, b.y, b.range)) return false;
  for (const off of [0, -0.25, 0.25, -0.45, 0.45]) {
    const ux = smath.cos(s.aim + off);
    const uy = smath.sin(s.aim + off);
    for (let d = 2; d <= b.range; d += 2) {
      if (!clearLine(sim.map, b.x, b.y, b.z, b.x + ux * d, b.y + uy * d, 0.1)) {
        const hx = b.x + ux * (d - 1);
        const hy = b.y + uy * (d - 1);
        if (clearLine(sim.map, b.x, b.y, b.z, hx, hy, 1) && pointSeen(sim, me, hx, hy, 1)) return true;
        break;
      }
      if (pointSeen(sim, me, b.x + ux * d, b.y + uy * d, 0.1)) return true;
    }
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

/**
 * How the player who is `me` knows soldier `s`'s body: "" for not at all; its own, a friend's, everyone's (the fog
 * lifted), its eyes'; else every other way it is known, joined — "team" (its team sees it: the radar), "ears", "light"
 * (as "team+ears").
 */
export function knows(sim: Sim, me: Readonly<Soldier> | undefined, s: Readonly<Soldier>): string {
  if (!me) return "own";
  if (s.id === me.id) return "own";
  if (friendly(sim.state, me, s)) return "friend";
  if (lifted(sim, me)) return "open";
  if (eyesSee(sim, me, s)) return "eyes";
  const ways: string[] = [];
  if (sharesSight(sim.state, me.team) && sightingOf(sim.state, me.team, s.id)?.seen === true) ways.push("team");
  if (!s.hidden && hums(me, s.x, s.y, bodyHum(s))) ways.push("ears");
  if (lightSeen(sim, me, s)) ways.push("light");
  return ways.join("+");
}

/** How a body the player's own eyes do not see is placed when it is heard alone (m: sim/interest/bodies.ts EAR_GRID). */
const EAR_GRID = 2;

/**
 * What a body known only some other way than by the player's eyes (`how`: "team", "ears", "light", joined) is sent
 * of, beside its public fields — the rule as stated (M8b hardening): by team sight where it is and which way it faces
 * (the radar); by its light, the light — where, which way, how low (its stance), that it is on, its deck, what of it
 * glows; by ear, about where (on a 2 m grid), its work, what of it sounds, a barrel spinning in its hands. Every
 * other field: at rest.
 */
export function weakFields(s: Readonly<Soldier>, how: string): Record<string, unknown> {
  const team = how.includes("team");
  const light = how.includes("light");
  const ear = how.includes("ears");
  const out: Record<string, unknown> = { hidden: s.hidden };
  const grid = (v: number): number => Math.round(v / EAR_GRID) * EAR_GRID;
  out.x = team || light ? s.x : grid(s.x);
  out.y = team || light ? s.y : grid(s.y);
  if (team || light) out.aim = s.aim;
  if (light) Object.assign(out, { flashlight: s.flashlight, lift: s.lift, perch: s.perch, crouch: s.crouch });
  if (ear || light) {
    out.status = s.status.filter((inst) => {
      const def = STATUSES.get(inst.id);
      return inst.amount > 0 && ((ear && (def.heard ?? 0) > 0) || (light && ((def.light ?? 0) > 0 || def.glows === true)));
    });
  }
  if (ear) out.busy = s.busy ? { what: s.busy.what, ref: -1, left: 0, total: 0, item: "", hold: 0, speed: 0, hurt: false } : null;
  return out;
}

const HEIGHTS = [0.1, 1, 1.6, 2] as const;

/**
 * Could the player who is `me` see anything within `r` m of (x, y)? Generous (see the file's comment): a grid of
 * points round it at several heights, any one in a clear line of the eye, smoke and the dark aside.
 */
export function maySee(sim: Sim, me: Readonly<Soldier> | undefined, x: number, y: number, r = 0): boolean {
  if (!me || lifted(sim, me)) return true;
  if (whitedOut(me)) return false;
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
