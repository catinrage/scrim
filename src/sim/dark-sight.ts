/**
 * Darkness hides a body (the moonlight): one rule, the same for a bot's eyes (sim/bot-senses.ts), a team's sight
 * (the radar: sim/team-sight.ts), a device's eye (sim/perception/viewer.ts), the player's fog of war
 * (client/visibility.ts) and what a server sends a client (sim/interest/) — they all ask the perception service
 * (sim/perception/), and it asks here.
 *
 * **How lit a body is** (`Soldier.exposure`, 0..1: one number, worked out once a tick for everyone — `stepLight`,
 * after the world's phases, from team sight; the bots think from it on the next tick, as they think from everything
 * the last tick left; a client is sent it with the body): the most of what reaches it —
 * - the **night's own light**: the moon's share at this hour and this moonlight (`moonlit`: 1 − `rules.gloom`,
 *   sim/daylight.ts — all of it by day, nothing on the darkest night);
 * - its **own flashlight** on; a **muzzle's flash**, for DARK_SIGHT.muzzle s after it fired (not through a
 *   suppressor: a silenced gun's small flash shows nothing) — and the flash of whoever fires within
 *   DARK_SIGHT.flash m of it; a status that **glows** (`StatusDef.glows`: burning);
 * - an **area's light** (`AreaDef.light` × its strength: a flare, a fire), a line from it reaching its eyes;
 * - the pool of a **lamp** that burns (a map prop with a light: PROP_INFO.light's radius × DARK_SIGHT.lamp; a
 *   floodlight inside its cone; `state.lamps`, sim/lamps/lamps.ts: one switched off or cut lights nobody), a line
 *   reaching — or of a lamp someone built (a building with a light, warm enough: sim/build/work-light.ts
 *   `builtLamps`), by the same rule, in its own cone;
 * - another living soldier's **flashlight beam** (DARK_SIGHT.beam: the client's cone, client/rig/draw.ts
 *   FLASHLIGHT), eye to eye;
 * - a light that is **carried** (sim/carried-lights.ts: a spirit's orb in flight, or hanging over someone's head).
 * Each of those lights it wholly inside its reach (`Soldier.lit`: it stands in full light) and partly where the
 * light fades out round it (EXPOSURE: a lamp's pool to its edge, a beam's spill, a flash's). 1 for everyone alive
 * while the night's own light is whole — **by day, and under a full moon (the default), nothing is hidden and
 * nothing is judged** —, 0 for the dead. What gives light and is not counted: explosions (a moment's light, an
 * event and not state), the mounts' guns, a vehicle's headlamps and a storm's lightning (the client's own looks).
 *
 * **How far a body is seen** follows from that number alone (`sightInLight`): DARK_SIGHT.near m in no light at all,
 * near / (1 − light) as it grows — 5.9 m under a sliver of moon, 10 m under half a moon, 20 m at three quarters —
 * and as far as by day (no limit: the screen and the weather bound it, as ever) once that passes DARK_SIGHT.far.
 * So shooting shows the shooter for a moment, a torch shows its bearer, a lamp shows who walks under it — and whoever
 * keeps to the dark is seen only by who all but walks into it. Eyes that see in the dark (worn equipment whose
 * passive has `darkSight`, switched on: night vision; a device that says `night`; a drone's camera) are not held to
 * it. Hearing is untouched: the dark hides, it does not silence.
 *
 * **Darkness that swallows light** (an area whose definition `swallows`: sim/areas/swallow.ts) comes before all of
 * it: whoever stands in it is unlit whatever shines on it — its own light too —, with an exposure of 0, by day as by
 * night; and every light above reaches a body only by a line that crosses none of it (`lightLine`). A light that
 * sears burns its own hole through it, and what stands in the hole is in no darkness.
 *
 * `Soldier.exposure` is also Heist's light gem, and what a guard notices a thief by (sim/guards/).
 *
 * Cost: nothing unless the night is dark; then, per soldier, a few distance tests and at most one line per light
 * that reaches it. No randomness, and nothing but `lit` and `exposure` written.
 */
