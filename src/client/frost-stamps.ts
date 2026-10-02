/**
 * What an area leaves on the ground, stamped (surfaces: client/looks/area-looks.ts `IceLook`, `WaterLook`): an ice
 * pool's sheet into the snow layer, a pool of water onto the wet ground — what is covered, where and how much, as
 * stamps for the melt map's second channel (render/melt.ts; the model in render/melt-layout.ts), which the scene
 * reads under any sky (glsl/weather-surface.ts `stampAt`).
 *
 * A sheet or a pool lies only where its area floods (sim/areas/flood.ts: never past a wall, never onto a crate): a
 * stamp a flooded tile, each wide enough to close over its neighbours' and pulled in from the rim so that together
 * they fill the area's disc as it is now (swelling out from where it broke) and nothing past it. They are laid again
 * every frame while the area lasts — as whole as it is: thinner as it melts, drains or fades — and thin away by
 * themselves once it is gone (the frost clock, FROST_FADE s a unit). Pure: the system
 * (client/systems/arcana/ground-stamps.ts) keeps the clock.
 */
import type { MeltStamp } from "../render/frame";
import { areaExtent } from "../sim/areas/area";
import { floodHas } from "../sim/areas/flood";
import type { AreaEntity } from "../sim/areas/types";
import type { SmokeExtent } from "../sim/smoke";
import { WATER_DEEP } from "../render/melt-layout";
import type { Known } from "../sim/known";

/**
 * A tile's stamp reaches this far from where it is laid (m): past the tile's corners with room for the stamp's ragged
 * reach, so four tiles' stamps leave no hole where they meet — and never past a wall a tile thick.
 */
export const ICE_STAMP_REACH = 1.25;
/** How fast a sheet comes in as its area appears: whole at this share of the area's density. */
const WHOLE_AT = 0.7;
/** How deep a pool of water is stamped at its fullest (the map's water: past 1 it stands; render/melt-layout.ts). */
const POOL_DEPTH = WATER_DEEP;

const extent: SmokeExtent = { radius: 0, density: 0 };

/**
 * The frost stamps of area `a` this frame (into `out`), its sheet reaching `reach` × its radius now: one for every
 * tile it floods that its disc touches, pulled in so it ends at the disc's rim, as whole as the area is. How many.
 */
export function iceStamps(a: Readonly<Known<AreaEntity>>, reach: number, out: MeltStamp[]): number {
  areaExtent(a, extent);
  return tileStamps(a, extent.radius * reach, Math.min(1, Math.max(0, a.strength)) * Math.min(1, extent.density / WHOLE_AT), out);
}

/**
 * The water stamps of area `a` this frame (into `out`), the same way: as deep as the area is whole — standing at its
 * fullest, draining to wet ground and drying as it thins (each stamp shallower toward its edge: a pool with a wet rim).
 */
export function waterStamps(a: Readonly<Known<AreaEntity>>, reach: number, out: MeltStamp[]): number {
  areaExtent(a, extent);
  return tileStamps(a, extent.radius * reach, POOL_DEPTH * Math.min(1, Math.max(0, a.strength)) * extent.density, out);
}

/** A stamp of `whole` for every tile `a` floods that the disc of radius `R` round it touches, ending at the disc's rim. */
function tileStamps(a: Readonly<Known<AreaEntity>>, R: number, whole: number, out: MeltStamp[]): number {
  if (R <= 0.05 || whole <= 0.01) return 0;
  const f = a.flood;
  const r = Math.min(ICE_STAMP_REACH, R);
  const inner = Math.max(0, R - r);
  let n = 0;
  for (let j = 0; j < f.h; j++) {
    for (let i = 0; i < f.w; i++) {
      const tx = f.x0 + i;
      const ty = f.y0 + j;
      if (!floodHas(f, tx, ty)) continue;
      const dx = tx + 0.5 - a.x;
      const dy = ty + 0.5 - a.y;
      const d = Math.hypot(dx, dy);
      // A tile the disc does not touch: its nearest point is past the rim.
      if (d - Math.SQRT1_2 > R) continue;
      // Pulled in toward the heart so the stamp ends at the rim — unless that takes it off the flood (a tile reached
      // round a corner): then it stays on its tile, no wider than the tile's own reach.
      const k = d > inner ? inner / Math.max(d, 1e-6) : 1;
      let x = a.x + dx * k;
      let y = a.y + dy * k;
      let size = r;
      if (k < 1 && !floodHas(f, Math.floor(x), Math.floor(y))) {
        x = tx + 0.5;
        y = ty + 0.5;
        size = Math.min(r, Math.max(Math.SQRT1_2, R - d + 0.5));
      }
      out.push({ x, y, x2: x, y2: y, r: size, melt: whole });
      n++;
    }
  }
  return n;
}
