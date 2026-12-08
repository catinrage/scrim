import { ammoChange } from "../hooks/control-values";
/**
 * The stream behaviour (ROADMAP Phase 4: the flamethrower; foundation P5's recipe): Fire held pours burning fuel.
 * Through the trigger gate (sim/items/trigger.ts) at its pulse's rate — a `hold` trigger, 60 / pulse rpm — each
 * pulse, while the tank (the magazine) has fuel:
 *
 * - the tank loses `usePerSecond` × `pulse` (whole units); dry, the pull sputters and a reload refills it;
 * - `rays` arcs fan over ±`cone` round the aim (a seeded jitter within each ray's slice, so its patches do not
 *   fall in rows), from the nozzle (pulled in by a wall in front of it, as a muzzle is), coming down where the
 *   aim point is on the floor, between `near` and `range` m out (sim/items/stream-arc.ts: bowed up over the
 *   straight line, stopped by the first wall, post, roof, floor or body);
 * - every body a ray reached takes `damage` (fire: kevlar takes none of it) and a `dose` of `status` (burning:
 *   doses meet by the larger, to 3) once a pulse, credited to the wielder, from the nozzle;
 * - where the middle-most ray that did not end on a body came down — the floor, a block's top, the foot of the
 *   wall or post it ran down — a `patch` area starts (burning fuel: sim/areas/), unless one of the wielder's own
 *   lies within the patch's radius there;
 * - `shot` (the rig, the radar's ping, bots' ears) and `stream` (its look: where it went) are announced.
 *
 * It is stopped by walls and bends round nothing: a ray never goes on past what it met.
 */
import * as smath from "../../core/smath";
import { AREAS } from "../content";
import type { SimContext } from "../context";
import { AREA, startArea } from "../areas/area";
import { applyDamage } from "../damage/damage";
import { applyStatus } from "../damage/status";
import { traceLine } from "../hitscan";
import { spreadJitter } from "../random";
import type { ActionBehaviour } from "./behaviour-registry";
import type { ItemInstance } from "./inventory";
import { castStream, landOf, streamRay, type StreamRay } from "./stream-arc";
import { botPressOf, pullTrigger } from "./trigger";
import type { ItemDef, StreamAction } from "./types";
import { mountOf, type Wielder } from "./wielder";

/** How far off the face of what it ran down a patch starts (m): at the wall's foot, clear of it. */
export const PATCH_OFF_WALL = 0.3;
/** The jitter's salt (sim/random.ts spreadJitter), apart from the guns'. */
const JITTER_SALT = 0x57ea;

export const streamBehaviour: ActionBehaviour<StreamAction> = {
  kind: "stream",
  onPress: false,
  use: (ctx, w, item, def, action, button) => item !== null && pullTrigger(ctx, w, item, def, action, button, pour),
  botPress: (action) => botPressOf(action.trigger),
};

/** Fuel units one pulse of `action` uses (whole: the tank is counted in them). */
export const fuelPerPulse = (action: StreamAction): number => Math.max(1, Math.round(action.usePerSecond * action.pulse));

/** A body the pulse reached: who, and where the fuel met it (the nearest of its rays). */
interface Reached {
  id: number;
  x: number;
  y: number;
  z: number;
  d: number;
}

const reached: Reached[] = [];
const rays: StreamRay[] = [];
const spot = { x: 0, y: 0 };

/** One pulse of `action`'s stream from `item`'s tank (the caller checked the trigger, timers and tank). */
export function pour(ctx: SimContext, w: Wielder, def: ItemDef, action: StreamAction, item: ItemInstance): void {
  const h = w.hands;
  const pulse = h.shotCount++;
  // A pulse more of the burst under way (a pause of two pulses starts a new one): the look's first whoosh.
  h.burst = h.sinceShot > action.pulse * 2 ? 0 : h.burst + 1;
  h.sinceShot = 0;
  if (!ammoChange(ctx, w.id, item, { mag: Math.max(0, item.mag - fuelPerPulse(action)) }, "fire")) return;
  const aim = w.aim;
  const cx = smath.cos(aim);
  const cy = smath.sin(aim);
  const z0 = w.muzzleZ;
  // The nozzle, pulled in by a wall in front of it.
  const wall = traceLine(ctx.map, w.x, w.y, z0, cx, cy, 0, w.reach);
  const reach = wall ? Math.max(0, wall.t - 0.02) : w.reach;
  const nx = w.x + cx * reach;
  const ny = w.y + cy * reach;
  const land = landOf(action, w.aimDist - reach);
  ctx.emit("shot", { soldierId: w.id, weapon: def.id, x: nx, y: ny, z: z0, angle: aim, burst: h.burst, mag: item.mag, tracer: false, spread: action.cone, ...mountOf(w) });
  // The rays, fanned over the cone, each jittered within its slice.
  const n = Math.max(1, action.rays);
  while (rays.length < n) rays.push(streamRay());
  reached.length = 0;
  for (let i = 0; i < n; i++) {
    const slice = (2 * action.cone) / n;
    const at = n === 1 ? aim : aim - action.cone + slice * (i + 0.5 + 0.5 * spreadJitter(ctx.state.salt, w.jitterId, pulse, JITTER_SALT + i));
    const ray = castStream(ctx, w, nx, ny, z0, at, land, action, rays[i]!);
    if (ray.body >= 0) note(ray);
  }
  for (const r of reached) burn(ctx, w, def, action, r, nx, ny);
  const middle = middleRay(n);
  const lit = middle ? patch(ctx, w, def, action, middle) : false;
  const c = rays[Math.floor((n - 1) / 2)]!;
  ctx.emit("stream", {
    soldierId: w.id,
    item: def.id,
    x: nx,
    y: ny,
    z: z0,
    angle: aim,
    land,
    reach: c.d,
    end: c.end,
    ex: c.x,
    ey: c.y,
    ez: c.z,
    nx: c.nx,
    ny: c.ny,
    nz: c.nz,
    fuel: item.mag,
    patch: lit,
    ...mountOf(w),
  });
}