import { angleDiff } from "../core/math";
import * as smath from "../core/smath";
import { AREA } from "./areas/area";
import { anyDark, inDark, lightLine } from "./areas/swallow";
import { carriedEdge, carriedLit, carriedReach } from "./carried-lights";
import type { AreaDef, AreaEntity } from "./areas/types";
import { AREAS, ITEMS, STATUSES } from "./content";
import type { SimContext } from "./context";
import { held } from "./items/inventory";
import { tagsOf } from "./items/modes";
import { FLOOD_HEAD, lampLit, mapLamps } from "./lamps/lamps";
import { builtLamps } from "./build/work-light";
import { eyeLine } from "./perception/look";
import { groundUnder, roofBetween } from "./roofs";
import { eyeHeight } from "./stance";
import type { SimRules } from "./state";
import { LAYER } from "./world/entity";
import type { Known, KnownSoldier, OwnSoldier } from "./known";

export const DARK_SIGHT = {
  /** How far (m) a soldier in no light at all is still made out; in light l: near / (1 − l) (`sightInLight`). */
  near: 5,
  /** The farthest anyone sees (m: client/sight.ts EYE_SIGHT_MAX): a range past it is no rule at all. */
  far: 48,
  /** A shot shows its shooter for this long (s): its muzzle flash. */
  muzzle: 0.1,
  /** A muzzle's flash lights whoever stands within this of its shooter (m: the pool the client draws round it at night). */
  flash: 2.5,
  /** A lamp shows a soldier within this share of its light's radius (the bright pool; its edge is too dim). */
  lamp: 0.75,
  /** A floodlight's cone: the cosine of its half-angle (client/systems/map-lights.ts FLOOD_OUTER, 125° across). */
  floodCos: smath.cos((62.5 * Math.PI) / 180),
  /** A floodlight's head: this far (m) out from its pole along its aim (client/systems/map-lights.ts; sim/lamps/lamps.ts). */
  floodHead: FLOOD_HEAD,
  /** A flashlight's beam: its reach (m) and half-angle (rad) — client/rig/draw.ts FLASHLIGHT's radius and outer cone. */
  beam: { range: 14, half: 0.42 },
  /** Height (m) an area's light is judged from: a flare or a fire burning on the ground. */
  areaZ: 0.5,
} as const;

/** Where light fades out round what makes a soldier `lit`: an unlit soldier there is partly exposed. */
export const EXPOSURE = {
  /** A lamp's light fades from its bright pool (DARK_SIGHT.lamp of its radius) to nothing at this share of its radius. */
  lampEdge: 1.1,
  /** A beam's spill: it fades out over this many radians past its cone, and over this many metres past its reach. */
  beamSpill: 0.16,
  beamFade: 3,
  /** An area's light (a flare, a fire) fades from its radius to nothing at this share of it. */
  areaEdge: 1.3,
  /** A muzzle's flash fades from DARK_SIGHT.flash to nothing at this share of it. */
  flashEdge: 1.6,
} as const;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** How far (m) a body is made out in this much darkness (0: full light .. 1: none): no limit once that is past the farthest anyone sees. */
const sightInDark = (dark: number): number => (dark * DARK_SIGHT.far <= DARK_SIGHT.near ? Number.POSITIVE_INFINITY : DARK_SIGHT.near / dark);

/**
 * How far (m) a body is seen by how lit it is (`Soldier.exposure`, 0..1): DARK_SIGHT.near in no light at all,
 * near / (1 − light) as it grows, and as far as by day (Infinity: no limit of the dark's) once that is past the
 * farthest anyone sees — at about nine tenths of full light.
 */
export const sightInLight = (light: number): number => sightInDark(1 - clamp01(light));

/**
 * How far (m) a body in the night's own light alone — no lamp, no beam, no flash on it — is seen under these rules:
 * DARK_SIGHT.near / gloom; Infinity by day, under a full moon, or nearly one: the dark then hides nobody, and no
 * light is judged (`stepLight`).
 */
export function darkSightRange(rules: Readonly<Pick<SimRules, "gloom">>): number {
  return sightInDark(clamp01(rules.gloom ?? 0));
}

/** Something `s` wears on lets it see in the dark (`Passive.darkSight`: night vision). */
export function seesInDark(s: Readonly<Pick<KnownSoldier, "items">>): boolean {
  for (const it of s.items) if (it.on && ITEMS.get(it.def).worn?.passive?.darkSight) return true;
  return false;
}

/**
 * `viewer` makes `target` out in the dark, `dx`, `dy` from it: always while the night's own light is whole (by day,
 * under a full moon: the dark hides nobody); else within the range its light gives it (`sightInLight` of
 * `Soldier.exposure`, this tick's: any range in full light), or when the viewer sees in the dark. The line of sight
 * and the screen are the caller's.
 */
