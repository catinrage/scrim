/**
 * The tiles a building roofs with a cloth of its own (Buildings: a tent — `ObjectGeometry.roof` with a canvas in its
 * look): the roof layer (client/systems/roofs.ts) leaves them out, as it leaves out the tiles an awning hangs over —
 * the canvas is their cover, drawn by itself (client/build/canvas.ts).
 */
import { buildings } from "../../sim/build/building";
import { boxOf, tilesIn } from "../../sim/build/geometry";
import { BUILDINGS } from "../../sim/content";
import type { SimView } from "../../sim/view";
import { obb } from "../../sim/world/obb";
import { BUILDING_LOOKS } from "../looks/buildings";

const box = obb();

/** The middle of every tile under a standing building's own canvas. */
export function canvasTiles(sim: Pick<SimView, "world">): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const e of buildings(sim)) {
    const def = BUILDINGS.get(e.def);
    if (e.progress < 1 || def.geometry.kind !== "object" || !def.geometry.roof || !BUILDING_LOOKS.find(e.def)?.canvas) continue;
    tilesIn(boxOf(def, e, box), (tx, ty) => void out.push({ x: tx + 0.5, y: ty + 0.5 }));
  }
  return out;
}
