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
 */
import { smoothstep } from "../core/math";
import type { SimContext } from "./context";
import { applyStatus, BLINDED, DAZED, DEAFENED } from "./damage/status";
import type { ProjectileEntity } from "./grenades";
import { TILES_ONLY, traceLine } from "./hitscan";
import type { GameMap } from "./game-map";
import { clearLine, lineOfSight } from "./los";
import { eyeHeight } from "./stance";

export const FLASH = {
  /** The flash's height above the grenade (m). */
  lift: 0.2,
  /** Direct glare: whole up to `near` (m), none from `far` (straight at it; less the more it is to the side). */
  near: 3,
  far: 18,
  /** Reflected glare in the open and fully enclosed (a room, under a roof), at arm's length. */
  reflectOpen: 0.42,
  reflectIn: 0.85,
  /** Reflected glare: whole up to `reflectNear`, none from `reflectFar` (m). */
  reflectNear: 1.5,
  reflectFar: 14,
  /** Seconds a whole whiteout holds before it fades (× the amount squared: a partial one is brief). */
  holdMax: 3,
  /** Weaker than this does nothing. */
  min: 0.03,
} as const;

/** How the flash's surroundings are judged (`enclosureAt`): rays round it, how far, at what height. */
export const ENCLOSE = {
  rays: 16,
  /** A wall this close counts whole, one at `reach` not at all (m). */
  near: 2,
  reach: 6,
  /** The rays' height (m): walls reflect, a knee-high block under it hardly. */
  z: 1,
  /** The walls' share (0..1 of the rays, weighted) that starts to count, and that is a room: one wall is not "indoors". */
  from: 0.2,
  full: 0.9,
} as const;

export const BANG = {
  /** Whole up to `near` (m), none from `far`. */
  near: 2,
  far: 16,
  /** Through a wall (the height field between the flash and the ears): this share. */
  throughWall: 0.5,
  /** Past this, the bang dazes too: a daze of (bang − dazeFrom) / (1 − dazeFrom). */
  dazeFrom: 0.4,
  /** Weaker than this deafens nobody. */
  min: 0.05,
  /** The bang's height for the wall test (m): at ear level a low wall does not muffle it, a wall does. */
  z: 1,
} as const;

/** Direct glare's share by facing (`c`: the cosine between the aim and the way to the flash): 1 at it, ~0.45 side-on, 0 from ~120° off. */
export function flashFacing(c: number): number {
  return Math.pow(smoothstep(-0.5, 1, c), 0.6);
}

/** Direct glare, 0..1: facing the flash at `c` from `distance` m. */
export const directGlare = (c: number, distance: number): number => flashFacing(c) * (1 - smoothstep(FLASH.near, FLASH.far, distance));

/** Reflected glare, 0..1: from `distance` m, where the flash's surroundings are `enclosure` (0 open .. 1 a room). */
export function reflectedGlare(distance: number, enclosure: number): number {
  const reach = 1 - smoothstep(FLASH.reflectNear, FLASH.reflectFar, distance);
  return (FLASH.reflectOpen + (FLASH.reflectIn - FLASH.reflectOpen) * enclosure) * reach;
}

/** The light that reaches a soldier who can see the flash, 0..1: direct and reflected glare together. */
export function flashLight(c: number, distance: number, enclosure: number): number {
  const d = directGlare(c, distance);
  const r = reflectedGlare(distance, enclosure);
  return Math.min(1, Math.max(0, 1 - (1 - d) * (1 - r)));
}

/** Seconds a whiteout of `amount` holds before it fades: a whole one FLASH.holdMax, a partial one far less. */
export const blindHoldFor = (amount: number): number => FLASH.holdMax * amount * amount;

/** The bang at `distance` m, 0..1 (`walled`: a wall between the flash and the ears). */
export function flashBang(distance: number, walled: boolean): number {
  return (1 - smoothstep(BANG.near, BANG.far, distance)) * (walled ? BANG.throughWall : 1);
}

/** The daze a bang leaves, 0..1: only close. */
export const dazeOf = (bang: number): number => Math.max(0, (bang - BANG.dazeFrom) / (1 - BANG.dazeFrom));

/**
 * How enclosed the flash's surroundings are, 0 (open ground) .. 1 (a room, an
 * arcade): the roof over it (the covered share of the 3 × 3 tiles round it)
 * and the walls close round it (rays at ENCLOSE.z through the tiles — a palm's
 * trunk is no wall —, each wall met within `reach` counting by how close:
 * one wall hardly, a corner half, a room whole), together.
 */
export function enclosureAt(map: GameMap, x: number, y: number): number {
  let roof = 0;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (map.isCovered(tx + dx, ty + dy)) roof++;
  roof /= 9;
  let walls = 0;
  for (let i = 0; i < ENCLOSE.rays; i++) {
    const a = ((i + 0.5) / ENCLOSE.rays) * Math.PI * 2;
    const hit = traceLine(map, x, y, ENCLOSE.z, Math.cos(a), Math.sin(a), 0, ENCLOSE.reach, TILES_ONLY);
    if (hit) walls += 1 - smoothstep(ENCLOSE.near, ENCLOSE.reach, hit.t);
  }
  const closed = smoothstep(ENCLOSE.from, ENCLOSE.full, walls / ENCLOSE.rays);
  return Math.min(1, 1 - (1 - roof) * (1 - closed));
}

/** A flashbang pops: light for those who see it, the bang for everyone near. */
export function popFlash(ctx: SimContext, g: ProjectileEntity): void {
  const st = ctx.state;
  ctx.emit("flash", { grenadeId: g.id, ownerId: g.owner, x: g.x, y: g.y, z: g.z });
  const oz = g.z + FLASH.lift;
  const enclosure = enclosureAt(ctx.map, g.x, g.y);
  const dose = { source: g.item, by: g.owner, fromX: g.x, fromY: g.y };
  for (const s of st.soldiers) {
    if (!s.alive) continue;
    const dx = g.x - s.x;
    const dy = g.y - s.y;
    const distance = Math.hypot(dx, dy);
    const eye = eyeHeight(s);
    // Light: only to eyes that see the flash (where its stance holds them: a crouched soldier behind a low wall may be shielded).
    if (lineOfSight(ctx.map, st.smokes, g.x, g.y, s.x, s.y, oz, eye)) {
      const c = distance > 1e-6 ? (dx * Math.cos(s.aim) + dy * Math.sin(s.aim)) / distance : 1;
      const light = flashLight(c, distance, enclosure);
      if (light >= FLASH.min) {
        applyStatus(ctx, s, BLINDED, light, { ...dose, hold: blindHoldFor(light) });
        ctx.emit("blind", { soldierId: s.id, amount: light, fromX: g.x, fromY: g.y });
      }
    }
    // Bang: by distance, whichever way it faces; a wall between muffles it (tiles only: sound bends round a trunk).
    const walled = !clearLine(ctx.map, g.x, g.y, Math.max(oz, BANG.z), s.x, s.y, eye, TILES_ONLY);
    const bang = flashBang(distance, walled);
    if (bang < BANG.min) continue;
    applyStatus(ctx, s, DEAFENED, bang, dose);
    const daze = dazeOf(bang);
    if (daze > 0) applyStatus(ctx, s, DAZED, daze, dose);
  }
}