export function seenInDark(rules: Readonly<SimRules>, viewer: Readonly<KnownSoldier>, target: Readonly<KnownSoldier>, dx: number, dy: number): boolean {
  if (darkSightRange(rules) === Number.POSITIVE_INFINITY) return true;
  const range = sightInLight(target.exposure);
  return range === Number.POSITIVE_INFINITY || dx * dx + dy * dy <= range * range || seesInDark(viewer);
}

/**
 * How lit each soldier is this tick: its `exposure` (1 for everyone alive while the night's own light is whole: by
 * day, under a full moon), and `lit` with it — it stands in full light (false for everyone while the night's light is
 * whole: nothing is judged then). Called from team sight, before it looks.
 */
export function stepLight(ctx: SimContext): void {
  const on = darkSightRange(ctx.state.rules) !== Number.POSITIVE_INFINITY;
  const reach = on ? areaLightReach() : 0;
  const carried = on ? carriedReach() : 0;
  const moon = on ? moonlit(ctx.state.rules) : 1;
  // Darkness that swallows light (sim/areas/swallow.ts): whoever stands in it is unlit, by day too.
  const dark = anyDark(ctx);
  for (const s of ctx.state.soldiers) {
    const swallowed = dark && s.alive && inDark(ctx, s.x, s.y);
    s.lit = on && s.alive && !swallowed && litNow(ctx, s, reach, carried);
    s.exposure = !s.alive || swallowed ? 0 : !on || s.lit ? 1 : dimExposure(ctx, s, reach, moon, carried);
  }
}

/** How much the night itself shows of a body, 0..1: the moon's share (nothing on the darkest night). */
export const moonlit = (rules: Readonly<Pick<SimRules, "gloom">>): number => 1 - clamp01(rules.gloom ?? 0);

/**
 * A body that has just joined the roster (a player, a bot, something raised) stands in the night's own light until
 * the tick's end judges it (`stepLight`): never, for a tick, in a full light that is not on it. By day: full light.
 */
export function enterLight(rules: Readonly<Pick<SimRules, "gloom">>, s: { exposure: number }): void {
  if (darkSightRange(rules) !== Number.POSITIVE_INFINITY) s.exposure = moonlit(rules);
}

/**
 * The exposure of a living soldier that is not lit, on a dark night: the most of the moonlight (`moon`) and of the
 * light fading out round it — a lamp's pool, a beam, a flash, an area's light, a light that is carried (see the
 * file's comment). `reach`: how far any area's light goes (areaLightReach); `carried`: any carried light's (carriedReach).
 */
export function dimExposure(ctx: SimContext, s: Readonly<KnownSoldier>, reach = areaLightReach(), moon = moonlit(ctx.state.rules), carried = carriedReach()): number {
  let e = moon;
  if (e < 1) e = Math.max(e, lampEdge(ctx, s, e));
  if (e < 1) e = Math.max(e, beamSpill(ctx, s, e));
  if (e < 1) e = Math.max(e, flashOn(ctx, s, e));
  if (e < 1 && reach > 0) e = Math.max(e, areaEdge(ctx, s, reach, e));
  if (e < 1 && carried > 0) e = carriedEdge(ctx, s, carried, e);
  return clamp01(e);
}

/**
 * `s` shows in the dark now: its own light, a flash, a glow, or a light that reaches it (see the file's comment).
 * `reach`: how far any area's light goes (areaLightReach); `carried`: any carried light's (sim/carried-lights.ts).
 */
export function litNow(ctx: SimContext, s: Readonly<OwnSoldier>, reach = areaLightReach(), carried = carriedReach()): boolean {
  return s.flashlight || muzzleLit(s) || glows(s) || inAreaLight(ctx, s, reach) || inLampLight(ctx, s) || inBeam(ctx, s) || flashOn(ctx, s, 0) >= 1 || carriedLit(ctx, s, carried);
}

/** The farthest any area's light reaches (m; 0: no area lights anything). */
export function areaLightReach(): number {
  let r = 0;
  for (const d of AREAS.all) r = Math.max(r, d.light ?? 0);
  return r;
}

/** It fired a moment ago, not through a suppressor. */
function muzzleLit(s: Readonly<OwnSoldier>): boolean {
  if (s.sinceShot >= DARK_SIGHT.muzzle) return false;
  const it = held(s);
  return !it || !tagsOf(ITEMS.get(it.def), it).includes("silenced");
}

/**
 * The most someone else's muzzle flash shows of `s` (over `least`): all of it within DARK_SIGHT.flash m of the one
 * who fired, fading to nothing at EXPOSURE.flashEdge of that, eye to eye (dense smoke swallows it).
 */
