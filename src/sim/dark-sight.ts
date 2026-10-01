/**
 * Seeing in the dark (the sandbox's moonlight): on a night darker than a full
 * moon — `rules.gloom`, 0 by day or under a full moon .. 1 with no moon at
 * all, pushed by the client from the hour and the moonlight (client/sky.ts
 * `gloomAt`, so the sim stays free of skies) — a soldier farther than the
 * dark-sight range (`darkSightRange`: DARK_SIGHT.near on the darkest night,
 * farther as the moon grows) is seen only while it is lit. The rule is the
 * same for everyone: a bot's eyes (sim/bot-senses.ts), a team's sight (the
 * radar: sim/team-sight.ts) and the player's fog of war (client/visibility.ts
 * reads `Soldier.lit`). It does nothing by day, under a full moon (the
 * default), or for eyes that see in the dark (worn equipment whose passive
 * has `darkSight`, switched on: night vision).
 *
 * Lit is judged once a tick, after the world's phases (`stepLight`, from team
 * sight), into `Soldier.lit` — the bots think from it on the next tick, as they
 * think from everything the last tick left:
 * - its own flashlight is on;
 * - it fired within DARK_SIGHT.muzzle s (not through a suppressor: a silenced
 *   gun's small flash shows nothing);
 * - it wears a status that glows (`StatusDef.glows`: burning);
 * - it stands in an area's light (`AreaDef.light` × its strength: a flare, a
 *   fire), a line from it reaching its eyes;
 * - it stands in a lamp's pool (a map prop with a light: PROP_INFO.light's
 *   radius × DARK_SIGHT.lamp; a floodlight inside its cone), a line reaching;
 * - it stands in another living soldier's flashlight beam (DARK_SIGHT.beam:
 *   the client's cone, client/rig/draw.ts FLASHLIGHT), eye to eye.
 * Explosions are not counted (a moment's light); nor are the mounts' guns.
 *
 * Cost: nothing unless the night is dark; then, per soldier, a few distance
 * tests and at most one line per light that reaches it. No randomness, and
 * nothing but `lit` written.
 */
import { angleDiff } from "../core/math";
import * as smath from "../core/smath";
import { AREA } from "./areas/area";
import type { AreaEntity } from "./areas/types";
import { AREAS, ITEMS, STATUSES } from "./content";
import type { SimContext } from "./context";
import type { GameMap } from "./game-map";
import { held } from "./items/inventory";
import { tagsOf } from "./items/modes";
import { clearLine, lineOfSight } from "./los";
import { PROP_INFO, STREET_ARM } from "./map-types";
import { eyeHeight } from "./stance";
import type { SimRules, Soldier } from "./state";
import { LAYER } from "./world/entity";

export const DARK_SIGHT = {
  /** How far (m) an unlit soldier is still made out on the darkest night (gloom 1); gloom g: near / g. */
  near: 5,
  /** The farthest anyone sees (m: client/sight.ts EYE_SIGHT_MAX): a range past it is no rule at all. */
  far: 48,
  /** A shot shows its shooter for this long (s): its muzzle flash. */
  muzzle: 0.1,
  /** A lamp shows a soldier within this share of its light's radius (the bright pool; its edge is too dim). */
  lamp: 0.75,
  /** A floodlight's cone: the cosine of its half-angle (client/systems/map-lights.ts FLOOD_OUTER, 125° across). */
  floodCos: smath.cos((62.5 * Math.PI) / 180),
  /** A floodlight's head: this far (m) out from its pole along its aim (client/systems/map-lights.ts). */
  floodHead: 0.35,
  /** A flashlight's beam: its reach (m) and half-angle (rad) — client/rig/draw.ts FLASHLIGHT's radius and outer cone. */
  beam: { range: 14, half: 0.42 },
  /** Height (m) an area's light is judged from: a flare or a fire burning on the ground. */
  areaZ: 0.5,
} as const;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/**
 * How far (m) an unlit soldier is seen under these rules: DARK_SIGHT.near / gloom; Infinity when that is past the
 * farthest anyone sees (by day, under a full moon, or nearly one) — the rule is then off.
 */
export function darkSightRange(rules: Readonly<Pick<SimRules, "gloom">>): number {
  const g = clamp01(rules.gloom ?? 0);
  return g * DARK_SIGHT.far <= DARK_SIGHT.near ? Number.POSITIVE_INFINITY : DARK_SIGHT.near / g;
}

/** Something `s` wears on lets it see in the dark (`Passive.darkSight`: night vision). */
export function seesInDark(s: Readonly<Pick<Soldier, "items">>): boolean {
  for (const it of s.items) if (it.on && ITEMS.get(it.def).worn?.passive?.darkSight) return true;
  return false;
}

/**
 * `viewer` makes `target` out in the dark, `dx`, `dy` from it: always when the rule is off; else within the dark-sight
 * range, or when the target is lit (`Soldier.lit`, this tick's), or when the viewer sees in the dark. The line of sight
 * and the screen are the caller's.
 */
export function seenInDark(rules: Readonly<SimRules>, viewer: Readonly<Soldier>, target: Readonly<Soldier>, dx: number, dy: number): boolean {
  const range = darkSightRange(rules);
  if (range === Number.POSITIVE_INFINITY || target.lit) return true;
  return dx * dx + dy * dy <= range * range || seesInDark(viewer);
}

