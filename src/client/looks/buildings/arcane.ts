/**
 * Buildings, batch 5 looks — Rune Ward, Sun Mirror, Bone Obelisk (definitions: sim/content/buildings/arcane.ts).
 */
import { ARCANE } from "../../../sim/content/buildings/arcane";
import type { IconDef } from "../types";
import type { BuildingLooksBatch } from "./index";
import {
  ARCANE_MODELS,
  BONE_OBELISK_MODEL,
  BONE_OBELISK_WRECK,
  RUNE_WARD_MODEL,
  RUNE_WARD_WRECK,
  SUN_MIRROR_MODEL,
  SUN_MIRROR_WRECK,
} from "./arcane-models";
import { siteModel } from "./model-kit";
import type { BuildingLook } from "./types";

const P = (x: number, y: number, z: number) => ({ x, y, z });

const circle = (cx: number, cy: number, r: number, cw = true): string =>
  `M${cx} ${cy - r}A${r} ${r} 0 1 ${cw ? 1 : 0} ${cx} ${cy + r}A${r} ${r} 0 1 ${cw ? 1 : 0} ${cx} ${cy - r}Z`;

const ICONS: readonly IconDef[] = [
  {
    // Rune Ward: outer runic circle with diamond crystal inside and pedestal base.
    id: "rune-ward",
    path: [
      "M20 17.4H44V19.4H20Z",
      "M32 2L38.4 9.6L32 16.4L25.6 9.6Z",
      "M19.5 6.4Q16 10 19.5 13.6L21.2 12.2Q18.8 10 21.2 7.8Z",
      "M44.5 6.4Q48 10 44.5 13.6L42.8 12.2Q45.2 10 42.8 7.8Z",
    ].join(""),
  },
  {
    // Sun Mirror: pedestal, angled mirror frame, and three sunbeam rays projecting right.
    id: "sun-mirror",
    path: [
      "M17 17.4H30V19.4H17Z",
      "M22.3 11.4H24.7V17.4H22.3Z",
      "M19.2 3.2L26.8 2L29.6 11.4L22 12.6Z",
      "M32.4 5.2L48.6 1.8L49.1 3.6L32.9 7Z",
      "M32.8 8.4H50.4V10.2H32.8Z",
      "M32.4 11.4L48.6 15L48.1 16.8L31.9 13.2Z",
    ].join(""),
  },
  {
    // Bone Obelisk: stepped dais, tall pointed spire, and soul orb eye.
    id: "bone-obelisk",
    path: [
      "M20 17.2H44V19.4H20Z",
      "M25.6 14.2H38.4V17.2H25.6Z",
      "M28 14.2L30.2 3.6L32 1L33.8 3.6L36 14.2Z",
      circle(32, 8.6, 1.9, false),
    ].join(""),
  },
];

const SITES = ARCANE.buildings.map((d) => siteModel(`${d.id}-site`, d.geometry.length, d.geometry.width));

const BUILDING_LOOKS: readonly BuildingLook[] = [
  {
    id: "rune-ward",
    icon: "rune-ward",
    model: RUNE_WARD_MODEL.id,
    site: "rune-ward-site",
    wreck: RUNE_WARD_WRECK.id,
    shadow: [{ a: P(0, 0, 0.15), b: P(0, 0, 1.0), r: 0.28 }],
    contact: 0.55,
    surface: "concrete",
    char: 0.8,
    flames: 0.25,
    hum: { near: 1.8, far: 6.5, gain: 0.055, pitch: 164 },
  },
  {
    id: "sun-mirror",
    icon: "sun-mirror",
    model: SUN_MIRROR_MODEL.id,
    site: "sun-mirror-site",
    wreck: SUN_MIRROR_WRECK.id,
    shadow: [
      { a: P(0, 0, 0.15), b: P(0, 0, 1.1), r: 0.12 },
      { a: P(0, -0.22, 1.45), b: P(0, 0.22, 1.45), r: 0.18 },
    ],
    contact: 0.5,
    surface: "metal",
    char: 0.75,
    flames: 0.2,
  },
  {
    id: "bone-obelisk",
    icon: "bone-obelisk",
    model: BONE_OBELISK_MODEL.id,
    site: "bone-obelisk-site",
    wreck: BONE_OBELISK_WRECK.id,
    shadow: [{ a: P(0, 0, 0.2), b: P(0, 0, 2.25), r: 0.26 }],
    contact: 0.65,
    surface: "concrete",
    char: 0.85,
    flames: 0.3,
    hum: { near: 2, far: 7.5, gain: 0.06, pitch: 92 },
  },
];

export const ARCANE_LOOKS: BuildingLooksBatch = {
  id: "arcane",
  icons: ICONS,
  models: [...ARCANE_MODELS, ...SITES],
  buildings: BUILDING_LOOKS,
};