/** A ray reached a body: kept once a pulse, at the nearest point its rays met it. */
function note(ray: StreamRay): void {
  const known = reached.find((r) => r.id === ray.body);
  if (known && known.d <= ray.d) return;
  if (known) Object.assign(known, { x: ray.x, y: ray.y, z: ray.z, d: ray.d });
  else reached.push({ id: ray.body, x: ray.x, y: ray.y, z: ray.z, d: ray.d });
}

/** A body the stream reached burns: the fuel's blow, then its dose (a soldier's: a dummy has no statuses). */
function burn(ctx: SimContext, w: Wielder, def: ItemDef, action: StreamAction, r: Reached, nx: number, ny: number): void {
  const angle = smath.atan2(r.y - ny, r.x - nx);
  applyDamage(ctx, r.id, {
    attackerId: w.id,
    source: def.id,
    damage: action.damage,
    angle,
    x: r.x,
    y: r.y,
    z: r.z,
    distance: r.d,
    type: "fire",
    penetration: 0,
    byId: w.mountId,
    fromAbove: false,
  });
  const s = ctx.world.soldier(r.id);
  if (!s || !s.alive || !(action.dose !== undefined && action.dose > 0)) return;
  applyStatus(ctx, s, action.status, action.dose, { source: def.id, by: w.id, ...(action.hold !== undefined ? { hold: action.hold } : {}), fromX: nx, fromY: ny });
}

/** The middle-most ray that did not end on a body (null: every one did). */
function middleRay(n: number): StreamRay | null {
  const mid = (n - 1) / 2;
  let best: StreamRay | null = null;
  let off = Infinity;
  for (let i = 0; i < n; i++) {
    const r = rays[i]!;
    if (r.end === "body" || Math.abs(i - mid) >= off) continue;
    best = r;
    off = Math.abs(i - mid);
  }
  return best;
}

/** Where a ray that came down starts its patch: where it landed, or at the foot of what it ran down. */
function patchSpot(ray: StreamRay): { x: number; y: number } {
  const side = ray.end === "wall" || ray.end === "post";
  const len = smath.hypot(ray.nx, ray.ny);
  spot.x = side && len > 1e-6 ? ray.x + (ray.nx / len) * PATCH_OFF_WALL : ray.x;
  spot.y = side && len > 1e-6 ? ray.y + (ray.ny / len) * PATCH_OFF_WALL : ray.y;
  return spot;
}

/** Start a patch where `ray` came down, unless one of the wielder's own lies within its radius there. True if one did. */
function patch(ctx: SimContext, w: Wielder, def: ItemDef, action: StreamAction, ray: StreamRay): boolean {
  const area = AREAS.get(action.patch);
  const at = patchSpot(ray);
  const map = ctx.map;
  const tx = Math.floor(at.x);
  const ty = Math.floor(at.y);
  // Not inside a wall (a face met at a corner): the fuel runs down to open floor or a block's top.
  if (!map.inBounds(tx, ty) || map.heightAt(tx, ty) > ray.z + 0.05) return false;
  for (const a of ctx.world.all(AREA)) {
    if (a.def === area.id && a.owner === w.id && smath.hypot(a.originX - at.x, a.originY - at.y) < area.radius) return false;
  }
  startArea(ctx, area.id, { x: at.x, y: at.y, owner: w.id, team: w.team, item: def.id, source: -1 });
  return true;
}
