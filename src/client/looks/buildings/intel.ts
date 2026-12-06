/**
 * Buildings, batch 4's looks — intel, power and stealth (the definitions: sim/content/buildings/intel.ts).
 */
import { INTEL } from "../../../sim/content/buildings/intel";
import type { IconDef } from "../types";
import type { BuildingLooksBatch } from "./index";
import {
  CAMERA_MODEL,
  CAMERA_WRECK,
  DECOY_MODEL,
  DECOY_WRECK,
  GENERATOR_MODEL,
  GENERATOR_WRECK,
  INTEL_MODELS,
  LISTENING_MODEL,
  LISTENING_WRECK,
} from "./intel-models";
import { siteModel } from "./model-kit";
import type { BuildingLook } from "./types";

const P = (x: number, y: number, z: number) => ({ x, y, z });

const circle = (cx: number, cy: number, r: number, cw = true): string =>
  `M${cx} ${cy - r}A${r} ${r} 0 1 ${cw ? 1 : 0} ${cx} ${cy + r}A${r} ${r} 0 1 ${cw ? 1 : 0} ${cx} ${cy - r}Z`;

const ICONS: readonly IconDef[] = [
  {
    // Generator side on: skids, louvered body, exhaust stack, and a lightning bolt cut through its side.
    id: "generator",
    path: [
      "M11 17.6H53V19.6H11Z",
      "M14 5.4H48V16.6H14Z",
      "M34 1.2H37.2V5.4H34Z",
      "M49.2 8H53.4V15.4H49.2Z",
      // Lightning bolt cut out (counter-clockwise for even-odd fill).
      "M32.4 7L27.2 11.4H30.6L29.2 15.2L35.4 10.4H31.8Z",
    ].join(""),
  },
  {
    // Camera Post side on: pole on base plate, angled CCTV camera housing, lens and two subtle vision rays.
    id: "camera-post",
    path: [
      "M19 17.4H31V19.4H19Z",
      "M23.6 7.4H26.4V17.4H23.6Z",
      "M18.4 2.4L34.4 4.2L33.4 9.4L17.6 7.6Z",
      "M35.2 5L38.4 5.4V8.8L34.6 8.4Z",
      "M40.6 4.2L51.4 1.6L51.9 3.4L41.1 6Z",
      "M40.6 8.4L51.6 11.4L51.1 13.2L40.1 10.2Z",
    ].join(""),
  },
  {
    // Listening Post side on: tripod legs, upward parabolic dish with feed horn and two concentric sound arcs.
    id: "listening-post",
    path: [
      "M22.4 19.4L29.6 10.4H31.8L24.8 19.4Z",
      "M41.6 19.4L34.4 10.4H32.2L39.2 19.4Z",
      "M30.9 10.4H33.1V19.4H30.9Z",
      "M20.4 5.8Q32 13.2 43.6 5.8L42.2 4.2Q32 10.6 21.8 4.2Z",
      "M31 3.4H33V8.2H31Z",
      circle(32, 2.8, 1.5),
      "M25.6 1.8Q32 -0.6 38.4 1.8L37.6 3.2Q32 1.2 26.4 3.2Z",
    ].join(""),
  },
  {
    // Decoy Projector side on: rugged base, emitter fins, glowing core and expanding sound waves on both sides.
    id: "decoy-projector",
    path: [
      "M21 11.4H43V17.6H21Z",
      "M23 17.6H26.4V19.4H23ZM37.6 17.6H41V19.4H37.6Z",
      "M25.4 7.4H38.6V10.6H25.4Z",
      circle(32, 5.2, 2.4),
      "M14.4 5.6Q11.2 10 14.4 14.4L16 13.2Q13.6 10 16 6.8Z",
      "M49.6 5.6Q52.8 10 49.6 14.4L48 13.2Q50.4 10 48 6.8Z",
      "M10.2 3.6Q6 10 10.2 16.4L11.8 15.2Q8.4 10 11.8 4.8Z",
      "M53.8 3.6Q58 10 53.8 16.4L52.2 15.2Q55.6 10 52.2 4.8Z",
    ].join(""),
  },
];

const SITES = INTEL.buildings.map((d) => siteModel(`${d.id}-site`, d.geometry.length, d.geometry.width));

const BUILDING_LOOKS: readonly BuildingLook[] = [
  {
    id: "generator",
    icon: "generator",
    model: GENERATOR_MODEL.id,
    site: "generator-site",
    wreck: GENERATOR_WRECK.id,
    shadow: [
      { a: P(-0.42, 0, 0.45), b: P(0.42, 0, 0.45), r: 0.36 },
      { a: P(0.24, 0.15, 0.7), b: P(0.24, 0.15, 1.15), r: 0.04 },
    ],
    contact: 0.7,
    surface: "metal",
    char: 0.9,
    flames: 1.5,
    hum: { near: 2, far: 8, gain: 0.08, pitch: 58 },
  },
  {
    id: "camera-post",
    icon: "camera-post",
    model: CAMERA_MODEL.id,
    site: "camera-post-site",
    wreck: CAMERA_WRECK.id,
    shadow: [
      { a: P(0, 0, 0.1), b: P(0, 0, 2.4), r: 0.05 },
      { a: P(0, 0, 2.42), b: P(0.18, 0, 2.42), r: 0.1 },
    ],
    contact: 0.4,
    surface: "metal",
    char: 0.85,
    flames: 0.4,
  },
  {
    id: "listening-post",
    icon: "listening-post",
    model: LISTENING_MODEL.id,
    site: "listening-post-site",
    wreck: LISTENING_WRECK.id,
    shadow: [
      { a: P(0, 0, 0.2), b: P(0, 0, 1.25), r: 0.14 },
      { a: P(-0.18, 0, 1.28), b: P(0.18, 0, 1.28), r: 0.26 },
    ],
    contact: 0.45,
    surface: "metal",
    char: 0.85,
    flames: 0.35,
  },
  {
    id: "decoy-projector",
    icon: "decoy-projector",
    model: DECOY_MODEL.id,
    site: "decoy-projector-site",
    wreck: DECOY_WRECK.id,
    shadow: [{ a: P(-0.1, 0, 0.36), b: P(0.1, 0, 0.36), r: 0.28 }],
    contact: 0.55,
    surface: "metal",
    char: 0.85,
    flames: 0.45,
  },
];

/** Batch 4: intel, power and stealth. */
export const INTEL_LOOKS: BuildingLooksBatch = {
  id: "intel",
  icons: ICONS,
  models: [...INTEL_MODELS, ...SITES],
  buildings: BUILDING_LOOKS,
};
