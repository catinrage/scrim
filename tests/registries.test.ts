import { describe, expect, test } from "bun:test";
import { SYSTEM_FACTORIES } from "../src/client/systems";
import { AUDIO_SYSTEMS } from "../src/client/systems/registry-audio";
import { EFFECTS_SYSTEMS } from "../src/client/systems/registry-effects";
import { LOOKS_SYSTEMS } from "../src/client/systems/registry-looks";
import { EMPLACEMENT_SYSTEMS } from "../src/client/systems/registry-emplacements";
import { EQUIPMENT_SYSTEMS } from "../src/client/systems/registry-equipment";
import { LASER_SYSTEMS } from "../src/client/systems/registry-laser";
import { DRONE_SYSTEMS } from "../src/client/systems/registry-drone";
import { VEHICLE_SYSTEMS } from "../src/client/systems/registry-vehicles";
import { FIRE_GAS_SYSTEMS } from "../src/client/systems/registry-fire-gas";
import { TASER_SYSTEMS } from "../src/client/systems/registry-taser";
import { THERMAL_SYSTEMS } from "../src/client/systems/registry-thermal";
import { CRYO_SYSTEMS } from "../src/client/systems/registry-cryo";
import { ARCANA_SYSTEMS } from "../src/client/systems/registry-arcana";
import { BUILD_SYSTEMS } from "../src/client/systems/registry-build";
import { PERF_SYSTEMS } from "../src/client/systems/registry-perf";
import { PORTAL_SYSTEMS } from "../src/client/systems/registry-portal";
import { SOLDIER_SYSTEMS } from "../src/client/systems/registry-soldier";
import { STRIKE_SYSTEMS } from "../src/client/systems/registry-strike";
import { BEACON_SYSTEMS } from "../src/client/systems/registry-beacon";
import { NIGHTFALL_SYSTEMS } from "../src/client/systems/registry-nightfall";
import { CTF_SYSTEMS } from "../src/client/systems/registry-ctf";
import { SPECTATE_SYSTEMS } from "../src/client/systems/registry-spectate";
import { ARMOUR_SYSTEMS } from "../src/client/systems/registry-armour";
import { SHARDFALL_SYSTEMS } from "../src/client/systems/registry-shardfall";
import { COMMANDER_SYSTEMS } from "../src/client/systems/registry-commander";
import { UI_SYSTEMS } from "../src/client/systems/registry-ui";
import { WORLD_SYSTEMS } from "../src/client/systems/registry-world";
import { ENTITY_SHADERS } from "../src/render/glsl/entities";
import { EFFECTS_ENTITY_SHADERS } from "../src/render/glsl/entities-effects";
import { LOOKS_ENTITY_SHADERS } from "../src/render/glsl/entities-looks";
import { PORTAL_ENTITY_SHADERS } from "../src/render/glsl/entities-portal";
import { SOLDIER_ENTITY_SHADERS } from "../src/render/glsl/entities-soldier";
import { WORLD_ENTITY_SHADERS } from "../src/render/glsl/entities-world";
import { DRONE_ENTITY_SHADERS } from "../src/render/glsl/entities-drone";
import { BUILDING_ENTITY_SHADERS } from "../src/render/glsl/entities-buildings";
import { CTF_ENTITY_SHADERS } from "../src/render/glsl/entities-ctf";
import { SCENARIOS } from "../tools/scenarios";

describe("per-track registries", () => {
  test("entity shader ids are unique across the track lists (a clash would silently drop a shader)", () => {
    const lists: readonly object[] = [WORLD_ENTITY_SHADERS, SOLDIER_ENTITY_SHADERS, EFFECTS_ENTITY_SHADERS, LOOKS_ENTITY_SHADERS, PORTAL_ENTITY_SHADERS, DRONE_ENTITY_SHADERS, BUILDING_ENTITY_SHADERS, CTF_ENTITY_SHADERS];
    const total = lists.map((l) => Object.keys(l).length).reduce((a, b) => a + b, 0);
    expect(Object.keys(ENTITY_SHADERS)).toHaveLength(total);
  });

  test("every entity shader is built on the shared prelude", () => {
    for (const fs of Object.values(ENTITY_SHADERS)) {
      expect(fs).toContain("vec4 finish(Surf s)");
      expect(fs).toContain("void main()");
    }
  });

  test("systems come in track order, sky first, with unique names", () => {
    const lists = [WORLD_SYSTEMS, SOLDIER_SYSTEMS, EFFECTS_SYSTEMS, AUDIO_SYSTEMS, UI_SYSTEMS, PERF_SYSTEMS, LOOKS_SYSTEMS, EMPLACEMENT_SYSTEMS, EQUIPMENT_SYSTEMS, PORTAL_SYSTEMS, LASER_SYSTEMS, DRONE_SYSTEMS, VEHICLE_SYSTEMS, FIRE_GAS_SYSTEMS, TASER_SYSTEMS, THERMAL_SYSTEMS, CRYO_SYSTEMS, ARCANA_SYSTEMS, BUILD_SYSTEMS, STRIKE_SYSTEMS, BEACON_SYSTEMS, NIGHTFALL_SYSTEMS, CTF_SYSTEMS, SPECTATE_SYSTEMS, ARMOUR_SYSTEMS, SHARDFALL_SYSTEMS, COMMANDER_SYSTEMS];
    expect(SYSTEM_FACTORIES).toEqual(lists.flat());
    const names = SYSTEM_FACTORIES.map((f) => f().name);
    expect(new Set(names).size).toBe(names.length);
    expect(names[0]).toBe("sky");
  });

  test("the shot harness knows the core scenarios", () => {
    for (const name of ["basic", "walls", "move", "live", "custom"]) expect(typeof SCENARIOS[name]).toBe("function");
  });
});
