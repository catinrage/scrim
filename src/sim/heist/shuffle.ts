/**
 * Each run its own (the owner, 2026-10-24: "a seeded shuffle each run"): the mode's `shuffle` option keys where the
 * safe stands and where the loot lies as a heist begins.
 *
 * - **0: the level as drawn** — the map's first safe is kept, each piece of loot lies on the placement that names it,
 *   and the spare spots (loot placements that name none) stay empty.
 * - **Any other key** — the safe kept is drawn among the map's safes (a level with one has no choice); the pieces (the
 *   placements that name one, in the map's order) go to spots drawn among every loot placement, the spare ones too,
 *   but never one within NEAR_SAFE m of the safe kept: what lies in its mouth is its own.
 *
 * The safes not kept are taken out of the world before anyone sees them. The draws are stateless hashes of the key
 * (core/rng.ts `hash2`), cast once as the heist begins: no die of the sim's is thrown, and the key is the match's (its
 * recipe's mode options — a replay draws the same; a page draws a fresh one for each match it opens:
 * client/match-recipe.ts).
 */
import { hash2 } from "../../core/rng";
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import type { EntityPlacement } from "../map-placements";
import { SAFE } from "./safe";
import type { SafeEntity } from "./types";

/** A loot spot this near the safe kept (m) is left empty when the loot is shuffled. */
export const NEAR_SAFE = 3;

/** What each draw is keyed by besides the key: which safe, and the order of the loot's spots. */
const SALT = { safe: 0x5afe, loot: 0x1007 } as const;

/** 0 .. n−1 in the order key `key` deals them (a Fisher–Yates shuffle on stateless draws). */
export function dealt(n: number, key: number, salt: number): number[] {
  const out = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(hash2(key, i, salt) * (i + 1));
    const t = out[i]!;
    out[i] = out[j]!;
    out[j] = t;
  }
  return out;
}

/** The safe the heist keeps (null: the level has none): the first, or the one key `key` draws. The others are taken out. */
export function keepSafe(ctx: SimContext, key: number): SafeEntity | null {
  const safes = [...ctx.world.all(SAFE)];
  if (safes.length === 0) return null;
  const pick = key === 0 ? 0 : Math.floor(hash2(key, safes.length, SALT.safe) * safes.length);
  for (let i = 0; i < safes.length; i++) if (i !== pick) ctx.world.remove(safes[i]!, "shuffled");
  return safes[pick]!;
}

/** A piece of loot and where it lies. */
export interface LootSpot {
  /** Its definition (LOOTS). */
  readonly def: string;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
}

/** The loot named by `spots` (the map's `loot` placements), and where each piece lies under key `key` (see the header). */
export function lootSpots(spots: readonly EntityPlacement[], key: number, safe: Readonly<{ x: number; y: number }> | null): LootSpot[] {
  const defOf = (p: EntityPlacement): string => String(p.params?.def ?? "");
  if (key === 0) return spots.filter((p) => defOf(p) !== "").map((p) => ({ def: defOf(p), x: p.x, y: p.y, angle: p.angle }));
  const defs = spots.map(defOf).filter((d) => d !== "");
  const open = dealt(spots.length, key, SALT.loot)
    .map((i) => spots[i]!)
    .filter((p) => !safe || smath.hypot(p.x - safe.x, p.y - safe.y) >= NEAR_SAFE);
  return defs.slice(0, open.length).map((def, i) => ({ def, x: open[i]!.x, y: open[i]!.y, angle: open[i]!.angle }));
}
