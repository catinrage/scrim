/**
 * Heat melts the snow (the fix round; the user: "any source of heat, like fire
 * or explosion should melt snow", and "laser beam generates massive heat, so
 * it should be counted as heat source and melt the snow on its way"): what is
 * hot, where and how much, as stamps for the melt map (render/melt.ts; the
 * model in render/melt-layout.ts), which the scene's snow reads — a melted
 * patch is bare, wet, dark ground that whitens again from its edge in while it
 * keeps snowing (glsl/weather-surface.ts applySnow).
 *
 * Heat comes from what the sim already has, by data, never by id:
 *  - a blast (every `explode`): a quick round melt, `HEAT.blast.share` of its
 *    radius, grown over `HEAT.blast.grow` s;
 *  - an area whose definition is hot (`AreaDef.heat`: a fire's pool, a fire
 *    patch, a flare) round itself, `heat` × its radius as it is now (swelling,
 *    fading) × its strength, while it burns;
 *  - a soldier wearing a hot status (`StatusDef.heat`: burning) round itself;
 *  - a vehicle on fire and a wreck still burning, round its hull;
 *  - a beam (every `beam`: the laser rifle's): a thin strip on the ground
 *    under its whole stretch, and a wider spot where it strikes.
 * The system (client/systems/snow-melt.ts) sends them only while snow lies.
 */
import type { MeltStamp } from "../render/frame";
import { AREA, areaExtent } from "../sim/areas/area";
import type { AreaEntity } from "../sim/areas/types";
import { AREAS, STATUSES, VEHICLES } from "../sim/content";
import type { SimEventMap } from "../sim/events";
import { VEHICLE } from "../sim/vehicles/vehicle";
import { WRECK } from "../sim/vehicles/wreck";
import { VEHICLE_STATE } from "../sim/vehicles/types";
import type { WorldRead } from "../sim/context";
import { GROUND } from "./weather";
import type { Known, KnownState } from "../sim/known";

/** How the heat sources melt (a melt of 1: bare now; more: bare that many regrowths less one before the snow comes back). */
export const HEAT = {
  /** A blast: this share of its radius (m, at most `max`), grown over `grow` s; none from higher than `top` m. */
  blast: { share: 0.6, max: 5, grow: 0.25, melt: 1.8, top: 3 },
  /** A hot area and a hot status: kept bare while they burn, and a little after. */
  area: { melt: 1.3 },
  status: { melt: 1.2 },
  /** A vehicle on fire or a burning wreck: this share of its hull's half diagonal, past its sides. */
  hull: { share: 1.25, melt: 1.3 },
  /** A beam: `strip` m either side of the line under it, `strike` m round where it strikes; none higher than `top` m. */
  beam: { strip: 0.16, strike: 0.5, melt: 1.1, top: 3 },
  /** Nothing to melt under this snow cover (the ground's memory, client/weather.ts). */
  minCover: 0.02,
} as const;

/**
 * A bare patch whitens again as fast as open ground whitens from nothing (GROUND.settling: about 90 s of full snow
 * to two thirds): the regrowth clock runs at this rate × the snowfall (1/s at full snow).
 */
export const REGROW_RATE = GROUND.settling * 1.2;

/** The regrowth clock after `dt` game seconds of `snow` (0..1): it runs only while it snows. */
export const stepClock = (clock: number, snow: number, dt: number): number => clock + Math.max(0, snow) * Math.max(0, dt) * REGROW_RATE;

const disc = (x: number, y: number, r: number, melt: number): MeltStamp => ({ x, y, x2: x, y2: y, r, melt });

/** A blast's round melt, `grown` 0..1 of the way (null: too high above the ground to reach it, or too small). */
export function blastMelt(e: Readonly<Pick<SimEventMap["explode"], "x" | "y" | "z" | "radius">>, grown = 1): MeltStamp | null {
  const B = HEAT.blast;
  if (e.z > B.top) return null;
  const r = Math.min(B.max, e.radius * B.share) * (1 - e.z / (B.top * 2)) * Math.min(1, Math.max(0, grown));
  return r > 0.05 ? disc(e.x, e.y, r, B.melt) : null;
}

/** A beam's stretch: the strip under it and, where it strikes something, the wider spot there (into `out`). */
export function beamMelt(e: Readonly<SimEventMap["beam"]>, out: MeltStamp[]): void {
  const B = HEAT.beam;
  if (Math.min(e.z0, e.z1) > B.top) return;
  out.push({ x: e.x0, y: e.y0, x2: e.x1, y2: e.y1, r: B.strip, melt: B.melt });
  if (e.end !== "range" && e.end !== "portal" && e.z1 <= B.top) out.push(disc(e.x1, e.y1, B.strike, B.melt));
}

/** Everything in the world hot now — areas, soldiers, vehicles and wrecks on fire — as melt stamps (into `out`). */
export function heatNow(sim: { readonly state: KnownState; readonly world: WorldRead }, out: MeltStamp[]): MeltStamp[] {
  for (const a of sim.world.all(AREA)) areaMelt(a, out);
  for (const s of sim.state.soldiers) {
    if (!s.alive) continue;
    let r = 0;
    for (const st of s.status) r = Math.max(r, STATUSES.find(st.id)?.heat ?? 0);
    if (r > 0) out.push(disc(s.x, s.y, r, HEAT.status.melt));
  }
  for (const v of sim.world.all(VEHICLE)) if (v.state === VEHICLE_STATE.Burning) hullMelt(v.x, v.y, v.def, out);
  for (const w of sim.world.all(WRECK)) {
    const def = VEHICLES.find(w.def);
    if (def && w.age <= def.wreck.burn) hullMelt(w.x, w.y, w.def, out);
  }
  return out;
}

/** A hot area's melt round itself, as big as it is now. */
function areaMelt(a: Readonly<Known<AreaEntity>>, out: MeltStamp[]): void {
  const heat = AREAS.find(a.def)?.heat ?? 0;
  if (heat <= 0 || a.strength <= 0) return;
  const r = areaExtent(a).radius * heat * Math.min(1, a.strength);
  if (r > 0.05) out.push(disc(a.x, a.y, r, HEAT.area.melt));
}

/** A burning hull's melt round it. */
function hullMelt(x: number, y: number, def: string, out: MeltStamp[]): void {
  const v = VEHICLES.find(def);
  if (!v) return;
  out.push(disc(x, y, (Math.hypot(v.hull.length, v.hull.width) / 2) * HEAT.hull.share, HEAT.hull.melt));
}
