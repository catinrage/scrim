/**
 * The riot shield's plate (ROADMAP Phase 4; content/melee.ts): whether a
 * soldier holds one up, and what meets it — pure queries, no writes.
 *
 * A shield is worn equipment (the arm slot) with a plate (`Passive.block`).
 * It is up while it is on (`ItemInstance.on`) and its bearer's hands let it
 * be: nothing in hand, or an item of a category it rises with (a pistol, a
 * blade) that none of its `lowers` tags name (both hands on a chainsaw). Up,
 * the plate stands `reach` m out round its bearer's centre, `arc` either side
 * of his facing, from its bottom edge (the shins standing, the floor crouched)
 * to the top of his body — under the one line rule, a line meets it where its
 * height there is inside that band (sim/hitscan.ts `traceLine`'s heights: a
 * round chest to chest always, one aimed over a crouched bearer's shield
 * over it).
 */
import { angleDiff } from "../../core/math";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { held, type ItemInstance } from "../items/inventory";
import type { BlockDef, ItemDef, WornDef } from "../items/types";
import { bodyTop } from "../stance";
import type { Soldier } from "../state";

/** Heights this close to the plate's edges count as on it (m). */
const EDGE_EPS = 1e-9;
/** The farthest a plate stands from its bearer's centre (m): lines farther off are not looked at closely. */
const MAX_REACH = 1;

/** The worn item with a plate `s` carries (a riot shield), up or not, or null. */
export function shieldOf(s: Pick<Soldier, "items">): ItemInstance | null {
  for (const it of s.items) if (ITEMS.get(it.def).worn?.passive.block) return it;
  return null;
}

/** The plate of shield `it`. */
export const blockOf = (it: ItemInstance): BlockDef => ITEMS.get(it.def).worn!.passive.block!;

/** A worn plate stays up with `def` in hand: an item of a category it rises with, and none of the tags that lower it. */
export function raisesWith(worn: WornDef, def: ItemDef): boolean {
  if (worn.raisedWith && !worn.raisedWith.includes(def.category)) return false;
  const lowers = worn.lowers;
  return !lowers || !def.tags.some((t) => lowers.includes(t));
}

/** What is in `s`'s hand lets a worn plate up: nothing, or an item it rises with (`raisesWith`). */
export function handAllows(s: Pick<Soldier, "items" | "hand">, worn: WornDef): boolean {
  const it = held(s);
  return !it || raisesWith(worn, ITEMS.get(it.def));
}

/** The shield `s` holds up now — alive, on, what is in hand lets it up, and its hands not on a seat's gun — or null. */
export function raisedShield(s: Soldier): ItemInstance | null {
  if (!s.alive || s.seat >= 0) return null;
  const it = shieldOf(s);
  if (!it || !it.on) return null;
  return handAllows(s, ITEMS.get(it.def).worn!) ? it : null;
}

/** The height of the plate's bottom edge on `s` (m): the shins standing, down to the floor crouched. */
export const plateLow = (s: Pick<Soldier, "crouch">, block: BlockDef): number => (block.low ?? 0) * (1 - s.crouch);

/** The height of the plate's top edge on `s` (m): the top of the body, standing or crouched. */
export const plateTop = (s: Soldier): number => bodyTop(s);

/** A blow travelling along `angle` comes at `s` from within its plate's arc (its facing ± `arc`). */
export const fromFront = (s: Pick<Soldier, "aim">, block: BlockDef, angle: number): boolean => Math.abs(angleDiff(s.aim, angle + Math.PI)) <= block.arc;

/** `s`'s raised plate covers a blow travelling along `angle` at height `z` (a blade's, a fist's: no line to meet it). */
export function shieldCovers(s: Soldier, angle: number, z: number): boolean {
  const it = raisedShield(s);
  if (!it) return false;
  const block = blockOf(it);
  return fromFront(s, block, angle) && z >= plateLow(s, block) - EDGE_EPS && z <= plateTop(s) + EDGE_EPS;
}

/** Where a line met a raised plate: whose, the distance along the floor, the point, its normal (out of the face it struck). */
export interface PlateHit {
  soldier: Soldier;
  item: ItemInstance;
  t: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
}

export const plateHit = (): PlateHit => ({ soldier: null as unknown as Soldier, item: null as unknown as ItemInstance, t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0 });

/**
 * The first raised plate a line meets — from (x0, y0), `z0` up, along the unit floor direction (dx, dy), climbing
 * `rise` m per m, within `maxT` m along the floor — written into `out`; null if none. The plate of soldier `skip`
 * (the one who fired) is never met. From outside it strikes the plate's face; a line from inside its circle (past the
 * bearer's side) meets its back.
 */
export function plateAlong(ctx: SimContext, skip: number, x0: number, y0: number, z0: number, dx: number, dy: number, rise: number, maxT: number, out: PlateHit): PlateHit | null {
  let best: PlateHit | null = null;
  let bestT = maxT;
  for (const s of ctx.state.soldiers) {
    if (s.id === skip || !s.alive) continue;
    const fx = x0 - s.x;
    const fy = y0 - s.y;
    const b = fx * dx + fy * dy;
    // The line's closest approach to the bearer's centre: farther than any plate stands, nothing to meet.
    if (fx * fx + fy * fy - b * b > MAX_REACH * MAX_REACH) continue;
    const it = raisedShield(s);
    if (!it) continue;
    const block = blockOf(it);
    const r = block.reach ?? s.radius;
    const disc = b * b - (fx * fx + fy * fy - r * r);
    if (disc < 0) continue;
    const root = Math.sqrt(disc);
    for (let k = 0; k < 2; k++) {
      // Where it comes into the circle (the plate's face), then where it leaves it (the back, from inside).
      const t = k === 0 ? -b - root : -b + root;
      if (t <= 1e-6 || t >= bestT) continue;
      const px = x0 + dx * t;
      const py = y0 + dy * t;
      if (Math.abs(angleDiff(s.aim, Math.atan2(py - s.y, px - s.x))) > block.arc) continue;
      const z = z0 + rise * t;
      if (z < plateLow(s, block) - EDGE_EPS || z > plateTop(s) + EDGE_EPS) continue;
      const side = k === 0 ? 1 : -1;
      out.soldier = s;
      out.item = it;
      out.t = t;
      out.x = px;
      out.y = py;
      out.z = z;
      out.nx = ((px - s.x) / r) * side;
      out.ny = ((py - s.y) / r) * side;
      best = out;
      bestT = t;
      break;
    }
  }
  return best;
}
