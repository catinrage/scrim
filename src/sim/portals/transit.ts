/**
 * Through a linked pair of portals (the portal gun). A pair is linked when
 * both ends of one owner's pair are open; then what goes into one comes out of
 * the other, as in Portal: a point `u` along portal A's face and `w` out from
 * it is `−u` along and `−w` out from B (in front of A is behind B), and a
 * heading turns with it by `turnOf` — so walking into A you come out of B
 * walking away from it. Heights are kept (both ends stand on the floor).
 *
 * The one query everything asks (`portalAt`): a wall face something met, at
 * a point on the face — is it inside a linked portal's opening (an ellipse:
 * `half` either side, `bottom` to `top` up; `margin` in from its edge for a
 * body that must fit)? Soldiers (`soldierThrough`, after their move), what
 * flies (`PortalGate`, in the bounce and swept motions) and hitscan rounds
 * (sim/items/hitscan.ts) all ask it; sight asks the same pairs
 * (sim/portals/sight.ts). Faces are exactly on tile edges and normals exactly
 * ±1, so the arithmetic here is exact and deterministic; the linked pairs are
 * derived from `state.entities`, never stored.
 */
import * as smath from "../../core/smath";
import type { SimContext, WorldRead } from "../context";
import type { Soldier } from "../state";
import { PORTAL } from "./portal";
import type { PortalEntity } from "./types";
import type { Known } from "../known";

/** One way through a linked pair: in at `from`, out of `to`. */
export interface Link {
  readonly from: Known<PortalEntity>;
  readonly to: Known<PortalEntity>;
}

/** How far out of the other end (m, beyond a body's radius) what comes through is set, clear of the face. */
export const OUT_GAP = 0.02;
/** A point this close to a face's line (m) is on it. */
const FACE_EPS = 1e-6;
/** A soldier's centre is kept this far (m) inside an opening's edge to go through (its body fits, near enough). */
export const SOLDIER_SIDE = 0.15;
/** A soldier touching a face goes through when moving into it this fast (m/s), or pressing its move that way. */
const INTO = 0.3;
const PRESS = 0.25;
/** How near a face (m, beyond touching) a soldier's circle counts as against it. */
const TOUCH = 0.03;

const NO_LINKS: readonly Link[] = [];
/** The links made from one list of portals (the world's `all(PORTAL)` is a new list after any spawn or removal). */
const made = new WeakMap<readonly Known<PortalEntity>[], readonly Link[]>();

/**
 * Every way through a linked pair now — two links a pair, one each way — in
 * the order of `from`'s id (the world's `all`: id order). Empty with no pair.
 */
export function links(world: Pick<WorldRead, "all">): readonly Link[] {
  const all = world.all(PORTAL);
  if (all.length < 2) return NO_LINKS;
  let out = made.get(all);
  if (out) return out;
  const list: Link[] = [];
  for (const p of all) {
    for (const q of all) {
      if (q !== p && q.owner === p.owner && q.end !== p.end) {
        list.push({ from: p, to: q });
        break;
      }
    }
  }
  out = list.length > 0 ? list : NO_LINKS;
  made.set(all, out);
  return out;
}

/** How far along portal p's face (m) the point (x, y) is: along its tangent t = (−ny, nx). */
export const alongOf = (p: Readonly<Known<PortalEntity>>, x: number, y: number): number => (x - p.x) * -p.ny + (y - p.y) * p.nx;
/** How far out from portal p's face (m) the point (x, y) is (negative: behind it). */
export const outOf = (p: Readonly<Known<PortalEntity>>, x: number, y: number): number => (x - p.x) * p.nx + (y - p.y) * p.ny;
/** The world point `u` along portal p's face and `w` out from it. */
export const pointX = (p: Readonly<Known<PortalEntity>>, u: number, w: number): number => p.x - u * p.ny + w * p.nx;
export const pointY = (p: Readonly<Known<PortalEntity>>, u: number, w: number): number => p.y + u * p.nx + w * p.ny;

/** The turn (rad, −π..π) a heading takes through link `l`: into `from` becomes out of `to`. */
export function turnOf(l: Link): number {
  let t = smath.atan2(l.to.ny, l.to.nx) - smath.atan2(l.from.ny, l.from.nx) + Math.PI;
  while (t > Math.PI) t -= 2 * Math.PI;
  while (t <= -Math.PI) t += 2 * Math.PI;
  return t;
}

