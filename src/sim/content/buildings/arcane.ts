/**
 * Buildings, batch 5 — arcane & fantasy (docs/plan/milestones/buildings.md): definitions only.
 *
 * - **Rune Ward** (`rune-ward`): an inscribed runic plinth that projects a protective ground ring granting allies
 *   inside damage reduction and partial projectile mitigation (`warded` status). Two a player.
 * - **Sun Mirror** (`sun-mirror`): a focused brass-and-crystal daylight projector that illuminates dark zones via
 *   `builtLamps`, reveals stealth/ghillie enemies inside its cone, and slows Hollow enemies in Nightfall. Two a player.
 * - **Bone Obelisk** (`bone-obelisk`): an arcane ossuary spire that pulses on a deterministic cadence to drain nearby
 *   enemies' health and movement (`sapped`) while bolstering nearby allies (`bolstered` + minor heal). One a player.
 *
 * APPEND ONLY: a new building at the end of `buildings`, a new status at the end of `statuses`.
 */
import type { BuildingDef } from "../../build/types";
import type { StatusDef } from "../../damage/types";
import type { BuildingBatch } from "./index";

const DEG = Math.PI / 180;

/** Protective runic ward aura: reduces incoming ballistic/projectile and combat damage for shielded allies. */
export const WARDED_STATUS: StatusDef = {
  id: "warded",
  stack: "refresh",
  maxAmount: 1,
  hold: 0.6,
  decay: 0,
  scale: {
    bullet: 0.7,
    pellet: 0.7,
    explosive: 0.75,
    laser: 0.75,
    fire: 0.8,
    blade: 0.8,
    melee: 0.8,
  },
  keepOnDeath: false,
  cleansedBy: [],
  blockedBy: [],
};

/** Bone Obelisk enemy drain debuff: briefly saps stamina / movement speed. */
export const OBELISK_SAPPED_STATUS: StatusDef = {
  id: "obelisk-sapped",
  stack: "refresh",
  maxAmount: 1,
  hold: 1.8,
  decay: 0,
  mods: { speed: 0.84 },
  keepOnDeath: false,
  cleansedBy: [],
  blockedBy: [],
};

/** Bone Obelisk ally bolster buff: subtle movement speed & vitality surge. */
export const OBELISK_BOLSTERED_STATUS: StatusDef = {
  id: "obelisk-bolstered",
  stack: "refresh",
  maxAmount: 1,
  hold: 2.0,
  decay: 0,
  mods: { speed: 1.08 },
  keepOnDeath: false,
  cleansedBy: [],
  blockedBy: [],
};

export const RUNE_WARD: BuildingDef = {
  id: "rune-ward",
  name: "Rune Ward",
  blurb: "Arcane protective ring that grants nearby allies damage & projectile mitigation.",
  geometry: { kind: "object", length: 0.8, width: 0.8, height: 1.15 },
  hp: 140,
  profile: "structure",
  buildTime: 4.5,
  dismantle: 2,
  cap: 2,
  price: 1200,
  turns: 4,
  spacing: 0.8,
  works: [{ kind: "ward", radius: 5.5, status: WARDED_STATUS.id, hold: 0.65, every: 0.25 }],
  damaged: 0.5,
  wreck: { life: 60, burn: 4 },
};

export const SUN_MIRROR: BuildingDef = {
  id: "sun-mirror",
  name: "Sun Mirror",
  blurb: "Focused daylight projector. Lights dark zones, reveals stealth, slows Hollow.",
  geometry: { kind: "object", length: 0.75, width: 0.75, height: 1.85 },
  hp: 120,
  profile: "turret",
  buildTime: 4.5,
  dismantle: 1.8,
  cap: 2,
  price: 1150,
  turns: 16,
  spacing: 0.75,
  works: [{ kind: "mirror", range: 16, arc: 28 * DEG, z: 1.65, every: 0.2, hold: 0.8, status: "spotted", slowStatus: "chilled" }],
  damaged: 0.5,
  wreck: { life: 60, burn: 3 },
};

export const BONE_OBELISK: BuildingDef = {
  id: "bone-obelisk",
  name: "Bone Obelisk",
  blurb: "Arcane spire that pulses to drain nearby enemies and bolster allied units.",
  geometry: { kind: "object", length: 0.85, width: 0.85, height: 2.35 },
  hp: 180,
  profile: "structure",
  buildTime: 5.5,
  dismantle: 2.2,
  cap: 1,
  price: 1450,
  turns: 4,
  spacing: 0.9,
  works: [
    {
      kind: "obelisk",
      radius: 6.5,
      every: 2.5,
      drain: 6,
      heal: 5,
      drainStatus: OBELISK_SAPPED_STATUS.id,
      buffStatus: OBELISK_BOLSTERED_STATUS.id,
      hold: 1.8,
    },
  ],
  damaged: 0.5,
  wreck: { life: 70, burn: 5 },
};

/** Batch 5: arcane and fantasy structures. */
export const ARCANE: BuildingBatch = {
  id: "arcane",
  buildings: [RUNE_WARD, SUN_MIRROR, BONE_OBELISK],
  statuses: [WARDED_STATUS, OBELISK_SAPPED_STATUS, OBELISK_BOLSTERED_STATUS],
};