function flashOn(ctx: SimContext, s: Readonly<KnownSoldier>, least: number): number {
  const full = DARK_SIGHT.flash;
  const outer = full * EXPOSURE.flashEdge;
  let best = least;
  for (const o of ctx.state.soldiers) {
    if (o.sinceShot >= DARK_SIGHT.muzzle || o === s || !o.alive || !muzzleLit(o)) continue;
    const dx = s.x - o.x;
    const dy = s.y - o.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= outer * outer) continue;
    const e = d2 <= full * full ? 1 : (outer - Math.sqrt(d2)) / (outer - full);
    if (e > best && eyeLine(ctx, o, s, true)) best = e;
  }
  return best;
}

/** It wears a status that glows (burning). */
function glows(s: Readonly<KnownSoldier>): boolean {
  for (const inst of s.status) if (inst.amount > 0 && STATUSES.get(inst.id).glows) return true;
  return false;
}

/** The ids a query found (reused). */
const ids: number[] = [];

/** In a flare's or a fire's light (`AreaDef.light` × its strength), a line from it reaching its eyes. */
function inAreaLight(ctx: SimContext, s: Readonly<KnownSoldier>, reach: number): boolean {
  if (reach <= 0) return false;
  for (const id of ctx.world.near(s.x, s.y, reach, LAYER.Area, ids)) {
    const a = ctx.world.get(id);
    if (a?.kind !== AREA.id) continue;
    const light = (AREAS.get((a as AreaEntity).def).light ?? 0) * (a as AreaEntity).strength;
    const dx = s.x - a.x;
    const dy = s.y - a.y;
    if (light <= 0 || dx * dx + dy * dy > light * light) continue;
    if (areaLightReaches(ctx, a as AreaEntity, AREAS.get((a as AreaEntity).def), s)) return true;
  }
  return false;
}

/** How far over the ground a light from the sky may come down (m): over any block and any roof. */
const SKY = 100;

/**
 * A line from area `a`'s light reaches `s`'s eyes: from DARK_SIGHT.areaZ over its ground — a light that comes down from
 * the sky (its definition's `sky`) from that far over where it lands (the floor, a block's top, the roof), and never
 * through a roof (sim/roofs.ts).
 */
function areaLightReaches(ctx: SimContext, a: Readonly<Known<AreaEntity>>, def: AreaDef, s: Readonly<KnownSoldier>): boolean {
  const eye = eyeHeight(s);
  if (!def.sky) return lightLine(ctx, a.x, a.y, DARK_SIGHT.areaZ, s.x, s.y, eye);
  const z = groundUnder(ctx.map, Math.floor(a.x), Math.floor(a.y), SKY) + DARK_SIGHT.areaZ;
  return !roofBetween(ctx.map, a.x, a.y, z, s.x, s.y, eye) && lightLine(ctx, a.x, a.y, z, s.x, s.y, eye);
}

/** A lamp as the dark rule reads one: where it hangs, how far it shines, its aim when it is a cone (the map's: sim/lamps/lamps.ts; a built one: sim/build/work-light.ts). */
interface Lamp {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly cone: { readonly x: number; readonly y: number } | null;
}

/** `s` stands in lamp `l`'s bright pool (inside its cone, the cosine of whose half-angle is `cos`), a line from it reaching its eyes. */
function inPool(ctx: SimContext, s: Readonly<KnownSoldier>, l: Lamp, cos: number): boolean {
  const dx = s.x - l.x;
  const dy = s.y - l.y;
  const d2 = dx * dx + dy * dy;
  const reach = l.radius * DARK_SIGHT.lamp;
  if (d2 > reach * reach) return false;
  if (l.cone && d2 > 1e-6 && (dx * l.cone.x + dy * l.cone.y) / Math.sqrt(d2) < cos) return false;
  return lightLine(ctx, l.x, l.y, l.z, s.x, s.y, eyeHeight(s));
}

/**
 * In the pool of a lamp that burns — the map's (sim/lamps/lamps.ts: its switch on, its power not cut), or one
 * someone built (sim/build/work-light.ts) —, a line from it reaching its eyes.
 */
function inLampLight(ctx: SimContext, s: Readonly<KnownSoldier>): boolean {
  const lamps = mapLamps(ctx.map);
  for (let i = 0; i < lamps.length; i++) if (lampLit(ctx.state, i) && inPool(ctx, s, lamps[i]!, DARK_SIGHT.floodCos)) return true;
  for (const l of builtLamps(ctx)) if (inPool(ctx, s, l, l.cos)) return true;
  return false;
}

