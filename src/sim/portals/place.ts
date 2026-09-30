/**
 * Where a portal opens (the `portal` payload, sim/projectiles/payloads.ts): a
 * portal bolt that strikes the face of a wall or a tall block (the payload's
 * `wall` height: 2.2 m and up — never a low block's, the floor, a roof, a
 * post, a body, the map's edge, or nothing, its range run out) opens its
 * owner's portal of that end there, as in Portal:
 *
 * - The face must have open floor in front of it, and a straight stretch of
 *   such face long enough for the opening (2 × `half`) round where it struck:
 *   the stretch runs tile by tile along the face while the solid behind stays
 *   a wall and the floor in front stays open, and stops at anything standing
 *   close in front of it (a palm's trunk, a pole, a barrel: what blocks a
 *   body or a line) and at other portals on the same face.
 * - Short of room where it struck, the opening slides along the stretch to
 *   the nearest place it fits — no farther than NUDGE; else it fizzles.
 * - The same end opened again moves: the old one closes (`portalClose`
 *   "moved") and the new one opens (`portal`, `replaced` naming the old one).
 * - The gun holds it open (`PortalEntity.gun`: the instance its owner carries
 *   of the item that fired the bolt, the one in hand first): a bolt still in
 *   flight when its gun left its owner (dropped, fallen at its death) opens
 *   nothing — it fizzles. A bolt no soldier fired (a sandbox action, a test)
 *   opens a portal no gun holds.
 *
 * What cannot open fizzles (`portalFizzle`: where, the surface's normal).
 * Deterministic: tiles and props in a fixed order, no randomness.
 */
import type { SimContext } from "../context";
import { held, NO_ITEM } from "../items/inventory";
import { STRIKE_GAP } from "../projectiles/motion-bounce";
import type { PayloadSource } from "../projectiles/payloads";
import { closePortal, portalOf, portals, spawnPortal, type PortalSpot } from "./portal";
import type { PortalPayload } from "./types";

/** The farthest (m) an opening slides along its stretch from where the bolt struck, to fit. */
export const NUDGE = 1.25;
/** The most tiles a stretch is followed either way from where it struck (it needs far fewer). */
const MAX_RUN = 12;
/** How far in front of the face (m) a prop or a post keeps an opening off (a body's width and a little). */
const FRONT = 0.7;
/** Heights this close to a wall's count as a wall (tile heights are float32). */
const H_EPS = 1e-4;

/** A face struck: its solid tile, its outward normal (one axis), the line it lies on (a tile edge) and where along it. */
interface Face {
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  /** The face's line: x for a face across x (nx ≠ 0), y for one across y. */
  line: number;
  /** Where along the face it was struck: y for a face across x, x for one across y. */
  at: number;
}

/** The face a strike landed on, if it is one a portal may open on (a wall or tall block, open floor before it); else null. */
export function faceStruck(ctx: SimContext, at: PayloadSource, payload: PortalPayload): Face | null {
  const nx = at.nx ?? 0;
  const ny = at.ny ?? 0;
  if ((at.nz ?? 1) !== 0 || Math.abs(nx) + Math.abs(ny) !== 1 || (nx !== 0 && ny !== 0)) return null;
  // The strike point sits STRIKE_GAP off the face along its normal: the face's line is the tile edge behind it.
  const alongX = nx !== 0;
  const line = Math.round(alongX ? at.x - nx * STRIKE_GAP : at.y - ny * STRIKE_GAP);
  const along = alongX ? at.y : at.x;
  const tx = alongX ? (nx > 0 ? line - 1 : line) : Math.floor(along);
  const ty = alongX ? Math.floor(along) : ny > 0 ? line - 1 : line;
  const face = { tx, ty, nx, ny, line, at: along };
  return faceOpen(ctx, face, 0, payload) ? face : null;
}

/** Tile `k` steps along face `f` from the struck one is still a portal's face: a wall behind, open floor in front. */
function faceOpen(ctx: SimContext, f: Face, k: number, payload: PortalPayload): boolean {
  const map = ctx.map;
  const tx = f.tx + (f.nx !== 0 ? 0 : k);
  const ty = f.ty + (f.nx !== 0 ? k : 0);
  if (!map.inBounds(tx, ty) || map.heightAt(tx, ty) < payload.wall - H_EPS) return false;
  const fx = tx + f.nx;
  const fy = ty + f.ny;
  return map.inBounds(fx, fy) && !map.isSolid(fx, fy);
}