/** A direction (dx, dy) through link `l`, into `out`: its share along `from`'s face and into it become the same out of `to`. */
export function throughDir(l: Link, dx: number, dy: number, out: { x: number; y: number }): { x: number; y: number } {
  const a = dx * -l.from.ny + dy * l.from.nx;
  const b = dx * l.from.nx + dy * l.from.ny;
  out.x = a * l.to.ny - b * l.to.nx;
  out.y = -a * l.to.nx - b * l.to.ny;
  return out;
}

/** The point (x, y) through link `l`, into `out`: in front of `from` is behind `to`. */
export function throughPoint(l: Link, x: number, y: number, out: { x: number; y: number }): { x: number; y: number } {
  const u = alongOf(l.from, x, y);
  const w = outOf(l.from, x, y);
  out.x = pointX(l.to, -u, -w);
  out.y = pointY(l.to, -u, -w);
  return out;
}

/** Is a point `u` along portal p's face and `z` up inside its opening (the ellipse), `margin` m in from its edge? */
export function inOpening(p: Readonly<Known<PortalEntity>>, u: number, z: number, margin = 0): boolean {
  const hw = p.half - margin;
  const hz = (p.top - p.bottom) / 2 - margin;
  if (hw <= 0 || hz <= 0) return false;
  const a = u / hw;
  const b = (z - (p.top + p.bottom) / 2) / hz;
  return a * a + b * b <= 1;
}

/**
 * The link whose entry portal is on the face with outward normal (nx, ny)
 * through (x, y) — the point on that face's line — with (x, y, z) inside its
 * opening, `margin` in from its edge; null if none (no pair, another face,
 * outside the opening).
 */
export function portalAt(world: Pick<WorldRead, "all">, x: number, y: number, z: number, nx: number, ny: number, margin = 0): Link | null {
  for (const l of links(world)) {
    const p = l.from;
    if (p.nx !== nx || p.ny !== ny || Math.abs(outOf(p, x, y)) > FACE_EPS) continue;
    if (inOpening(p, alongOf(p, x, y), z, margin)) return l;
  }
  return null;
}

const dir = { x: 0, y: 0 };

/**
 * Where what comes out of link `l` is set: `u` along the entry's face becomes
 * `−u` along the exit's, `out` m out from it — kept inside the exit's free
 * stretch by `radius` (clear of anything beside the opening). Into `pos`.
 */
export function exitPoint(l: Link, u: number, out: number, radius: number, pos: { x: number; y: number }): { x: number; y: number } {
  const q = l.to;
  let x = pointX(q, -u, out);
  let y = pointY(q, -u, out);
  const lo = q.lo + radius;
  const hi = q.hi - radius;
  if (lo <= hi) {
    if (q.nx !== 0) y = Math.min(hi, Math.max(lo, y));
    else x = Math.min(hi, Math.max(lo, x));
  }
  pos.x = x;
  pos.y = y;
  return pos;
}

const at = { x: 0, y: 0 };

/**
 * A soldier's turn, after its move: against the face of a linked portal
 * (its circle touching it, its centre inside the opening by SOLDIER_SIDE) and
 * going into it — its velocity before walls trimmed it (vx, vy) or its move
 * input pressing that way — it comes out of the other end, just clear of the
 * face, going the other way at the same speed, turned; its aim turns with it.
 * `transit` announces it. True when it went through.
 */
export function soldierThrough(ctx: SimContext, s: Soldier, vx: number, vy: number, moveX: number, moveY: number): boolean {
  const ls = links(ctx.world);
  if (ls.length === 0) return false;
  for (const l of ls) {
    const p = l.from;
    const w = outOf(p, s.x, s.y);
    if (w < 0 || w > s.radius + TOUCH) continue;
    const u = alongOf(p, s.x, s.y);
    if (Math.abs(u) > p.half - SOLDIER_SIDE) continue;
    if (vx * p.nx + vy * p.ny > -INTO && moveX * p.nx + moveY * p.ny > -PRESS) continue;
    const x0 = s.x;
    const y0 = s.y;
    exitPoint(l, u, s.radius + OUT_GAP, s.radius, at);
    throughDir(l, vx, vy, dir);
    const turn = turnOf(l);
    s.x = at.x;
    s.y = at.y;
    s.vx = dir.x;
    s.vy = dir.y;
    s.aim = wrap(s.aim + turn);
    ctx.emit("transit", { id: s.id, what: "soldier", from: p.id, to: l.to.id, x: x0, y: y0, z: 0, x2: s.x, y2: s.y, z2: 0, turn });
    return true;
  }
  return false;
}

