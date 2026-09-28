/**
 * Map props as the client draws and lights them (world+light track): palm
 * sizes and sway, lamp flicker, which way an awning slopes, the sun-shadow
 * casters, and culling of both to the view. Pure functions, so the props,
 * sky and lamp systems agree and the tests can check them.
 */
import { gnoise1 } from "../core/noise";
import type { CasterView } from "../render/frame";
import { MAX_CASTERS } from "../render/frame-uniforms";
import { PROP_INFO, type PropKind, type PropPlacement } from "../sim/map-types";

/** A rectangle of the floor plane (the view, grown by a margin). */
export interface ViewRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The camera's view of the floor plane, grown by `margin` metres on every side. */
export function viewRect(cx: number, cy: number, viewHeight: number, aspect: number, margin = 0): ViewRect {
  const hh = viewHeight / 2 + margin;
  const hw = (viewHeight * aspect) / 2 + margin;
  return { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh };
}

/** Distance from (x, y) to the rectangle (0 inside). */
export function distToRect(r: ViewRect, x: number, y: number): number {
  const dx = Math.max(r.x0 - x, 0, x - r.x1);
  const dy = Math.max(r.y0 - y, 0, y - r.y1);
  return Math.hypot(dx, dy);
}

// ------------------------------------------------------------------- palms ---

/** Height of a palm's crown above the floor (m). */
export const palmTop = (p: PropPlacement): number => (3.7 + p.seed * 1.1) * p.scale;
/** Radius of a palm's crown (m). */
export const palmCrown = (p: PropPlacement): number => (1.55 + ((p.seed * 7.3) % 1) * 0.45) * p.scale;
/** Trunk radius at the base (m): the sim's thin post for lines (PROP_INFO.palm.stem), so the eye row and the sim agree. */
export const PALM_TRUNK = PROP_INFO.palm.stem!;

/** How far a palm's crown sways (rad) at a time, in a wind gusting 0..1. */
export function palmSway(time: number, seed: number, gust: number): number {
  const slow = gnoise1(time * 0.35 + seed * 31) * 0.5;
  const flutter = Math.sin(time * 1.9 + seed * 17) * 0.18 + gnoise1(time * 2.7 + seed * 5) * 0.12;
  return (0.12 + gust * 0.35) * (0.6 + slow) + flutter * (0.3 + gust * 0.7);
}

// ------------------------------------------------------------------- lamps ---

/** A lamp's brightness factor at a time: a slight, warm unsteadiness; tired lamps dip and stutter. */
export function lampFlicker(time: number, seed: number, tired: boolean): number {
  const s = seed * 97;
  let f = 1 + gnoise1(time * 3.1 + s) * 0.035 + Math.sin(time * 11.3 + s) * 0.012;
  if (tired) {
    const dip = gnoise1(time * 1.3 + s * 0.7);
    f -= Math.max(0, -dip - 0.35) * 0.9;
    f += gnoise1(time * 17 + s) * 0.05;
  }
  return Math.min(1.08, Math.max(0.35, f));
}

// ----------------------------------------------------------------- awnings ---

/** What the awning system needs from the map: is a tile open, uncovered floor? */
export interface OpenQuery {
  isSolid(tx: number, ty: number): boolean;
  isCovered(tx: number, ty: number): boolean;
}

/** Which way an awning slopes down: toward the open, uncovered side of its tile (unit, axis-aligned). */
export function awningDir(map: OpenQuery, p: PropPlacement): { x: number; y: number } {
  const tx = Math.floor(p.x);
  const ty = Math.floor(p.y);
  const dirs = [
    { x: 0, y: 1 },
    { x: 0, y: -1 },
    { x: 1, y: 0 },
    { x: -1, y: 0 },
  ];
  for (const d of dirs) if (!map.isSolid(tx + d.x, ty + d.y) && !map.isCovered(tx + d.x, ty + d.y)) return d;
  return { x: 0, y: 1 };
}

// ----------------------------------------------------------------- casters ---

/** The shadow-casting body of a prop, or null if it casts none worth drawing. */
export function casterFor(p: PropPlacement, sway: number, out?: CasterView): CasterView | null {
  const s = p.scale;
  let top: number;
  let radius: number;
  switch (p.kind as PropKind) {
    case "palm":
      top = palmTop(p);
      radius = PALM_TRUNK * s;
      break;
    case "barrel":
      top = PROP_INFO.barrel.top! * s;
      radius = PROP_INFO.barrel.block * s;
      break;
    case "well":
      top = PROP_INFO.well.top! * s;
      radius = 0.78 * s;
      break;
    case "floodlight":
      top = 3.3 * s;
      radius = PROP_INFO.floodlight.stem! * s;
      break;
    case "streetlight":
      top = (PROP_INFO.streetlight.light!.height + 0.25) * s;
      radius = PROP_INFO.streetlight.stem! * s;
      break;
    case "dome":
      top = 3.0 + 0.75 * s;
      radius = 0.62 * s;
      break;
    case "vent":
      top = 3.45;
      radius = 0.28 * s;
      break;
    default:
      return null;
  }
  // `out` (reused every frame by the props system) or a new one.
  const c = out ?? { x: 0, y: 0, top: 0, radius: 0, kind: 0, crown: 0, seed: 0, sway: 0 };
  const palm = p.kind === "palm";
  c.x = p.x;
  c.y = p.y;
  c.top = top;
  c.radius = radius;
  c.kind = palm ? 1 : 0;
  c.crown = palm ? palmCrown(p) : 0;
  c.seed = p.seed;
  c.sway = sway;
  return c;
}

/**
 * Keep the casters whose shadow can fall in the view (the shadow runs from
 * the base away from the sun, as long as the prop is tall over the sun's
 * slope), nearest the view centre first, at most MAX_CASTERS.
 */
export function cullCasters(all: readonly CasterView[], view: ViewRect, sunDir: readonly [number, number, number], out: CasterView[]): CasterView[] {
  out.length = 0;
  const cx = (view.x0 + view.x1) / 2;
  const cy = (view.y0 + view.y1) / 2;
  const z = Math.max(sunDir[2], 0.05);
  for (const c of all) {
    const reach = c.top / z;
    const tipX = c.x - sunDir[0] * reach;
    const tipY = c.y - sunDir[1] * reach;
    const r = c.radius + c.crown + 0.5;
    const x0 = Math.min(c.x, tipX) - r;
    const x1 = Math.max(c.x, tipX) + r;
    const y0 = Math.min(c.y, tipY) - r;
    const y1 = Math.max(c.y, tipY) + r;
    if (x1 < view.x0 || x0 > view.x1 || y1 < view.y0 || y0 > view.y1) continue;
    out.push(c);
  }
  if (out.length > MAX_CASTERS) {
    out.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
    out.length = MAX_CASTERS;
  }
  return out;
}
