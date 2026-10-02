/**
 * A shield's plate (ROADMAP Phase 4; content/melee.ts): where it stands round
 * its bearer and what meets it — pure queries, no writes.
 *
 * A shield (`ItemDef.shield`: the riot shield) is a primary. In hand, and
 * drawn, its plate stands where its mode's stance puts it (`ItemMode.plate`):
 * in front — 110°, from the shins to the top of the head, all of a crouched
 * body — or aside, down at the left flank. Carried with anything else in hand
 * (or while it is still coming round to the front) it rides on the back
 * (`ShieldDef.back`). A stance covers `arc` either side of `at` off its
 * bearer's facing, `reach` from his centre, from its bottom edge (`low`
 * standing, coming down with the body crouched) to the top of his body; under
 * the one line rule a line meets it where its height there is inside that band
 * (sim/hitscan.ts `traceLine`'s heights: a round chest to chest always, one
 * aimed over a crouched bearer's shield over it).
 */
import { angleDiff } from "../../core/math";
import * as smath from "../../core/smath";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import type { Carrying, ItemInstance, ItemLike } from "../items/inventory";
import type { PlateDef, PlateStance } from "../items/types";
import { poseThen, poseThenScratch } from "../rewind";
import { bodyTop } from "../stance";
import type { Soldier } from "../state";
import type { KnownSoldier, OwnSoldier } from "../known";

/** Heights this close to the plate's edges count as on it (m). */
const EDGE_EPS = 1e-9;
/** The farthest a plate stands from its bearer's centre (m): lines farther off are not looked at closely. */
const MAX_REACH = 1;

/** The shield `s` carries (in hand or on the back), or null. */
export function shieldOf<I extends ItemLike>(s: Carrying<I>): I | null {
  for (const it of s.items) if (ITEMS.get(it.def).shield) return it;
  return null;
}

/** The plate of shield `it`. */
export const plateOf = (it: Pick<ItemInstance, "def">): PlateDef => ITEMS.get(it.def).shield!.plate;

/** Where `s`'s shield `it` stands: its mode's stance in hand once drawn (the hands not on a seat's gun); on the back otherwise. */
export function stanceOf(s: Pick<OwnSoldier, "hand" | "drawTimer" | "seat">, it: Pick<ItemInstance, "uid" | "def" | "mode">): PlateStance {
  const def = ITEMS.get(it.def);
  const inHand = s.hand === it.uid && s.drawTimer <= 0 && s.seat < 0;
  return (inHand ? def.modes?.[it.mode]?.plate : undefined) ?? def.shield!.back;
}

/** The shield in `s`'s hand, drawn (null: none, not up yet, or the hands on a seat's gun). */
export function shieldInHand(s: Soldier): ItemInstance | null {
  const it = shieldOf(s);
  return it && s.alive && s.hand === it.uid && s.drawTimer <= 0 && s.seat < 0 ? it : null;
}

/** A living bearer's shield and where it stands (`guardOf`'s answer, one at a time). */
export interface Guard {
  item: ItemInstance;
  stance: PlateStance;
}

const GUARD: Guard = { item: null as unknown as ItemInstance, stance: null as unknown as PlateStance };

/** `s`'s shield and its stance now — alive and carrying one — or null. The answer is reused: read it at once. */
export function guardOf(s: Soldier): Guard | null {
  if (!s.alive) return null;
  const it = shieldOf(s);
  if (!it) return null;
  GUARD.item = it;
  GUARD.stance = stanceOf(s, it);
  return GUARD;
}

/** The height of a plate's bottom edge on `s` (m): its stance's `low` standing, down to the floor crouched. */
export const plateLow = (s: Pick<KnownSoldier, "crouch">, stance: PlateStance): number => stance.low * (1 - s.crouch);

/** The height of a plate's top edge on `s` (m): the top of the body, standing or crouched. */
export const plateTop = (s: Soldier): number => bodyTop(s);

