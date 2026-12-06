/**
 * Buildings, batch 4 (remainder) looks — Smoke Stack and Respawn Beacon (definitions: sim/content/buildings/support.ts).
 */
import { SUPPORT } from "../../../sim/content/buildings/support";
import type { IconDef } from "../types";
import type { BuildingLooksBatch } from "./index";
import { siteModel } from "./model-kit";
import {
  RESPAWN_BEACON_MODEL,
  RESPAWN_BEACON_WRECK,
  SMOKE_STACK_MODEL,
  SMOKE_STACK_WRECK,
  SUPPORT_MODELS,
} from "./support-models";
import type { BuildingLook } from "./types";

const P = (x: number, y: number, z: number) => ({ x, y, z });

const circle = (cx: number, cy: number, r: number, cw = true): string =>
  `M${cx} ${cy - r}A${r} ${r} 0 1 ${cw ? 1 : 0} ${cx} ${cy + r}A${r} ${r} 0 1 ${cw ? 1 : 0} ${cx} ${cy - r}Z`;

const ICONS: readonly IconDef[] = [
  {
    // Smoke Stack side on: plinth, boiler, tall chimney flue, and billowing smoke puffs rising.
    id: "smoke-stack",
    path: [
      "M19 17.4H45V19.4H19Z",
      "M23 11.2H41V17.4H23Z",
      "M28.4 4.2H35.6V11.2H28.4Z",
      "M26.6 2.8H37.4V4.2H26.6Z",
      circle(36.2, 2.1, 1.5),
      circle(41.4, 2.9, 2.0),
      circle(46.2, 1.9, 1.4),
    ].join(""),
  },
  {
    // Respawn Beacon side on: tripod base, pod, glowing beacon core, twin pulse waves.
    id: "respawn-beacon",
    path: [
      "M21 19.4L27.5 13H29.8L23.6 19.4Z",
      "M43 19.4L36.5 13H34.2L40.4 19.4Z",
      "M26.2 9.4H37.8V13.6H26.2Z",
      "M30.8 6.4H33.2V9.4H30.8Z",
      circle(32, 4.4, 2.2),
      "M21.2 4.6Q17.6 8.4 21.2 12.2L22.6 11Q19.8 8.4 22.6 5.8Z",
      "M42.8 4.6Q46.4 8.4 42.8 12.2L41.4 11Q44.2 8.4 41.4 5.8Z",
    ].join(""),
  },
];

const SITES = SUPPORT.buildings.map((d) => siteModel(`${d.id}-site`, d.geometry.length, d.geometry.width));

const BUILDING_LOOKS: readonly BuildingLook[] = [
  {
    id: "smoke-stack",
    icon: "smoke-stack",
    model: SMOKE_STACK_MODEL.id,
    site: "smoke-stack-site",
    wreck: SMOKE_STACK_WRECK.id,
    shadow: [
      { a: P(0, 0, 0.2), b: P(0, 0, 0.65), r: 0.34 },
      { a: P(0, 0, 0.65), b: P(0, 0, 1.9), r: 0.16 },
    ],
    contact: 0.55,
    surface: "metal",
    char: 0.9,
    flames: 0.55,
  },
  {
    id: "respawn-beacon",
    icon: "respawn-beacon",
    model: RESPAWN_BEACON_MODEL.id,
    site: "respawn-beacon-site",
    wreck: RESPAWN_BEACON_WRECK.id,
    shadow: [
      { a: P(0, 0, 0.2), b: P(0, 0, 1.05), r: 0.24 },
    ],
    contact: 0.5,
    surface: "metal",
    char: 0.85,
    flames: 0.4,
    hum: { near: 1.5, far: 6, gain: 0.05, pitch: 220 },
  },
];

export const SUPPORT_LOOKS: BuildingLooksBatch = {
  id: "support",
  icons: ICONS,
  models: [...SUPPORT_MODELS, ...SITES],
  buildings: BUILDING_LOOKS,
};
