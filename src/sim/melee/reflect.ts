/**
 * Plates that reflect (`PlateDef.reflect`: a mirror ward's; a building's mirror later). A round's line or a flying
 * thing that meets such a plate on its face is not stopped by it: it goes on from where it met it, **mirrored** —
 * about the way the plate faces (its stance's middle: a flat mirror, so its bearer aims what it throws back by
 * turning), or, near the plate's rim where that would send it on through the plate, about the plate's own curve
 * there. Whose it was it stays: the blow it deals in the end, and the kill, are its owner's — who is now in its way
 * like anyone else (as a thrower is in its own grenade's blast: friendly fire or not; its friends only with it on).
 *
 * - **A limit on bounces**: a plate reflects only what has been reflected fewer than its `bounces` times already.
 *   Past that it stops it, as any plate does.
 * - **Its back does not reflect**: a line that meets a plate from inside its circle is stopped by it.
 * - **What it costs the plate**: `wear` of the damage of what it threw back comes off its hit points (a round's
 *   damage where it met the plate; a flying thing's blast, if it carries one); at none left it shatters — after
 *   throwing that last one back.
 * - `reflect` says each: whose plate, whose round or projectile, where, the way it came and the way it left.
 *
 * Rounds: sim/items/round-legs.ts continues the line (walls, the 2.5D rule, portals and other plates all still
 * apply to the new leg). What flies: sim/projectiles/flight.ts asks the `Mirror` here on each stretch of a swept
 * flight (rockets, shells, bolts — what strikes bodies; a grenade bounces off the bearer as off any body).
 */
import * as smath from "../../core/smath";
import { ITEMS } from "../content";
import { mayWrite, type SimContext } from "../context";
import { unstow } from "../items/inventory";
import type { ProjectileEntity } from "../projectiles/projectile";
import type { ProjectileDef } from "../projectiles/types";
import { plateAlong, plateHit, plateOf, stanceOf, type PlateHit } from "./shield-plate";

/** What a plate that reflects is (`PlateDef.reflect`). */
export interface PlateReflect {
  /** It reflects only what has been reflected fewer than this many times already (a line bounced between two mirrors ends). */
  readonly bounces: number;
  /** The share of what it throws back's damage that comes off its own hit points (0 when absent: it costs it nothing). */
  readonly wear?: number;
}

/** How far out of a plate's face (m) what it threw back starts again, clear of it. */
export const OFF_PLATE = 0.02;
/**
 * Mirrored about the way the plate faces unless that sends it into the plate's own curve by more than this (the
 * cosine to its radius there: along the curve's tangent — a quarter turn off a plate held at 45° — it still leaves).
 */
const INWARD = -0.02;

/** The unit normal a reflection mirrors about, and the way it leaves (unit, over the floor). */
export interface Mirrored {
  nx: number;
  ny: number;
  dx: number;
  dy: number;
}

/**
 * The plate at `hit`, met by something travelling along the unit floor direction (dx, dy) that has been reflected
 * `bounced` times already: how it is thrown back (into `out`), or null — the plate does not reflect (none of its
 * kind, its back, or its limit of bounces reached) and stops it as a plate does.
 */
export function reflectOff(hit: Readonly<PlateHit>, dx: number, dy: number, bounced: number, out: Mirrored): Mirrored | null {
  const reflect = plateOf(hit.item).reflect;
  if (!reflect || !hit.face || bounced >= reflect.bounces) return null;
  // The way the plate faces: its stance's middle off its bearer's aim.
  const s = hit.soldier;
  const middle = s.aim + stanceOf(s, hit.item).at;
  let nx = smath.cos(middle);
  let ny = smath.sin(middle);
  let dn = dx * nx + dy * ny;
  let ox = dx - 2 * dn * nx;
  let oy = dy - 2 * dn * ny;
  // From the side or behind that plane, or sent on into the plate's own curve: mirrored about the curve there
  // (its radius at the point: `hit`'s normal), which always sends it back out.
  if (dn >= 0 || ox * hit.nx + oy * hit.ny < INWARD) {
    nx = hit.nx;
    ny = hit.ny;
    dn = dx * nx + dy * ny;
    ox = dx - 2 * dn * nx;
    oy = dy - 2 * dn * ny;
  }
  out.nx = nx;
  out.ny = ny;
  out.dx = ox;
  out.dy = oy;
  return out;
}

/** What was thrown back: whose, with what, of which kind, the way it came and its damage. */
export interface Thrown {
  readonly attackerId: number;
  readonly source: string;
  readonly what: "round" | "projectile";
  readonly angle: number;
  readonly damage: number;
}

/**
 * The plate at `hit` threw `thrown` back along (m.dx, m.dy), its `bounce`-th reflection (1: the first): the plate
 * wears by its `wear` of the damage, `reflect` says so, and a plate worn to nothing shatters (its bearer carries it
 * no longer).
 */
