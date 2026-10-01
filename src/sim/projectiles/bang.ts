/**
 * A bang numbs the ears — the flashbang's (sim/projectiles/flash.ts) and, since the
 * user's ask ("when an explosion happens near the character, the sound
 * becomes numb for a short duration, like in real life"), a blast's
 * (sim/projectiles/blast.ts): each payload that bangs has a `BangDef` of its own
 * (sim/projectiles/types.ts; the HE's and the flashbang's in content/projectiles.ts).
 *
 * Each living soldier within reach is dosed `deafened` by distance — whole
 * up to `near`, fading out by `far` — whichever way it faces, `throughWall`
 * of it with a wall between the bang and its ears (the tile height field at
 * the bang's height `z` or more: a low wall does not muffle it; sound bends
 * round a palm's trunk, so tiles only) — or a roof: a shell bursting on an
 * arcade's roof rings the ears under it, muffled (sim/roofs.ts). The status (content/statuses.ts)
 * holds 1.5 s a unit, then fades at 0.4 a second: a bang at arm's length
 * numbs everything for about 4 s. The audio muffles and rings by the local
 * player's deafness (audio/director.ts); a bot hears less far meanwhile (its
 * hearing mod, sim/bot-senses.ts).
 */
import { smoothstep } from "../../core/math";
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { applyStatus, DEAFENED, type Dose } from "../damage/status";
import { TILES_ONLY } from "../hitscan";
import { clearLine } from "../los";
import { roofBetween } from "../roofs";
import { eyeHeight } from "../stance";
import type { Soldier } from "../state";
import type { BangDef } from "./types";

/** The bang at `distance` m, 0..1 (`walled`: a wall between it and the ears). */
export function bangAt(def: BangDef, distance: number, walled: boolean): number {
  return (1 - smoothstep(def.near, def.far, distance)) * (walled ? def.throughWall : 1);
}

/**
 * A bang at (x, y), `z` up, reaches soldier `s`: `deafened` by its amount, if
 * that is at least `def.min`. The amount dosed (0: none).
 */
export function deafen(ctx: SimContext, s: Soldier, x: number, y: number, z: number, def: BangDef, dose: Dose): number {
  const distance = smath.hypot(x - s.x, y - s.y);
  if (distance >= def.far) return 0;
  const bz = Math.max(z, def.z);
  const ear = eyeHeight(s);
  const walled = !clearLine(ctx.map, x, y, bz, s.x, s.y, ear, TILES_ONLY) || roofBetween(ctx.map, x, y, bz, s.x, s.y, ear);
  const bang = bangAt(def, distance, walled);
  if (bang < def.min) return 0;
  applyStatus(ctx, s, DEAFENED, bang, dose);
  return bang;
}

/** Every living soldier within earshot of a bang at (x, y), `z` up, in roster order. */
export function deafenAround(ctx: SimContext, x: number, y: number, z: number, def: BangDef, dose: Dose): void {
  for (const s of ctx.state.soldiers) if (s.alive) deafen(ctx, s, x, y, z, def, dose);
}