/** A blow travelling along `angle` comes at `s` from where stance `stance` puts the plate (its middle ± `arc`). */
export const facesBlow = (s: Pick<KnownSoldier, "aim">, stance: PlateStance, angle: number): boolean => Math.abs(angleDiff(s.aim + stance.at, angle + Math.PI)) <= stance.arc;

/** `s`'s plate covers a blow travelling along `angle` at height `z` (a blade's, a fist's: no line to meet it). */
export function shieldCovers(s: Soldier, angle: number, z: number): boolean {
  const g = guardOf(s);
  if (!g) return false;
  return facesBlow(s, g.stance, angle) && z >= plateLow(s, g.stance) - EDGE_EPS && z <= plateTop(s) + EDGE_EPS;
}

/** Where a line met a plate: whose, the distance along the floor, the point, its normal (out of the face it struck). */
export interface PlateHit {
  soldier: Soldier;
  item: ItemInstance;
  t: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  // appended (plates that reflect: sim/melee/reflect.ts)
  /** It struck the plate's face, from outside its circle (false: its back, from inside). */
  face: boolean;
}

const THEN = poseThenScratch();

export const plateHit = (): PlateHit => ({ soldier: null as unknown as Soldier, item: null as unknown as ItemInstance, t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, face: true });

/**
 * The first plate a line meets — from (x0, y0), `z0` up, along the unit floor direction (dx, dy), climbing `rise` m per
 * m, within `maxT` m along the floor — written into `out`; null if none. The plate of soldier `skip` (the one who
 * fired) is never met. From outside it strikes the plate's face; a line from inside its circle meets its back.
 */
export function plateAlong(ctx: SimContext, skip: number, x0: number, y0: number, z0: number, dx: number, dy: number, rise: number, maxT: number, out: PlateHit): PlateHit | null {
  let best: PlateHit | null = null;
  let bestT = maxT;
  // Judged for a shooter whose picture was some ticks old (sim/rewind.ts): the others' plates are where they held
  // them then.
  const judging = ctx.judging ?? null;
  for (const bearer of ctx.state.soldiers) {
    if (bearer.id === skip || !bearer.alive) continue;
    const then = judging && bearer.id !== judging.id ? poseThen(bearer, judging.at, ctx.state.tick, THEN) : null;
    const s: Pick<Soldier, "x" | "y" | "aim" | "crouch"> = then ?? bearer;
    const fx = x0 - s.x;
    const fy = y0 - s.y;
    const b = fx * dx + fy * dy;
    // The line's closest approach to the bearer's centre: farther than any plate stands, nothing to meet.
    if (fx * fx + fy * fy - b * b > MAX_REACH * MAX_REACH) continue;
    const g = guardOf(bearer);
    if (!g) continue;
    const stance = g.stance;
    const r = stance.reach;
    const disc = b * b - (fx * fx + fy * fy - r * r);
    if (disc < 0) continue;
    const root = Math.sqrt(disc);
    const middle = s.aim + stance.at;
    for (let k = 0; k < 2; k++) {
      // Where it comes into the circle (the plate's face), then where it leaves it (the back, from inside).
      const t = k === 0 ? -b - root : -b + root;
      if (t <= 1e-6 || t >= bestT) continue;
      const px = x0 + dx * t;
      const py = y0 + dy * t;
      if (Math.abs(angleDiff(middle, smath.atan2(py - s.y, px - s.x))) > stance.arc) continue;
      const z = z0 + rise * t;
      if (z < plateLow(s, stance) - EDGE_EPS || z > (then ? bodyTop({ actor: bearer.actor, crouch: then.crouch, lift: bearer.lift }) : plateTop(bearer)) + EDGE_EPS) continue;
      const side = k === 0 ? 1 : -1;
      out.soldier = bearer;
      out.item = g.item;
      out.t = t;
      out.x = px;
      out.y = py;
      out.z = z;
      out.nx = ((px - s.x) / r) * side;
      out.ny = ((py - s.y) / r) * side;
      out.face = k === 0;
      best = out;
      bestT = t;
      break;
    }
  }
  return best;
}
