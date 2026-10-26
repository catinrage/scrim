/**
 * Client system registry. Each track owns its own list file and edits only
 * that one, so parallel branches never touch the same registry lines; this
 * file only concatenates them and should not need to change.
 *
 * Order is draw order within a frame: world first (the sky, so later systems
 * can read it), then soldiers, effects, audio, ui, perf (the benchmark's
 * stress top-up), looks (models on display) and the portal gun's; Strike's, the modes', and spectating's last. Within a track, its list
 * order. System names must be unique (tests/registries.test.ts).
 */
import type { SystemFactory } from "../system";
import { AUDIO_SYSTEMS } from "./registry-audio";
import { EFFECTS_SYSTEMS } from "./registry-effects";
import { LOOKS_SYSTEMS } from "./registry-looks";
import { PERF_SYSTEMS } from "./registry-perf";
import { SOLDIER_SYSTEMS } from "./registry-soldier";
import { UI_SYSTEMS } from "./registry-ui";
import { WORLD_SYSTEMS } from "./registry-world";
import { EMPLACEMENT_SYSTEMS } from "./registry-emplacements";
import { EQUIPMENT_SYSTEMS } from "./registry-equipment";
import { PORTAL_SYSTEMS } from "./registry-portal";
import { LASER_SYSTEMS } from "./registry-laser";
import { DRONE_SYSTEMS } from "./registry-drone";
import { VEHICLE_SYSTEMS } from "./registry-vehicles";
import { FIRE_GAS_SYSTEMS } from "./registry-fire-gas";
import { TASER_SYSTEMS } from "./registry-taser";
import { THERMAL_SYSTEMS } from "./registry-thermal";
import { CRYO_SYSTEMS } from "./registry-cryo";
import { ARCANA_SYSTEMS } from "./registry-arcana";
import { BUILD_SYSTEMS } from "./registry-build";
import { STRIKE_SYSTEMS } from "./registry-strike";
import { BEACON_SYSTEMS } from "./registry-beacon";
import { NIGHTFALL_SYSTEMS } from "./registry-nightfall";
import { CTF_SYSTEMS } from "./registry-ctf";
import { SPECTATE_SYSTEMS } from "./registry-spectate";
import { ARMOUR_SYSTEMS } from "./registry-armour";
import { SHARDFALL_SYSTEMS } from "./registry-shardfall";
import { COMMANDER_SYSTEMS } from "./registry-commander";

export const SYSTEM_FACTORIES: readonly SystemFactory[] = [
  ...WORLD_SYSTEMS,
  ...SOLDIER_SYSTEMS,
  ...EFFECTS_SYSTEMS,
  ...AUDIO_SYSTEMS,
  ...UI_SYSTEMS,
  ...PERF_SYSTEMS,
  ...LOOKS_SYSTEMS,
  ...EMPLACEMENT_SYSTEMS,
  ...EQUIPMENT_SYSTEMS,
  ...PORTAL_SYSTEMS,
  ...LASER_SYSTEMS,
  ...DRONE_SYSTEMS,
  ...VEHICLE_SYSTEMS,
  ...FIRE_GAS_SYSTEMS,
  ...TASER_SYSTEMS,
  ...THERMAL_SYSTEMS,
  ...CRYO_SYSTEMS,
  ...ARCANA_SYSTEMS,
  ...BUILD_SYSTEMS,
  ...STRIKE_SYSTEMS,
  ...BEACON_SYSTEMS,
  ...NIGHTFALL_SYSTEMS,
  ...CTF_SYSTEMS,
  ...SPECTATE_SYSTEMS,
  ...ARMOUR_SYSTEMS,
  ...SHARDFALL_SYSTEMS,
  ...COMMANDER_SYSTEMS,
];