/** How much lamp `l`'s fading edge shows of `s`, when that is over `least` (else `least`): between its bright pool and EXPOSURE.lampEdge of its radius, a line reaching. */
function edgeOf(ctx: SimContext, s: Readonly<KnownSoldier>, l: Lamp, cos: number, least: number): number {
  const dx = s.x - l.x;
  const dy = s.y - l.y;
  const d2 = dx * dx + dy * dy;
  const outer = l.radius * EXPOSURE.lampEdge;
  if (d2 >= outer * outer) return least;
  if (l.cone && d2 > 1e-6 && (dx * l.cone.x + dy * l.cone.y) / Math.sqrt(d2) < cos) return least;
  const full = l.radius * DARK_SIGHT.lamp;
  const e = Math.min(1, (outer - Math.sqrt(d2)) / (outer - full));
  return e > least && lightLine(ctx, l.x, l.y, l.z, s.x, s.y, eyeHeight(s)) ? e : least;
}

/** The most a lamp's fading edge shows of `s` (over `least`: what it has already): the map's lamps that burn, and the built ones. */
function lampEdge(ctx: SimContext, s: Readonly<KnownSoldier>, least: number): number {
  const lamps = mapLamps(ctx.map);
  let best = least;
  for (let i = 0; i < lamps.length; i++) if (lampLit(ctx.state, i)) best = edgeOf(ctx, s, lamps[i]!, DARK_SIGHT.floodCos, best);
  for (const l of builtLamps(ctx)) best = edgeOf(ctx, s, l, l.cos, best);
  return best;
}

/** The most the spill of another's flashlight shows of `s` (over `least`): just outside its cone, or just past its reach, eye to eye. */
function beamSpill(ctx: SimContext, s: Readonly<KnownSoldier>, least: number): number {
  const { range, half } = DARK_SIGHT.beam;
  const far = range + EXPOSURE.beamFade;
  let best = least;
  for (const o of ctx.state.soldiers) {
    if (o === s || !o.alive || !o.flashlight) continue;
    const dx = s.x - o.x;
    const dy = s.y - o.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > far * far) continue;
    const off = d2 > 1e-6 ? Math.abs(angleDiff(o.aim, smath.atan2(dy, dx))) : 0;
    if (off >= half + EXPOSURE.beamSpill) continue;
    const e = Math.min(1, (half + EXPOSURE.beamSpill - off) / EXPOSURE.beamSpill, (far - Math.sqrt(d2)) / EXPOSURE.beamFade);
    if (e > best && eyeLine(ctx, o, s, true)) best = e;
  }
  return best;
}

/** The most the fading edge of an area's light (a flare, a fire) shows of `s` (over `least`), a line from it reaching its eyes. */
function areaEdge(ctx: SimContext, s: Readonly<KnownSoldier>, reach: number, least: number): number {
  let best = least;
  for (const id of ctx.world.near(s.x, s.y, reach * EXPOSURE.areaEdge, LAYER.Area, ids)) {
    const a = ctx.world.get(id);
    if (a?.kind !== AREA.id) continue;
    const light = (AREAS.get((a as AreaEntity).def).light ?? 0) * (a as AreaEntity).strength;
    if (light <= 0) continue;
    const outer = light * EXPOSURE.areaEdge;
    const d = smath.hypot(s.x - a.x, s.y - a.y);
    if (d >= outer) continue;
    const e = Math.min(1, (outer - d) / (outer - light));
    if (e > best && areaLightReaches(ctx, a as AreaEntity, AREAS.get((a as AreaEntity).def), s)) best = e;
  }
  return best;
}

/** In another living soldier's flashlight beam, eye to eye (dense smoke swallows it). */
function inBeam(ctx: SimContext, s: Readonly<KnownSoldier>): boolean {
  const { range, half } = DARK_SIGHT.beam;
  for (const o of ctx.state.soldiers) {
    if (o === s || !o.alive || !o.flashlight) continue;
    const dx = s.x - o.x;
    const dy = s.y - o.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > range * range) continue;
    if (d2 > 1e-6 && Math.abs(angleDiff(o.aim, smath.atan2(dy, dx))) > half) continue;
    // The line between their eyes, as sight asks it (one trace a pair a look: sim/perception/look.ts).
    if (eyeLine(ctx, o, s, true)) return true;
  }
  return false;
}
