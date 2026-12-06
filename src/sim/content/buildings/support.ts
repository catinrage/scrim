/**
 * Buildings, batch 4 (remainder) — support (docs/plan/milestones/buildings.md): definitions only.
 *
 * - **Smoke Stack** (`smoke-stack`): an industrial smoke generator chimney that periodically emits lingering
 *   billowing smoke clouds over crossings, blocking sight, turrets, and camera beams. Two a player.
 * - **Respawn Beacon** (`respawn-beacon`): a destructible forward team respawn anchor with a per-use cooldown
 *   and enemy proximity safety radius. One a player.
 *
 * APPEND ONLY: a new building at the end of `buildings`.
 */
import type { BuildingDef } from "../../build/types";
import type { BuildingBatch } from "./index";

export const SMOKE_STACK: BuildingDef = {
  id: "smoke-stack",
  name: "Smoke Stack",
  blurb: "Chimney emitter that keeps a lingering smoke screen alive over a crossing.",
  geometry: { kind: "object", length: 0.9, width: 0.9, height: 1.9 },
  hp: 150,
  profile: "structure",
  buildTime: 4.5,
  dismantle: 2,
  cap: 2,
  price: 900,
  turns: 4,
  spacing: 0.75,
  works: [{ kind: "smokestack", area: "smoke", every: 8, radius: 3.6, duration: 14, offset: 0.6 }],
  damaged: 0.5,
  wreck: { life: 60, burn: 8 },
};

export const RESPAWN_BEACON: BuildingDef = {
  id: "respawn-beacon",
  name: "Respawn Beacon",
  blurb: "Forward team respawn anchor. Respects spawn cooldown and nearby enemies.",
  geometry: { kind: "object", length: 0.85, width: 0.85, height: 1.35 },
  hp: 130,
  profile: "turret",
  buildTime: 5.5,
  dismantle: 2,
  cap: 1,
  price: 1500,
  turns: 4,
  spacing: 0.9,
  works: [{ kind: "respawn", cooldown: 8, danger: 8, radius: 1.3 }],
  damaged: 0.5,
  wreck: { life: 60, burn: 6 },
};

/** Batch 4 remainder: tactical support structures. */
export const SUPPORT: BuildingBatch = {
  id: "support",
  buildings: [SMOKE_STACK, RESPAWN_BEACON],
};