/** Stretches of the face (along it) that are closed to an opening: what stands close in front, other portals on it. */
function blocked(ctx: SimContext, f: Face, end: number, owner: number): [number, number][] {
  const out: [number, number][] = [];
  const alongX = f.nx !== 0;
  // How far a circle at (x, y) stands out from the face, and where along it.
  const add = (x: number, y: number, r: number): void => {
    const out1 = alongX ? (x - f.line) * f.nx : (y - f.line) * f.ny;
    if (out1 + r <= 0 || out1 - r >= FRONT) return;
    const a = alongX ? y : x;
    out.push([a - r, a + r]);
  };
  for (const o of ctx.map.obstacles) add(o.x, o.y, o.r);
  for (const s of ctx.map.stems) add(s.x, s.y, s.radius);
  // Another portal on this face (the same line, the same side): the opening may not overlap it; its owner's same end moves.
  for (const p of portals(ctx)) {
    if (p.owner === owner && p.end === end) continue;
    if (p.nx !== f.nx || p.ny !== f.ny || (alongX ? p.x : p.y) !== f.line) continue;
    const a = alongX ? p.y : p.x;
    out.push([a - p.half, a + p.half]);
  }
  return out;
}

/** Where on face `f` an opening of `half` opens, nearest where it was struck (within NUDGE), and the free stretch round it; null if nowhere. */
export function fitOpening(ctx: SimContext, f: Face, payload: PortalPayload, end: number, owner: number): PortalSpot | null {
  // The face's run of whole tiles round the struck one.
  let k0 = 0;
  while (k0 > -MAX_RUN && faceOpen(ctx, f, k0 - 1, payload)) k0--;
  let k1 = 0;
  while (k1 < MAX_RUN && faceOpen(ctx, f, k1 + 1, payload)) k1++;
  const base = f.nx !== 0 ? f.ty : f.tx;
  // The free stretches: the run less what is closed.
  let free: [number, number][] = [[base + k0, base + k1 + 1]];
  for (const [b0, b1] of blocked(ctx, f, end, owner)) {
    const next: [number, number][] = [];
    for (const [a0, a1] of free) {
      if (b1 <= a0 || b0 >= a1) next.push([a0, a1]);
      else {
        if (b0 > a0) next.push([a0, b0]);
        if (b1 < a1) next.push([b1, a1]);
      }
    }
    free = next;
  }
  const h = payload.half;
  let best: PortalSpot | null = null;
  let bestD = NUDGE + 1e-9;
  for (const [a0, a1] of free) {
    if (a1 - a0 < 2 * h) continue;
    const c = Math.min(a1 - h, Math.max(a0 + h, f.at));
    const d = Math.abs(c - f.at);
    if (d >= bestD) continue;
    bestD = d;
    const alongX = f.nx !== 0;
    best = { x: alongX ? f.line : c, y: alongX ? c : f.line, nx: f.nx, ny: f.ny, tx: f.tx, ty: f.ty, lo: a0, hi: a1 };
  }
  return best;
}

/**
 * The gun a bolt's portal is held open by: the instance its owner carries of the item that fired it (the one in hand
 * first); NO_ITEM when no soldier fired it; null when its soldier no longer has one (the gun dropped, or fallen at its
 * death, while the bolt flew).
 */
function gunOf(ctx: SimContext, at: PayloadSource): number | null {
  const s = ctx.state.soldiers.find((o) => o.id === at.owner);
  if (!s) return NO_ITEM;
  const inHand = held(s);
  if (inHand?.def === at.item) return inHand.uid;
  return s.items.find((it) => it.def === at.item)?.uid ?? null;
}

/** The `portal` payload: its owner's portal of this end opens on the wall face it struck, or it fizzles. */
export function placePortal(ctx: SimContext, at: PayloadSource, payload: PortalPayload): void {
  const gun = gunOf(ctx, at);
  const face = gun === null ? null : faceStruck(ctx, at, payload);
  const spot = face ? fitOpening(ctx, face, payload, payload.end, at.owner) : null;
  if (!spot || gun === null) {
    ctx.emit("portalFizzle", { owner: at.owner, end: payload.end, item: at.item, x: at.x, y: at.y, z: at.z, nx: at.nx ?? 0, ny: at.ny ?? 0, nz: at.nz ?? 0 });
    return;
  }
  const old = portalOf(ctx, at.owner, payload.end);
  if (old) closePortal(ctx, old, "moved");
  const p = spawnPortal(ctx, at.owner, at.team, payload, spot, gun);
  ctx.emit("portal", { entityId: p.id, owner: p.owner, end: p.end, x: p.x, y: p.y, nx: p.nx, ny: p.ny, half: p.half, bottom: p.bottom, top: p.top, replaced: old ? old.id : -1 });
}
