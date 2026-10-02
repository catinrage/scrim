/**
 * Buildings, batch 3's looks — walls and ground (the definitions: sim/content/buildings/ground.ts).
 */
import { GROUND } from "../../../sim/content/buildings/ground";
import type { IconDef } from "../types";
import type { BuildingLooksBatch } from "./index";
import { siteModel } from "./model-kit";
import type { BuildingLook } from "./types";
import { WIRE_MODEL, WIRE_WRECK } from "./wire-models";

const P = (x: number, y: number, z: number) => ({ x, y, z });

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
  {
    // A team gate face on: two posts, the leaf between them half slid into the left one, its plate ribbed, a lamp
    // on each post's head.
    id: "team-gate",
    path: [
      "M14 3H19.6V19.4H14Z",
      "M44.4 3H50V19.4H44.4Z",
      circle(16.8, 1.7, 1.2),
      circle(47.2, 1.7, 1.2),
      "M20.8 5H34V18.4H20.8Z",
      "M23 7V16.4H24.4V7ZM27 7V16.4H28.4V7ZM31 7V16.4H32.4V7Z",
      "M35.6 17.4H43.2V18.6H35.6Z",
    ].join(""),
  },
  {
    // Concertina wire side on: five loops overlapping between two pickets, barbs on the loops.
    id: "barbed-wire",
    path: [
      "M9 4H11V19.4H9Z",
      "M53 4H55V19.4H53Z",
      ...[0, 1, 2, 3, 4].map((i) => `${circle(16 + i * 8, 11.4, 6.6)}${circle(16 + i * 8, 11.4, 5.4, false)}`),
      ...[0, 1, 2, 3, 4].map((i) => `M${14.8 + i * 8} 2.8H${17.2 + i * 8}V5.6H${14.8 + i * 8}ZM${14.8 + i * 8} 17.2H${17.2 + i * 8}V20H${14.8 + i * 8}Z`),
    ].join(""),
  },
];

const SITES = GROUND.buildings.map((d) => siteModel(`${d.id}-site`, d.geometry.length, d.geometry.width));

const BUILDING_LOOKS: readonly BuildingLook[] = [
  // (in the buildings' order: tests/build-looks.test.ts)
  { id: "sandbags", icon: "sandbags", site: "sandbags-site", shadow: [], contact: 0, surface: "canvas", char: 0, flames: 0 },
  { id: "blast-wall", icon: "blast-wall", site: "blast-wall-site", shadow: [], contact: 0, surface: "metal", char: 0, flames: 0 },
  { id: "team-gate", icon: "team-gate", site: "team-gate-site", shadow: [], contact: 0, surface: "metal", char: 0, flames: 0 },
  {
    id: "barbed-wire",
    icon: "barbed-wire",
    model: WIRE_MODEL.id,
    site: "barbed-wire-site",
    wreck: WIRE_WRECK.id,
    // The coils, low and long.
    shadow: [{ a: P(-0.45, 0, 0.35), b: P(0.45, 0, 0.35), r: 0.3 }],
    contact: 0.25,
    surface: "metal",
    char: 0.1,
    flames: 0,
  },
];

/** Batch 3: walls and ground. */
export const GROUND_LOOKS: BuildingLooksBatch = {
  id: "ground",
  icons: ICONS,
  models: [...SITES, WIRE_MODEL, WIRE_WRECK],
  buildings: BUILDING_LOOKS,
};
