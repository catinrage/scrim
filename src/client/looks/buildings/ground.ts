/**
 * Buildings, batch 3's looks — walls and ground (the definitions: sim/content/buildings/ground.ts).
 */
import { GROUND } from "../../../sim/content/buildings/ground";
import type { IconDef } from "../types";
import type { BuildingLooksBatch } from "./index";
import { siteModel } from "./model-kit";
import { GATE_MODEL, GATE_MODELS, GATE_WRECK } from "./gate-models";
import { PAD_ENTRANCE_MODEL, PAD_EXIT_MODEL, PAD_WRECK } from "./pad-models";
import { SANDBAG_DAMAGE, SANDBAG_GHOST, SANDBAG_MODELS, SANDBAG_TOP_A, SANDBAG_TOP_B, SANDBAG_TOP_C, SANDBAG_WRECK } from "./sandbag-models";
import { TOWER_MODEL, TOWER_WRECK } from "./tower-models";
import type { BuildingLook } from "./types";
import { WALL_DAMAGE, WALL_GHOST, WALL_MODELS, WALL_SITE, WALL_TOP, WALL_WRECK } from "./wall-models";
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
    // A watchtower side on: four legs braced corner to corner, the deck, the boarded parapet on its posts, the
    // ladder up its left, a pennant on its right post.
    id: "watchtower",
    path: [
      "M22 8.4H24V19.4H22ZM40 8.4H42V19.4H40Z",
      "M24.4 18.6L39.2 10.2L39.9 11.4L25.1 19.8ZM39.6 18.6L24.8 10.2L24.1 11.4L38.9 19.8Z",
      "M20.4 7H43.6V8.6H20.4Z",
      "M21.4 1.6H42.6V6.4H21.4ZM23 3.2V4.8H41V3.2Z",
      "M14.2 19.4L19 4.4H20.4L15.6 19.4ZM16.3 15.4H19.6V16.4H16ZM17.6 11.4H20.4V12.4H17.3ZM18.9 7.4H20.6V8.4H18.6Z",
      "M43.4 0H44.4V2.4H43.4ZM44.4 0H49.6L47.6 1.2L49.6 2.4H44.4Z",
    ].join(""),
  },
  {
    // A teleporter's entrance side on: the plate on its feet, two pylons leaning in, three arrows coming down into it.
    id: "pad-entrance",
    path: [
      "M12 15.4H52V17.8H12ZM14 17.8H19V19.6H14ZM45 17.8H50V19.6H45Z",
      "M14.6 15.4L19.6 6.4L21.4 7.4L17 15.4ZM49.4 15.4L44.4 6.4L42.6 7.4L47 15.4Z",
      "M24 13.2H40V14.6H24Z",
      ...[25, 32, 39].map((x, i) => `M${x - 0.9} ${0.4 + (i === 1 ? 0 : 1.6)}H${x + 0.9}V${6.4 + (i === 1 ? 0 : 1.6)}H${x + 2.6}L${x} ${10.2 + (i === 1 ? 0 : 1.6)}L${x - 2.6} ${6.4 + (i === 1 ? 0 : 1.6)}H${x - 0.9}Z`),
    ].join(""),
  },
  {
    // Its exit: the same pad, the arrows going up out of it.
    id: "pad-exit",
    path: [
      "M12 15.4H52V17.8H12ZM14 17.8H19V19.6H14ZM45 17.8H50V19.6H45Z",
      "M14.6 15.4L19.6 6.4L21.4 7.4L17 15.4ZM49.4 15.4L44.4 6.4L42.6 7.4L47 15.4Z",
      "M24 13.2H40V14.6H24Z",
      ...[25, 32, 39].map((x, i) => `M${x} ${0.4 + (i === 1 ? 0 : 1.6)}L${x + 2.6} ${4.2 + (i === 1 ? 0 : 1.6)}H${x + 0.9}V${10.2 + (i === 1 ? 0 : 1.6)}H${x - 0.9}V${4.2 + (i === 1 ? 0 : 1.6)}H${x - 2.6}Z`),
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

/** The site of each: stakes and tape round its footprint — but the wall's, which is its shuttering (wall-models.ts). */
const SITES = GROUND.buildings.filter((d) => d.id !== "blast-wall").map((d) => siteModel(`${d.id}-site`, d.geometry.length, d.geometry.width));

const BUILDING_LOOKS: readonly BuildingLook[] = [
  // (in the buildings' order: tests/build-looks.test.ts)
  {
    id: "sandbags",
    icon: "sandbags",
    // Its tiles are the level's own sandbags: what is drawn of it is what lies on them.
    dress: "top",
    model: SANDBAG_TOP_A.id,
    variants: [SANDBAG_TOP_B.id, SANDBAG_TOP_C.id],
    damage: SANDBAG_DAMAGE.id,
    ghost: SANDBAG_GHOST.id,
    site: "sandbags-site",
    wreck: SANDBAG_WRECK.id,
    shadow: [],
    contact: 0.3,
    surface: "sand",
    char: 0,
    flames: 0,
  },
  {
    id: "blast-wall",
    icon: "blast-wall",
    dress: "top",
    model: WALL_TOP.id,
    damage: WALL_DAMAGE.id,
    ghost: WALL_GHOST.id,
    site: WALL_SITE.id,
    wreck: WALL_WRECK.id,
    shadow: [],
    contact: 0.3,
    surface: "concrete",
    char: 0.15,
    flames: 0,
  },
  {
    id: "team-gate",
    icon: "team-gate",
    // Its tile is the level's own steel; the frame stands round it, its leaves slide along the wall.
    dress: "frame",
    yaw: Math.PI / 2,
    model: GATE_MODEL.id,
    site: "team-gate-site",
    wreck: GATE_WRECK.id,
    shadow: [],
    contact: 0.3,
    surface: "metal",
    plate: true,
    char: 0.45,
    flames: 0,
  },
  {
    id: "barbed-wire",
    icon: "barbed-wire",
    model: WIRE_MODEL.id,
    site: "barbed-wire-site",
    wreck: WIRE_WRECK.id,
    // The coils, low and long: wire throws little shade — a line each, and its pickets'.
    shadow: [
      { a: P(-0.5, -0.24, 0.3), b: P(0.5, -0.24, 0.3), r: 0.03 },
      { a: P(-0.5, 0.24, 0.3), b: P(0.5, 0.24, 0.3), r: 0.03 },
      { a: P(-0.5, 0, 0.72), b: P(0.5, 0, 0.72), r: 0.03 },
      { a: P(-0.47, 0, 0.05), b: P(-0.47, 0, 0.98), r: 0.03 },
      { a: P(0.47, 0, 0.05), b: P(0.47, 0, 0.98), r: 0.03 },
    ],
    contact: 0.2,
    surface: "metal",
    char: 0.1,
    flames: 0,
  },
  {
    id: "watchtower",
    icon: "watchtower",
    model: TOWER_MODEL.id,
    site: "watchtower-site",
    wreck: TOWER_WRECK.id,
    // The four posts, the deck and its parapet as two slabs, and the ladder leaning on its back.
    shadow: [
      { a: P(-0.92, -0.92, 0.1), b: P(-0.92, -0.92, 2.15), r: 0.07 },
      { a: P(-0.92, 0.92, 0.1), b: P(-0.92, 0.92, 2.15), r: 0.07 },
      { a: P(0.92, -0.92, 0.1), b: P(0.92, -0.92, 2.15), r: 0.07 },
      { a: P(0.92, 0.92, 0.1), b: P(0.92, 0.92, 2.15), r: 0.07 },
      { a: P(-0.5, 0, 1.2), b: P(0.5, 0, 1.2), r: 0.62 },
      { a: P(-0.5, 0, 1.75), b: P(0.5, 0, 1.75), r: 0.6 },
      { a: P(-1.6, 0, 0.1), b: P(-0.96, 0, 1.95), r: 0.2 },
    ],
    contact: 0.3,
    surface: "wood",
    char: 0.8,
    flames: 1.4,
  },
  ...[PAD_ENTRANCE_MODEL, PAD_EXIT_MODEL].map(
    (m): BuildingLook => ({
      id: m.id,
      icon: m.id,
      model: m.id,
      site: `${m.id}-site`,
      wreck: PAD_WRECK.id,
      // Low: the plate.
      shadow: [{ a: P(-0.25, 0, 0.04), b: P(0.25, 0, 0.04), r: 0.25 }],
      contact: 0.6,
      surface: "metal",
      char: 0.7,
      flames: 0.4,
    }),
  ),
];

/** Batch 3: walls and ground. */
export const GROUND_LOOKS: BuildingLooksBatch = {
  id: "ground",
  icons: ICONS,
  models: [...SITES, ...SANDBAG_MODELS, ...WALL_MODELS, ...GATE_MODELS, WIRE_MODEL, WIRE_WRECK, TOWER_MODEL, TOWER_WRECK, PAD_ENTRANCE_MODEL, PAD_EXIT_MODEL, PAD_WRECK],
  buildings: BUILDING_LOOKS,
};
