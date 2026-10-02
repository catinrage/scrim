/**
 * SENSES (sim/build/sentry-types.ts `SenseDef`): what a sentry looks with, by the `kind` its definition names — as
 * WORKS has a mechanic a kind. A sense answers one question a tick, for the brain (sim/build/sentry-brain.ts): what
 * is there to fire at now — the target it is on, while it still has it, else the best of what there is.
 *
 * - **eye** — the perception service's viewer (sim/perception/viewer.ts), at the gun's pivot, facing where the
 *   building faces, covering the gun's arc: the foes it sees by the soldiers' rules, the nearest. Smoke, darkness,
 *   weather and walls blind it as they blind a player; rain may shorten its reach (`SentryWork.rain`: none under a
 *   roof); across wet ground it may reach further (`EyeSense.wet`, a current's reach: sim/damage/chain.ts).
 *
 * - **radar** — the team's sightings (sim/team-sight.ts): the enemies its side has spotted, where the radar has
 *   them, that its gun — a tube — may shell (sim/seats/shelling.ts: in reach, not under a roof, clear of its own
 *   side), the nearest. All round: its arc is its gun's to turn through, not its sense's.
 *
 * A sense writes nothing and draws no dice. APPEND ONLY: a new sense is a member of `SenseDef`, its `find` and one
 * line in SENSES.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { arcReach } from "../damage/chain";
import { viewerFoes, type Viewer } from "../perception/viewer";
import { newTube, shellSpot, tubeOf } from "../seats/shelling";
import type { MountDef } from "../seats/types";
import type { Sighting, Soldier } from "../state";
import type { EyeSense, RadarSense, SenseDef, SenseKind, SentryWork } from "./sentry-types";
import type { BuildingEntity } from "./types";

/**
 * What a sentry is after: who or what (its id), where its gun is laid — the point on the floor plan and the height
 * (null: chest to chest, as every round flies) —, and how wide it is across the line (m: the gun is laid once it
 * points inside that).
 */
export interface Quarry {
  id: number;
  x: number;
  y: number;
  z: number | null;
  r: number;
}

/** A sentry as its sense sees it: the building, its gun (the mount, its index among the building's, where it pivots) and what its modules gave it. */
export interface Watch {
  e: BuildingEntity;
  work: SentryWork;
  mount: MountDef;
  index: number;
  x: number;
  y: number;
  /** A module lets its eye see heat. */
  thermal: boolean;
}

type Find<S extends SenseDef> = (ctx: SimContext, w: Readonly<Watch>, sense: S, on: number, out: Quarry) => boolean;

// ------------------------------------------------------------------ eye

type Eye = { -readonly [K in keyof Viewer]: Viewer[K] };
const eye: Eye = { x: 0, y: 0, z: 0, facing: 0, arc: 0, range: 0, owner: -1, team: -1, thermal: false, night: false };
const foes: Soldier[] = [];

/** The share of a sentry's range the rain leaves it now (1: dry, under a roof, or a sentry rain does nothing to). */
export function rainLeft(ctx: Pick<SimContext, "state" | "map">, w: Readonly<Pick<Watch, "x" | "y" | "work">>): number {
  const share = w.work.rain ?? 0;
  if (share <= 0 || ctx.map.isCovered(Math.floor(w.x), Math.floor(w.y))) return 1;
  return 1 - share * Math.min(1, Math.max(0, ctx.state.rules.rain));
}

/** How far a sentry's eye reaches now, dry ground under it (m): its range, less what the rain takes. */
export const eyeRange = (ctx: Pick<SimContext, "state" | "map">, w: Readonly<Pick<Watch, "x" | "y" | "work">>, sense: EyeSense): number => sense.range * rainLeft(ctx, w);

/** The eye of sentry `w` now, as the perception service takes it (the one scratch viewer: read it at once). */
export function eyeOf(ctx: Pick<SimContext, "state" | "map">, w: Readonly<Watch>, sense: EyeSense): Readonly<Viewer> {
  const dry = eyeRange(ctx, w, sense);
  eye.x = w.x;
  eye.y = w.y;
  eye.z = sense.z;
  eye.facing = w.e.angle;
  eye.arc = w.mount.arc;
  // (Across wet ground it reaches further: seen as far as that, then held to what the ground between carries.)
  eye.range = sense.wet !== undefined ? dry * Math.max(1, sense.wet) : dry;
  eye.owner = w.e.owner;
  eye.team = w.e.team;
  eye.thermal = sense.thermal === true || w.thermal;
  eye.night = sense.night === true;
  return eye;
}

const findByEye: Find<EyeSense> = (ctx, w, sense, on, out) => {
  const v = eyeOf(ctx, w, sense);
  const dry = eyeRange(ctx, w, sense);
  let best: Soldier | null = null;
  let bestD = Infinity;
  for (const s of viewerFoes(ctx, v, foes)) {
    const d = smath.hypot(s.x - w.x, s.y - w.y);
    if (sense.wet !== undefined && d - s.radius > arcReach(ctx, { range: dry, wet: sense.wet }, w.x, w.y, s.x, s.y).reach) continue;
    // The one it is on, while it still sees it; else the nearest.
    if (s.id === on) {
      best = s;
      break;
    }
    if (d < bestD) {
      best = s;
      bestD = d;
    }
  }
  if (!best) return false;
  out.id = best.id;
  out.x = best.x;
  out.y = best.y;
  out.z = null;
  out.r = best.radius;
  return true;
};

// ------------------------------------------------------------------ radar

const side = { id: -1, team: -1 };
const tube = newTube();

const findByRadar: Find<RadarSense> = (ctx, w, sense, on, out) => {
  const m = w.e.mounts[w.index];
  if (!m) return false;
  side.id = w.e.owner;
  side.team = w.e.team;
  tubeOf(w.e, w.mount, m.item.ammo, tube);
  let best: Readonly<Sighting> | null = null;
  let bestD = Infinity;
  for (const o of ctx.state.soldiers) {
    const seen = shellSpot(ctx, side, tube, o, sense.memory);
    if (!seen) continue;
    // The one it is on, while the radar still has it; else the nearest.
    if (o.id === on) {
      best = seen;
      break;
    }
    const d = smath.hypot(seen.x - tube.x, seen.y - tube.y);
    if (d < bestD) {
      best = seen;
      bestD = d;
    }
  }
  if (!best) return false;
  // Where the radar has it (a mark may be a moment old): the floor there — a shell comes down on a point.
  out.id = best.id;
  out.x = best.x;
  out.y = best.y;
  out.z = null;
  out.r = 0;
  return true;
};

// ------------------------------------------------------------------ the registry

const SENSES: { readonly [K in SenseKind]: Find<Extract<SenseDef, { kind: K }>> } = {
  eye: findByEye,
  radar: findByRadar,
};

/**
 * What sentry `w` has to fire at now, into `out`: the target it is on (`on`: its id, -1 none) while its sense still
 * has it, else the best of what there is. False: nothing.
 */
export function sense(ctx: SimContext, w: Readonly<Watch>, on: number, out: Quarry): boolean {
  const def = w.work.sense;
  return (SENSES[def.kind] as Find<SenseDef>)(ctx, w, def, on, out);
}

/** Whether a kind of sense has its `find` (the content tests check every sentry's). */
export const hasSense = (kind: string): boolean => Object.hasOwn(SENSES, kind);
