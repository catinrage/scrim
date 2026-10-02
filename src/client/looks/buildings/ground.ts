/**
 * Buildings, batch 3's looks — walls and ground (the definitions: sim/content/buildings/ground.ts).
 */
import { GROUND } from "../../../sim/content/buildings/ground";
import type { IconDef } from "../types";
import type { BuildingLooksBatch } from "./index";
import { siteModel } from "./model-kit";
import type { BuildingLook } from "./types";

/** A circle as a path (clockwise, or the other way to cut a hole: the glyphs fill even-odd). */
const circle = (cx: number, cy: number, r: number, cw = true): string =>
  `M${cx} ${cy - r}A${r} ${r} 0 1 ${cw ? 1 : 0} ${cx} ${cy + r}A${r} ${r} 0 1 ${cw ? 1 : 0} ${cx} ${cy - r}Z`;

/** A stuffed bag side on: a rectangle `w` × `h` from (x, y), its ends rounded. */
const bag = (x: number, y: number, w: number, h: number): string => {
  const r = h / 2;
  return `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
};

const ICONS: readonly IconDef[] = [
  {
    // A sandbag berm side on: three courses in a running bond, the top one a bag short at each end.
    id: "sandbags",
    path: [
      ...[0, 1, 2, 3].map((i) => bag(8.6 + i * 11.9, 14, 11.1, 5.2)),
      ...[0, 1, 2].map((i) => bag(14.5 + i * 11.9, 8.2, 11.1, 5.2)),
      ...[0, 1].map((i) => bag(20.4 + i * 11.9, 2.4, 11.1, 5.2)),
    ].join(""),
  },
  {
    // A blast wall end on to its run: two cast panels on their splayed feet, a seam between them, the tie holes,
    // the lifting eyes on top.
    id: "blast-wall",
    path: [
      "M17 2.2H31.2V15.8H33V19.4H12.4V15.8H17Z",
      "M32.8 2.2H47V15.8H51.6V19.4H31V15.8H32.8Z",
      circle(21, 6, 0.9, false),
      circle(27.2, 6, 0.9, false),
      circle(21, 11.4, 0.9, false),
      circle(27.2, 11.4, 0.9, false),
      circle(36.8, 6, 0.9, false),
      circle(43, 6, 0.9, false),
      circle(36.8, 11.4, 0.9, false),
      circle(43, 11.4, 0.9, false),
      "M22.6 2.2V0.6H25.6V2.2H24.6V1.4H23.6V2.2Z",
      "M38.4 2.2V0.6H41.4V2.2H40.4V1.4H39.4V2.2Z",
    ].join(""),
  },
];

const SITES = GROUND.buildings.map((d) => siteModel(`${d.id}-site`, d.geometry.length, d.geometry.width));

const BUILDING_LOOKS: readonly BuildingLook[] = [
  { id: "sandbags", icon: "sandbags", site: "sandbags-site", shadow: [], contact: 0, surface: "canvas", char: 0, flames: 0 },
  { id: "blast-wall", icon: "blast-wall", site: "blast-wall-site", shadow: [], contact: 0, surface: "metal", char: 0, flames: 0 },
];

/** Batch 3: walls and ground. */
export const GROUND_LOOKS: BuildingLooksBatch = {
  id: "ground",
  icons: ICONS,
  models: [...SITES],
  buildings: BUILDING_LOOKS,
};