/** Each soldier's `lit` for this tick (false for everyone while the rule is off). Called from team sight, before it looks. */
export function stepLight(ctx: SimContext): void {
  const on = darkSightRange(ctx.state.rules) !== Number.POSITIVE_INFINITY;
  const reach = on ? areaLightReach() : 0;
  for (const s of ctx.state.soldiers) s.lit = on && s.alive && litNow(ctx, s, reach);
}

/**
 * `s` shows in the dark now: its own light, a flash, a glow, or a light that reaches it (see the file's comment).
 * `reach`: how far any area's light goes (areaLightReach).
 */
export function litNow(ctx: SimContext, s: Readonly<Soldier>, reach = areaLightReach()): boolean {
  return s.flashlight || muzzleLit(s) || glows(s) || inAreaLight(ctx, s, reach) || inLampLight(ctx.map, s) || inBeam(ctx, s);
}

/** The farthest any area's light reaches (m; 0: no area lights anything). */
export function areaLightReach(): number {
  let r = 0;
  for (const d of AREAS.all) r = Math.max(r, d.light ?? 0);
  return r;
}

/** It fired a moment ago, not through a suppressor. */
function muzzleLit(s: Readonly<Soldier>): boolean {
  if (s.sinceShot >= DARK_SIGHT.muzzle) return false;
  const it = held(s);
  return !it || !tagsOf(ITEMS.get(it.def), it).includes("silenced");
}

/** It wears a status that glows (burning). */
function glows(s: Readonly<Soldier>): boolean {
  for (const inst of s.status) if (inst.amount > 0 && STATUSES.get(inst.id).glows) return true;
  return false;
}

/** The ids a query found (reused). */
const ids: number[] = [];

/** In a flare's or a fire's light (`AreaDef.light` × its strength), a line from it reaching its eyes. */
function inAreaLight(ctx: SimContext, s: Readonly<Soldier>, reach: number): boolean {
  if (reach <= 0) return false;
  for (const id of ctx.world.near(s.x, s.y, reach, LAYER.Area, ids)) {
    const a = ctx.world.get(id);
    if (a?.kind !== AREA.id) continue;
    const light = (AREAS.get((a as AreaEntity).def).light ?? 0) * (a as AreaEntity).strength;
    const dx = s.x - a.x;
    const dy = s.y - a.y;
    if (light <= 0 || dx * dx + dy * dy > light * light) continue;
    if (clearLine(ctx.map, a.x, a.y, DARK_SIGHT.areaZ, s.x, s.y, eyeHeight(s))) return true;
  }
  return false;
}

/** A lamp on the map: where its light hangs, how far its pool shows a soldier, and a floodlight's aim (cone). */
interface Lamp {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly reach: number;
  readonly cone: { readonly x: number; readonly y: number } | null;
}

/** Each map's lamps, found once (the props never move). */
const LAMPS = new WeakMap<GameMap, readonly Lamp[]>();

function lampsOf(map: GameMap): readonly Lamp[] {
  let list = LAMPS.get(map);
  if (list) return list;
  const out: Lamp[] = [];
  for (const p of map.data.props) {
    const light = PROP_INFO[p.kind].light;
    if (!light) continue;
    const street = p.kind === "streetlight";
    const flood = p.kind === "floodlight";
    // Where the light hangs: a street lamp at its arm's end, a floodlight's head out from its pole (whose stem would
    // stop every line from the pole's centre) — as client/systems/map-lights.ts places them.
    const arm = street ? STREET_ARM * p.scale : flood ? DARK_SIGHT.floodHead : 0;
    out.push({
      x: p.x + smath.cos(p.rot) * arm,
      y: p.y + smath.sin(p.rot) * arm,
      z: light.height * (street ? p.scale : 1),
      reach: light.radius * Math.max(p.scale, 0.8) * DARK_SIGHT.lamp,
      cone: flood ? { x: smath.cos(p.rot), y: smath.sin(p.rot) } : null,
    });
  }
  list = out;
  LAMPS.set(map, list);
  return list;
}

function inLampLight(map: GameMap, s: Readonly<Soldier>): boolean {
  for (const l of lampsOf(map)) {
    const dx = s.x - l.x;
    const dy = s.y - l.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > l.reach * l.reach) continue;
    if (l.cone && d2 > 1e-6 && (dx * l.cone.x + dy * l.cone.y) / Math.sqrt(d2) < DARK_SIGHT.floodCos) continue;
    if (clearLine(map, l.x, l.y, l.z, s.x, s.y, eyeHeight(s))) return true;
  }
  return false;
}

/** In another living soldier's flashlight beam, eye to eye (dense smoke swallows it). */
function inBeam(ctx: SimContext, s: Readonly<Soldier>): boolean {
  const { range, half } = DARK_SIGHT.beam;
  for (const o of ctx.state.soldiers) {
    if (o === s || !o.alive || !o.flashlight) continue;
    const dx = s.x - o.x;
    const dy = s.y - o.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > range * range) continue;
    if (d2 > 1e-6 && Math.abs(angleDiff(o.aim, smath.atan2(dy, dx))) > half) continue;
    if (lineOfSight(ctx.map, ctx.world.sightBlockers(), o.x, o.y, s.x, s.y, eyeHeight(o), eyeHeight(s))) return true;
  }
  return false;
}