export function throwBack(ctx: SimContext, hit: Readonly<PlateHit>, m: Readonly<Mirrored>, thrown: Thrown, bounce: number): void {
  const bearer = hit.soldier;
  // A prediction's round wears nobody's plate (sim/predict.ts): the server says what it took.
  if (!mayWrite(ctx, bearer.id)) return;
  const plate = plateOf(hit.item);
  const took = Math.max(0, Math.round(thrown.damage * (plate.reflect?.wear ?? 0)));
  if (plate.hp !== undefined) hit.item.mag = Math.max(0, hit.item.mag - took);
  const broke = plate.hp !== undefined && hit.item.mag <= 0;
  ctx.emit("reflect", {
    soldierId: bearer.id,
    attackerId: thrown.attackerId,
    item: hit.item.def,
    source: thrown.source,
    what: thrown.what,
    x: hit.x,
    y: hit.y,
    z: hit.z,
    nx: m.nx,
    ny: m.ny,
    angle: thrown.angle,
    out: smath.atan2(m.dy, m.dx),
    bounce,
    damage: took,
    hpLeft: hit.item.mag,
    broke,
  });
  if (broke) unstow(bearer, hit.item.uid);
}

/** Does anyone carry a plate that reflects now? (Most ticks: nobody — then nothing below is asked.) */
export function anyMirror(ctx: SimContext): boolean {
  for (const s of ctx.state.soldiers) {
    if (!s.alive) continue;
    for (const it of s.items) if (ITEMS.get(it.def).shield?.plate.reflect) return true;
  }
  return false;
}

/** A flying body as the mirror moves it: where it is and how fast. */
interface Flying {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  travelled: number;
}

/** Where it was as a stretch of its flight began, and how fast. */
interface Start {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
}

/**
 * The mirror a swept flight asks (sim/projectiles/flight.ts), opened for one projectile for one tick: on each
 * stretch, the plates that reflect in its way. One flies at a time.
 */
export class Mirror {
  private ctx: SimContext | null = null;
  private p: ProjectileEntity | null = null;
  private damage = 0;
  /** Whose plate threw it back last in this tick (never met again at once); -1: none yet — then its owner's own, as it leaves. */
  private last = -1;
  private readonly hit = plateHit();
  private readonly m: Mirrored = { nx: 0, ny: 0, dx: 0, dy: 0 };
  /** Reflections made since it was opened. */
  count = 0;

  open(ctx: SimContext, p: ProjectileEntity, def: ProjectileDef): this {
    this.ctx = ctx;
    this.p = p;
    this.damage = def.payload.kind === "blast" ? def.payload.damage : 0;
    this.last = -1;
    this.count = 0;
    return this;
  }

  /**
   * A stretch of its flight from `start` to where `b` is now; `limit`: the share of it flown before it strikes
   * anything else (more than 1: nothing), `body`: the body it strikes there (-1: the world, or nothing); `radius`:
   * its own. A plate that reflects it, met before that — or held by the very body it would strike: a wide thing
   * reaches the bearer's body before its line reaches the plate — throws it back: `b` is put a hair off the plate
   * with its speed over the floor mirrored (its height and its rise or fall as they were), and the share of the
   * stretch it had flown is returned. Else -1, and `b` is as it was.
   */
  off(b: Flying, start: Start, limit: number, body: number, radius: number): number {
    const ctx = this.ctx;
    const p = this.p;
    if (!ctx || !p) return -1;
    const sx = b.x - start.x;
    const sy = b.y - start.y;
    const len = smath.hypot(sx, sy);
    if (len < 1e-9) return -1;
    const dx = sx / len;
    const dy = sy / len;
    const rise = (b.z - start.z) / len;
    const reach = len * Math.min(limit, 1);
    // (Its own launcher's plate is not in its way as it leaves; once thrown back, only the plate that just threw it.)
    const skip = this.last >= 0 ? this.last : p.mirrored === 0 ? p.owner : -1;
    const hit = plateAlong(ctx, skip, start.x, start.y, start.z, dx, dy, rise, reach + radius + PAST, this.hit);
    if (!hit || (hit.t > reach + 1e-9 && hit.soldier.id !== body)) return -1;
    const m = reflectOff(hit, dx, dy, p.mirrored, this.m);
    if (!m) return -1;
    const f = Math.min(1, hit.t / len);
    // Its speed where it met the plate (a rocket's motor has pushed it on since the stretch began), mirrored over the floor.
    const vx = start.vx + (b.vx - start.vx) * f;
    const vy = start.vy + (b.vy - start.vy) * f;
    const vn = vx * m.nx + vy * m.ny;
    b.vx = vx - 2 * vn * m.nx;
    b.vy = vy - 2 * vn * m.ny;
    b.vz = start.vz + (b.vz - start.vz) * f;
    b.x = hit.x + hit.nx * OFF_PLATE;
    b.y = hit.y + hit.ny * OFF_PLATE;
    b.z = hit.z;
    b.travelled += smath.hypot3(b.x - start.x, b.y - start.y, b.z - start.z);
    p.mirrored++;
    this.last = hit.soldier.id;
    this.count++;
    throwBack(ctx, hit, m, { attackerId: p.owner, source: p.item, what: "projectile", angle: smath.atan2(dy, dx), damage: this.damage }, p.mirrored);
    return f;
  }
}

/** How far past where a flying thing would strike a bearer's body its line may still meet that bearer's plate (m). */
const PAST = 0.3;

/** The one mirror (one projectile flies at a time). */
const MIRROR = new Mirror();

/** The mirror for projectile `p` this tick — null when nobody carries a plate that reflects (then its flight is as ever). */
export function mirrorFor(ctx: SimContext, p: ProjectileEntity, def: ProjectileDef): Mirror | null {
  return def.hitsBodies && anyMirror(ctx) ? MIRROR.open(ctx, p, def) : null;
}
