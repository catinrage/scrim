/**
 * The flashbang (the flashbang rework, docs/ROADMAP.md; foundation §3.4): a
 * pop is two effects, each a status on everyone it reaches.
 *
 * - **Light** → `blinded`, for each living soldier who could see the flash
 *   (`lineOfSight` from it to their eyes, at their stance's height: a wall,
 *   a tall block or dense smoke between blocks it all). It is direct glare —
 *   by how directly they faced it (`flashFacing`) and how close it was —
 *   and reflected glare — by distance only, and much stronger where the
 *   flash went off indoors or under cover (`enclosureAt`: a roof over it,
 *   walls close round it) than in the open — together (1 − (1 − d)(1 − r)).
 *   So facing away no longer spares you: a flash at your back in the open
 *   leaves ~40 %, in a room ~80 %. The whiteout holds FLASH.holdMax × a²
 *   seconds, then fades at the status's decay: a full one ~3 s white, a
 *   partial one briefly (`blindHoldFor`).
 * - **Bang** → `deafened` (ringing, muffled hearing: the audio; a bot hears
 *   less) and, close, `dazed` (a moment's worse aim and turn): by distance
 *   only, whatever way you face, weaker through walls (`flashBang`).
 *
 * The `blind` event still announces the light (the effects' afterimage and
 * glint, the bots' memory of where it went off); the statuses announce
 * themselves (`status`, with where they came from).
 *
 * It is the `flash` payload (foundation §3.6): its numbers — the light, the
 * surroundings' rays and the bang — are its definition's (`FlashPayload`;
 * the flashbang's are FLASHBANG_POP, content/projectiles.ts).
 */
import { smoothstep } from "../../core/math";
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { applyStatus, BLINDED, DAZED } from "../damage/status";
import type { GameMap } from "../game-map";
import { TILES_ONLY, traceLine } from "../hitscan";
import { lineOfSight } from "../los";
import { roofBetween } from "../roofs";
import { eyeHeight } from "../stance";
import { lineBlockers } from "../world/blockers";
import { bangAt, deafen } from "./bang";
import type { PayloadSource } from "./payloads";
import type { EncloseDef, FlashBangDef, FlashLightDef, FlashPayload } from "./types";

/** Direct glare's share by facing (`c`: the cosine between the aim and the way to the flash): 1 at it, ~0.45 side-on, 0 from ~120° off. */
export function flashFacing(c: number): number {
  return smath.pow(smoothstep(-0.5, 1, c), 0.6);
}

/** Direct glare, 0..1: facing the flash at `c` from `distance` m. */
export const directGlare = (light: FlashLightDef, c: number, distance: number): number => flashFacing(c) * (1 - smoothstep(light.near, light.far, distance));

/** Reflected glare, 0..1: from `distance` m, where the flash's surroundings are `enclosure` (0 open .. 1 a room). */
export function reflectedGlare(light: FlashLightDef, distance: number, enclosure: number): number {
  const reach = 1 - smoothstep(light.reflectNear, light.reflectFar, distance);
  return (light.reflectOpen + (light.reflectIn - light.reflectOpen) * enclosure) * reach;
}

/** The light that reaches a soldier who can see the flash, 0..1: direct and reflected glare together. */
export function flashLight(light: FlashLightDef, c: number, distance: number, enclosure: number): number {
  const d = directGlare(light, c, distance);
  const r = reflectedGlare(light, distance, enclosure);
  return Math.min(1, Math.max(0, 1 - (1 - d) * (1 - r)));
}

/** Seconds a whiteout of `amount` holds before it fades: a whole one `holdMax`, a partial one far less. */
export const blindHoldFor = (light: FlashLightDef, amount: number): number => light.holdMax * amount * amount;

/** The bang at `distance` m, 0..1 (`walled`: a wall between the flash and the ears). */
export const flashBang = (bang: FlashBangDef, distance: number, walled: boolean): number => bangAt(bang, distance, walled);

/** The daze a bang of `amount` leaves, 0..1: only close. */
export const dazeOf = (bang: FlashBangDef, amount: number): number => Math.max(0, (amount - bang.dazeFrom) / (1 - bang.dazeFrom));

/**
 * How enclosed the flash's surroundings are, 0 (open ground) .. 1 (a room, an
 * arcade): the roof over it (the covered share of the 3 × 3 tiles round it)
 * and the walls close round it (`def.rays` rays at `def.z` through the tiles —
 * a palm's trunk is no wall —, each wall met within `reach` counting by how
 * close: one wall hardly, a corner half, a room whole), together.
 */
export function enclosureAt(map: GameMap, def: EncloseDef, x: number, y: number): number {
  let roof = 0;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (map.isCovered(tx + dx, ty + dy)) roof++;
  roof /= 9;
  let walls = 0;
  for (let i = 0; i < def.rays; i++) {
    const a = ((i + 0.5) / def.rays) * Math.PI * 2;
    const hit = traceLine(map, x, y, def.z, smath.cos(a), smath.sin(a), 0, def.reach, TILES_ONLY);
    if (hit) walls += 1 - smoothstep(def.near, def.reach, hit.t);
  }
  const closed = smoothstep(def.from, def.full, walls / def.rays);
  return Math.min(1, 1 - (1 - roof) * (1 - closed));
}

/** A flashbang pops at `at`: light for those who see it, the bang for everyone near. */
export function popFlash(ctx: SimContext, at: PayloadSource, def: FlashPayload): void {
  const st = ctx.state;
  ctx.emit("flash", { grenadeId: at.id, ownerId: at.owner, x: at.x, y: at.y, z: at.z, item: at.item });
  const oz = at.z + def.lift;
  const enclosure = enclosureAt(ctx.map, def.enclose, at.x, at.y);
  const dose = { source: at.item, by: at.owner, fromX: at.x, fromY: at.y };
  for (const s of st.soldiers) {
    if (!s.alive || s.hidden) continue;
    const dx = at.x - s.x;
    const dy = at.y - s.y;
    const distance = smath.hypot(dx, dy);
    const eye = eyeHeight(s);
    // Light: only to eyes that see the flash (blocked by walls, solid hulls, roofs, posts, and dense smoke).
    if (!roofBetween(ctx.map, at.x, at.y, oz, s.x, s.y, eye) && lineOfSight(ctx.map, ctx.world.sightBlockers(), at.x, at.y, s.x, s.y, oz, eye, lineBlockers(ctx.world, { skip: s.seat }))) {
      const c = distance > 1e-6 ? (dx * smath.cos(s.aim) + dy * smath.sin(s.aim)) / distance : 1;
      const light = flashLight(def.light, c, distance, enclosure);
      if (light >= def.light.min) {
        applyStatus(ctx, s, BLINDED, light, { ...dose, hold: blindHoldFor(def.light, light) });
        ctx.emit("blind", { soldierId: s.id, amount: light, fromX: at.x, fromY: at.y });
      }
    }
    // Bang: `deafened` by distance, whichever way it faces, half through a wall (sim/projectiles/bang.ts); close, a daze too.
    const daze = dazeOf(def.bang, deafen(ctx, s, at.x, at.y, oz, def.bang, dose));
    if (daze > 0) applyStatus(ctx, s, DAZED, daze, dose);
  }
}
