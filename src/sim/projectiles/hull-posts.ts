/**
 * A hull as a grenade meets it (appended, Phase 8: a vehicle, a wreck — sim/vehicles/): the bounce motion knows
 * upright cylinders ("posts", sim/projectiles/posts.ts), so a box is a row of posts of its height along its length,
 * each as wide as it is — its sides straight, its ends rounded. A grenade bounces off its flank, lands on its roof and
 * rolls off it. Made fresh each call from where the hull is now (a handful of records, only near a grenade in flight).
 */
import * as smath from "../../core/smath";
import { kindOf } from "../world/kind-registry";
import type { Entity } from "../world/entity";
import { topAlong } from "../world/steps";
import type { Post } from "./posts";

/** How far apart the posts are, as a share of the hull's width: close enough that the roof between them is whole. */
const SPACING = 0.6;

/** Entity `e`'s hull as posts (null: its body is no box now). */
export function hullPosts(e: Entity): Post[] | null {
  const shape = kindOf(e).body?.(e);
  if (!shape || shape.shape !== "box" || shape.open) return null;
  const r = shape.hw;
  // Centres from one end's to the other's, the end ones a radius in from the ends.
  const run = Math.max(0, shape.r - r);
  const n = Math.max(1, Math.ceil((2 * run) / (r * 2 * SPACING)) + 1);
  const c = smath.cos(e.angle);
  const s = smath.sin(e.angle);
  const out: Post[] = [];
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0 : -run + (2 * run * i) / (n - 1);
    // (Each as tall as the hull is there: a car's low bonnet and bed, sim/world/steps.ts.)
    out.push({ x: e.x + c * u, y: e.y + s * u, r, top: topAlong(shape, u), surface: "metal", targetId: e.id });
  }
  return out;
}