/** An angle into −π..π. */
const wrap = (a: number): number => smath.atan2(smath.sin(a), smath.cos(a));

/** What moves through a gate: a point and its velocity in plan (its height is kept). */
export interface MovingBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** One passage through a gate this tick, for its `transit` event. */
interface Passage {
  from: number;
  to: number;
  x: number;
  y: number;
  x2: number;
  y2: number;
  z: number;
  turn: number;
}

/**
 * What flies through linked portals (the bounce motion's walls, the swept
 * motions' faces): a motion asks `pass` where its body meets a wall face;
 * inside a linked opening (its radius in from the edge) the body is moved out
 * of the other end — `radius` + OUT_GAP clear of it, its velocity in plan
 * turned — and `pass` is true (no bounce, no strike: it flies on with its
 * time left). One gate serves one projectile at a time (`open`, then
 * `announce` its passages as `transit` events). Reused: never kept.
 */
export class PortalGate {
  private links: readonly Link[] = NO_LINKS;
  private id = -1;
  private what = "";
  private readonly passages: Passage[] = [];
  private used = 0;

  /** Ready the gate over `pairs` for a prediction (a held grenade's arc): it moves what it passes, announcing nothing. */
  over(pairs: readonly Link[]): this {
    this.links = pairs;
    this.id = -1;
    this.what = "";
    this.used = 0;
    return this;
  }

  /** Ready the gate for entity `id` of kind `what` this tick: false (and nothing to do) with no linked pair. */
  open(ctx: SimContext, id: number, what: string): boolean {
    this.links = links(ctx.world);
    this.id = id;
    this.what = what;
    this.used = 0;
    return this.links.length > 0;
  }

  /**
   * Body `b` (its centre `z` up, `radius` round) met the wall face with
   * outward normal (nx, ny) at (x, y) on the face's line: through a linked
   * portal's opening there, it comes out of the other end (moved, its
   * velocity turned) and this is true.
   */
  pass(b: MovingBody, x: number, y: number, z: number, nx: number, ny: number, radius: number): boolean {
    if (this.links.length === 0) return false;
    for (const l of this.links) {
      const p = l.from;
      if (p.nx !== nx || p.ny !== ny || Math.abs(outOf(p, x, y)) > FACE_EPS) continue;
      const u = alongOf(p, x, y);
      if (!inOpening(p, u, z, radius)) continue;
      exitPoint(l, u, radius + OUT_GAP, radius, at);
      throughDir(l, b.vx, b.vy, dir);
      const rec = this.passages[this.used] ?? (this.passages[this.used] = { from: 0, to: 0, x: 0, y: 0, x2: 0, y2: 0, z: 0, turn: 0 });
      this.used++;
      rec.from = p.id;
      rec.to = l.to.id;
      rec.x = x;
      rec.y = y;
      rec.x2 = at.x;
      rec.y2 = at.y;
      rec.z = z;
      rec.turn = turnOf(l);
      b.x = at.x;
      b.y = at.y;
      b.vx = dir.x;
      b.vy = dir.y;
      return true;
    }
    return false;
  }

  /** Passages made since it was opened (announced or not yet). */
  get passed(): number {
    return this.used;
  }

  /** Announce this tick's passages (`transit`), in the order they happened. */
  announce(ctx: SimContext): void {
    for (let i = 0; i < this.used; i++) {
      const r = this.passages[i]!;
      ctx.emit("transit", { id: this.id, what: this.what, from: r.from, to: r.to, x: r.x, y: r.y, z: r.z, x2: r.x2, y2: r.y2, z2: r.z, turn: r.turn });
    }
  }
}

/** The one gate (one projectile flies at a time). */
const GATE = new PortalGate();

/** The gate for entity `id` of kind `what` this tick — null with no linked pair (then its flight is as ever). Announce after. */
export function gateFor(ctx: SimContext, id: number, what: string): PortalGate | null {
  return GATE.open(ctx, id, what) ? GATE : null;
}
