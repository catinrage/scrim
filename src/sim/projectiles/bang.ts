/**
 * A bang numbs the ears — the flashbang's (sim/projectiles/flash.ts) and, since the
 * user's ask ("when an explosion happens near the character, the sound
 * becomes numb for a short duration, like in real life"), an HE blast's
 * (sim/projectiles/blast.ts; P4's explosive payloads take a `BangDef` of their own).
 *
 * Each living soldier within reach is dosed `deafened` by distance — whole
 * up to `near`, fading out by `far` — whichever way it faces, `throughWall`
 * of it with a wall between the bang and its ears (the tile height field at
 * the bang's height `z` or more: a low wall does not muffle it; sound bends
 * round a palm's trunk, so tiles only). The status (content/statuses.ts)
 * holds 1.5 s a unit, then fades at 0.4 a second: a bang at arm's length
 * numbs everything for about 4 s. The audio muffles and rings by the local
 * player's deafness (audio/director.ts); a bot hears less far meanwhile (its
 * hearing mod, sim/bot-senses.ts).
 */
import { smoothstep } from "../../core/math";
import type { SimContext } from "../context";
import { applyStatus, DEAFENED, type Dose } from "../damage/status";
import { TILES_ONLY } from "../hitscan";
import { clearLine } from "../los";
import { eyeHeight } from "../stance";
import type { Soldier } from "../state";

/** How a bang deafens (m, shares). */
export interface BangDef {
  /** Whole up to `near`, none from `far`. */
  readonly near: number;
  readonly far: number;
  /** Through a wall (the height field between the bang and the ears): this share. */
  readonly throughWall: number;
  /** Weaker than this deafens nobody. */
  readonly min: number;
  /** The bang's least height for the wall test (m): at ear level a low wall does not muffle it, a wall does. */
  readonly z: number;
}

/** The bang at `distance` m, 0..1 (`walled`: a wall between it and the ears). */
export function bangAt(def: BangDef, distance: number, walled: boolean): number {
  return (1 - smoothstep(def.near, def.far, distance)) * (walled ? def.throughWall : 1);
}

/**
 * A bang at (x, y), `z` up, reaches soldier `s`: `deafened` by its amount, if
 * that is at least `def.min`. The amount dosed (0: none).
 */
export function deafen(ctx: SimContext, s: Soldier, x: number, y: number, z: number, def: BangDef, dose: Dose): number {
  const distance = Math.hypot(x - s.x, y - s.y);
  if (distance >= def.far) return 0;
  const walled = !clearLine(ctx.map, x, y, Math.max(z, def.z), s.x, s.y, eyeHeight(s), TILES_ONLY);
  const bang = bangAt(def, distance, walled);
  if (bang < def.min) return 0;
  applyStatus(ctx, s, DEAFENED, bang, dose);
  return bang;
}

/** Every living soldier within earshot of a bang at (x, y), `z` up, in roster order. */
export function deafenAround(ctx: SimContext, x: number, y: number, z: number, def: BangDef, dose: Dose): void {
  for (const s of ctx.state.soldiers) if (s.alive) deafen(ctx, s, x, y, z, def, dose);
}
