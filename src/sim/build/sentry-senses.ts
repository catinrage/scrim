import { control } from "../hooks/control";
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
 * - **sky** — what flies near it: an enemy's projectiles in the air that a round can shoot out of it, and its
 *   bodies in the air (a drone), in a clear line from the gun. Made out from further than it fires (`Quarry.far`:
 *   laid on, not fired at), so its gun is on a rocket by the time the rocket is in reach.
 *
 * A sense writes nothing and draws no dice. APPEND ONLY: a new sense is a member of `SenseDef`, its `find` and one
 * line in SENSES.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { PROJECTILES } from "../content";
import { arcReach } from "../damage/chain";
import { traceLine } from "../hitscan";
import { viewerFoes, type Viewer } from "../perception/viewer";
import { aloft } from "../projectiles/intercept";
import { PROJECTILE } from "../projectiles/projectile";
import { roofBetween } from "../roofs";
import { newTube, shellSpot, tubeOf } from "../seats/shelling";
import type { MountDef } from "../seats/types";
import type { Sighting, Soldier } from "../state";
import { hostile } from "../teams/teams";
import { LAYER } from "../world/entity";
import { kindOf } from "../world/kind-registry";
import type { EyeSense, RadarSense, SenseDef, SenseKind, SentryWork, SkySense } from "./sentry-types";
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
  /** Made out, not yet in reach: its gun is laid on it, its trigger is not pulled. */
  far: boolean;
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

type Find<S extends SenseDef> = (ctx: SimContext, w: Readonly<Watch>, sense: S, on: number, out: Quarry, only?: number) => boolean;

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

const findByEye: Find<EyeSense> = (ctx, w, sense, on, out, only) => {
  const v = eyeOf(ctx, w, sense);
  const dry = eyeRange(ctx, w, sense);
  let best: Soldier | null = null;
  let bestD = Infinity;
  for (const s of viewerFoes(ctx, v, foes)) {
    if (only !== undefined && s.id !== only) continue;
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
  out.far = false;
  return true;
};

// ------------------------------------------------------------------ radar

const side = { id: -1, team: -1 };
const tube = newTube();

const findByRadar: Find<RadarSense> = (ctx, w, sense, on, out, only) => {
  const m = w.e.mounts[w.index];
  if (!m) return false;
  side.id = w.e.owner;
  side.team = w.e.team;
  tubeOf(w.e, w.mount, m.item.ammo, tube);
  let best: Readonly<Sighting> | null = null;
  let bestD = Infinity;
  for (const o of ctx.state.soldiers) {
    if (only !== undefined && o.id !== only) continue;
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
  out.far = false;
  return true;
};

// ------------------------------------------------------------------ sky

const flyer = { id: -1, team: -1 };
const nearby: number[] = [];
/** The best of what flies so far (a scan's scratch). */
const pick = { id: -1, x: 0, y: 0, z: 0, r: 0, far: false, d: 0, mine: false };

/** The line from the gun at (x0, y0, z0) to (x, y, z) is clear: no wall, block or post in it, no roof between. */
function clearTo(ctx: SimContext, x0: number, y0: number, z0: number, x: number, y: number, z: number): boolean {
  const flat = smath.hypot(x - x0, y - y0);
  if (roofBetween(ctx.map, x0, y0, z0, x, y, z)) return false;
  if (flat < 1e-6) return true;
  return traceLine(ctx.map, x0, y0, z0, (x - x0) / flat, (y - y0) / flat, (z - z0) / flat, flat) === null;
}

/** Something that flies at (x, y, z), `r` wide, weighed against the best so far (`on`: what the sentry is on). */
function weigh(ctx: SimContext, w: Readonly<Watch>, sense: SkySense, on: number, id: number, x: number, y: number, z: number, r: number): void {
  const flat = smath.hypot(x - w.x, y - w.y);
  if (flat > sense.watch || z > sense.ceiling * 2) return;
  const z0 = w.mount.at.z;
  if (!clearTo(ctx, w.x, w.y, z0, x, y, z)) return;
  const far = flat > sense.range || z > sense.ceiling;
  const d = smath.hypot(flat, z - z0);
  // What is in reach before what is not; of those, the one it is on, while it still has it; else the nearest.
  const mine = id === on;
  if (pick.id >= 0 && (far !== pick.far ? far : mine !== pick.mine ? !mine : d >= pick.d)) return;
  pick.id = id;
  pick.x = x;
  pick.y = y;
  pick.z = z;
  pick.r = r;
  pick.far = far;
  pick.d = d;
  pick.mine = mine;
}

const findInSky: Find<SkySense> = (ctx, w, sense, on, out, only) => {
  const st = ctx.state;
  side.id = w.e.owner;
  side.team = w.e.team;
  pick.id = -1;
  // What was launched and flies: an enemy's, of a kind a round can shoot out of the air.
  for (const p of ctx.world.all(PROJECTILE)) {
    if (only !== undefined && p.id !== only) continue;
    const def = PROJECTILES.get(p.def);
    if (!def.intercept || !aloft(ctx, p)) continue;
    flyer.id = p.owner;
    flyer.team = p.team;
    if (hostile(st, side, flyer)) weigh(ctx, w, sense, on, p.id, p.x, p.y, p.z + def.radius, def.radius);
  }
  // Bodies in the air that take blows (a drone flying): an enemy's.
  for (const id of ctx.world.near(w.x, w.y, sense.watch, LAYER.Body, nearby)) {
    if (only !== undefined && id !== only) continue;
    const e = ctx.world.get(id);
    if (!e || e.id === w.e.id) continue;
    const kind = kindOf(e);
    const shape = kind.damage ? kind.body?.(e) : null;
    if (!shape || shape.shape !== "circle" || shape.z0 < sense.floor) continue;
    flyer.id = e.owner;
    flyer.team = e.team;
    if (hostile(st, side, flyer)) weigh(ctx, w, sense, on, e.id, e.x, e.y, (shape.z0 + shape.z1) / 2, shape.r);
  }
  if (pick.id < 0) return false;
  out.id = pick.id;
  out.x = pick.x;
  out.y = pick.y;
  out.z = pick.z;
  out.r = pick.r;
  out.far = pick.far;
  return true;
};

// ------------------------------------------------------------------ the registry

const SENSES: { readonly [K in SenseKind]: Find<Extract<SenseDef, { kind: K }>> } = {
  eye: findByEye,
  radar: findByRadar,
  sky: findInSky,
};

/**
 * What sentry `w` has to fire at now, into `out`: the target it is on (`on`: its id, -1 none) while its sense still
 * has it, else the best of what there is. False: nothing.
 */
export function sense(ctx: SimContext, w: Readonly<Watch>, on: number, out: Quarry): boolean {
  const def = w.work.sense;
  const find = SENSES[def.kind] as Find<SenseDef>;
  if (!find(ctx, w, def, on, out)) return false;
  if (!ctx.hooks.targetSelect.size) return true;
  const p = control(ctx, "targetSelect", { entityId: w.e.id, targetId: out.id });
  return !!p && p.targetId >= 0 && (p.targetId === out.id || find(ctx, w, def, on, out, p.targetId));
}

/** Whether a kind of sense has its `find` (the content tests check every sentry's). */
export const hasSense = (kind: string): boolean => Object.hasOwn(SENSES, kind);
