import { MEDIC_DRONE_SCENARIOS } from "./medic-drone";
import { HAMMER_SCENARIOS } from "./hammer";
import { DRONE_COMBAT_SCENARIOS } from "./drone-combat";
import { DEADWATCH_SCENARIOS } from "./deadwatch";
import { TUTORIAL_SCENARIOS } from "./tutorial";
/**
 * Every shot-harness scenario. Each track owns tools/scenarios/<track>.ts;
 * this file only merges them (scenario names must be unique).
 */
import type { Scenarios } from "./common";
import { TERRAIN_SCENARIOS } from "./terrain";
import { DOGHOUSE_SCENARIOS } from "./doghouse";
import { WILDCARD_SCENARIOS } from "./wildcard";
import { SHARDFALL_SCENARIOS } from "./shardfall";
import { ESCORT_DRONE_SCENARIOS } from "./escort-drones";
import { AREAS_SCENARIOS } from "./areas";
import { PISTOLS_SCENARIOS } from "./arsenal-pistols";
import { LAUNCHERS_SCENARIOS } from "./arsenal-launchers";
import { PORTAL_SCENARIOS } from "./portal";
import { AUDIO_SCENARIOS } from "./audio";
import { BOTS_SCENARIOS } from "./bots";
import { CORE_SCENARIOS } from "./core";
import { CROUCH_SCENARIOS } from "./crouch";
import { GRASS_SCENARIOS } from "./grass";
import { DEPLOYABLES_SCENARIOS } from "./deployables";
import { DAMAGE_SCENARIOS } from "./damage";
import { EFFECTS_SCENARIOS } from "./effects";
import { EQUIPMENT_SCENARIOS } from "./equipment";
import { FEEDBACK_SCENARIOS } from "./feedback";
import { HEIGHTS_SCENARIOS } from "./heights";
import { LOOKS_SCENARIOS } from "./looks";
import { M6_SCENARIOS } from "./m6";
import { MODES_SCENARIOS } from "./modes";
import { BIG_MATCH_SCENARIOS } from "./big-matches";
import { OVERHEAD_SCENARIOS } from "./overhead";
import { PERF_SCENARIOS } from "./perf";
import { PROJECTILE_SCENARIOS } from "./projectiles";
import { RADAR_SCENARIOS } from "./radar";
import { SIGNATURE_SCENARIOS } from "./signature";
import { SIM_SCENARIOS } from "./sim";
import { SMOKE_SCENARIOS } from "./smoke";
import { SOLDIER_SCENARIOS } from "./soldier";
import { TEAMS_SCENARIOS } from "./teams";
import { UI_SCENARIOS } from "./ui";
import { VALLEY_SCENARIOS } from "./valley";
import { WEATHER_SCENARIOS } from "./weather";
import { WORLD_SCENARIOS } from "./world";
import { EMPLACEMENT_SCENARIOS } from "./emplacements";
import { MELEE_SCENARIOS } from "./melee";
import { SANDBOX_TOOLS_SCENARIOS } from "./sandbox-tools";
import { LASER_SCENARIOS } from "./laser";
import { DRONE_SCENARIOS } from "./drone";
import { VEHICLE_SCENARIOS } from "./vehicles";
import { QUAD_SCENARIOS } from "./quad";

import { FIRE_GAS_SCENARIOS } from "./fire-gas";
import { BURN_GAS_SCENARIOS } from "./burn-gas";
import { BOOT_SCENARIOS } from "./boot";
import { FXC_SCENARIOS } from "./fxc";
import { THERMAL_SCENARIOS } from "./thermal";
import { FREEZE_SCENARIOS } from "./freeze";
import { FIRE_LOOK_SCENARIOS } from "./fire-look";
import { HEIST_WORLD_SCENARIOS } from "./heist-world";
import { HEIST_LEVEL_SCENARIOS } from "./heist-level";
import { HEIST_HUD_SCENARIOS } from "./heist-hud";
import { SHELL_SCENARIOS } from "./shell";
import { HEIST_GUARDS_SCENARIOS } from "./heist-guards";
import { ARCANA_SPACE_SCENARIOS } from "./arcana-space";
import { HEIST_LOOKS_SCENARIOS } from "./heist-looks";
import { CUFFS_HANDS_SCENARIOS } from "./cuffs-hands";
import { SAP_TAKEDOWN_SCENARIOS } from "./sap-takedown";
import { HEIST_TAKE_SCENARIOS } from "./heist-take";
import { HEIST_CHASE_SCENARIOS } from "./heist-chase";
import { HEIST_SHUFFLE_SCENARIOS } from "./heist-shuffle";
import { MODE_BRIEF_SCENARIOS } from "./mode-brief";
import { ARCANA_ELEMENTS_SCENARIOS } from "./arcana-elements";
import { ARCANA_LIGHT_SCENARIOS } from "./arcana-light";
import { ARCANA_SOUND_SCENARIOS } from "./arcana-sound";
import { BUILDING_SCENARIOS } from "./buildings";
import { BUILD_SENTRIES_SCENARIOS } from "./build-sentries";
import { ARCANA_NATURE_SCENARIOS } from "./arcana-nature";
import { BUILD_GROUND_SCENARIOS } from "./build-ground";
import { DIET_SCENARIOS } from "./diet";
import { SETTINGS_SCENARIOS } from "./settings";
import { CONSOLE_SCENARIOS } from "./console";
import { HOST_SCENARIOS } from "./host";
import { RULES_SCENARIOS } from "./rules";
import { JOIN_SCENARIOS } from "./join";
import { SERVER_CONSOLE_SCENARIOS } from "./server-console";
import { CHAT_SCENARIOS } from "./chat";
import { NET_SCENARIOS } from "./net";
import { SOUND_SCENARIOS } from "./sound";
import { STRIKE_MAP_SCENARIOS } from "./strike-map";
import { OLD_TOWN_SCENARIOS } from "./old-town";
import { COMMANDER_SCENARIOS } from "./commander";
import { NIGHT_BODIES_SCENARIOS } from "./night-bodies";
import { STRIKE_SCENARIOS } from "./strike";
import { STRIKE_BOMB_SCENARIOS } from "./strike-bomb";
import { CTF_SCENARIOS } from "./ctf";
import { ROUND_CLEAN_SCENARIOS } from "./round-clean";
import { BEACON_SCENARIOS } from "./beacon";
import { NIGHTFALL_SCENARIOS } from "./nightfall";
import { STRIKE_ONLINE_SCENARIOS } from "./strike-online";
import { SMOKE_IDLE_SCENARIOS } from "./smoke-idle";
import { ROCKET_SMOKE_SCENARIOS } from "./rocket-smoke";
import { SPECTATE_SCENARIOS } from "./spectate";
import { SEATS_SCENARIOS } from "./seats";
import { REPLAY_SCENARIOS } from "./replays";
import { FLASHLIGHT_SCENARIOS } from "./flashlight";
import { ARMOUR_SCENARIOS } from "./armour";
import { ITEMS_BATON_SCENARIOS } from "./items-baton";
import { VEHICLE_LIGHTS_SCENARIOS } from "./vehicle-lights";
import { GUN_STATES_SCENARIOS } from "./gun-states";
import { CONSOLE_BINDS_SCENARIOS } from "./console-binds";

const ALL = [CORE_SCENARIOS, WORLD_SCENARIOS, SIM_SCENARIOS, SOLDIER_SCENARIOS, EFFECTS_SCENARIOS, AUDIO_SCENARIOS, UI_SCENARIOS, PERF_SCENARIOS, SIGNATURE_SCENARIOS, M6_SCENARIOS, FEEDBACK_SCENARIOS, HEIGHTS_SCENARIOS, SMOKE_SCENARIOS, WEATHER_SCENARIOS, VALLEY_SCENARIOS, CROUCH_SCENARIOS, DAMAGE_SCENARIOS, RADAR_SCENARIOS, LOOKS_SCENARIOS, TEAMS_SCENARIOS, PROJECTILE_SCENARIOS, PISTOLS_SCENARIOS, BOTS_SCENARIOS, MODES_SCENARIOS, OVERHEAD_SCENARIOS, AREAS_SCENARIOS, LAUNCHERS_SCENARIOS, EMPLACEMENT_SCENARIOS, EQUIPMENT_SCENARIOS, DEPLOYABLES_SCENARIOS, PORTAL_SCENARIOS, MELEE_SCENARIOS, SANDBOX_TOOLS_SCENARIOS, LASER_SCENARIOS, DRONE_SCENARIOS, VEHICLE_SCENARIOS, FIRE_GAS_SCENARIOS, BOOT_SCENARIOS, FXC_SCENARIOS, THERMAL_SCENARIOS, BURN_GAS_SCENARIOS, FREEZE_SCENARIOS, FIRE_LOOK_SCENARIOS, SHELL_SCENARIOS, HEIST_WORLD_SCENARIOS, ARCANA_SPACE_SCENARIOS, HEIST_LEVEL_SCENARIOS, HEIST_GUARDS_SCENARIOS, ARCANA_ELEMENTS_SCENARIOS, BUILDING_SCENARIOS, ARCANA_NATURE_SCENARIOS, HEIST_HUD_SCENARIOS, BUILD_SENTRIES_SCENARIOS, BUILD_GROUND_SCENARIOS, ARCANA_LIGHT_SCENARIOS, ARCANA_SOUND_SCENARIOS, QUAD_SCENARIOS, BIG_MATCH_SCENARIOS, GRASS_SCENARIOS];

// appended (Heist: the thief and the guard, tools/scenarios/heist-looks.ts)
ALL.push(HEIST_LOOKS_SCENARIOS);
// Ground materials at play scale, close up and in rain (tools/scenarios/terrain.ts).
ALL.push(TERRAIN_SCENARIOS);
ALL.push(DOGHOUSE_SCENARIOS);
ALL.push(WILDCARD_SCENARIOS);
ALL.push(SHARDFALL_SCENARIOS);
ALL.push(ESCORT_DRONE_SCENARIOS, DEADWATCH_SCENARIOS, MEDIC_DRONE_SCENARIOS, DRONE_COMBAT_SCENARIOS);
ALL.push(TUTORIAL_SCENARIOS);
ALL.push(HAMMER_SCENARIOS);
// appended (the shader diet's pixel checks, tools/scenarios/diet.ts)
ALL.push(DIET_SCENARIOS);

// appended (the settings page, the pause menu and the results: tools/scenarios/settings.ts)
ALL.push(SETTINGS_SCENARIOS);
// appended (the console: tools/scenarios/console.ts)
ALL.push(CONSOLE_SCENARIOS);
// appended (the client's timing on a link that takes time: tools/scenarios/net.ts)
ALL.push(NET_SCENARIOS);
// appended (joining a server: tools/scenarios/join.ts)
ALL.push(JOIN_SCENARIOS);
// appended (the guard on the game's sound, in a real browser: tools/scenarios/sound.ts)
ALL.push(SOUND_SCENARIOS);
// appended (hosting a game, the team pick: tools/scenarios/host.ts)
ALL.push(HOST_SCENARIOS);
// appended (Strike's first map, Dust Strike: tools/scenarios/strike-map.ts)
ALL.push(STRIKE_MAP_SCENARIOS);
// appended (Old Town, the base-war map: tools/scenarios/old-town.ts)
ALL.push(OLD_TOWN_SCENARIOS);
// appended (base war's commander view, over Old Town: tools/scenarios/commander.ts)
ALL.push(COMMANDER_SCENARIOS);
// appended (no glow at night: tools/scenarios/night-bodies.ts)
ALL.push(NIGHT_BODIES_SCENARIOS);
// appended (Strike's plain HUD — the round, the money, the buy list: tools/scenarios/strike.ts)
ALL.push(STRIKE_SCENARIOS);
// appended (Strike's bomb — carried, dropped, planted, defused, the blast: tools/scenarios/strike-bomb.ts)
ALL.push(STRIKE_BOMB_SCENARIOS);
// appended (a new round finds the world clean: tools/scenarios/round-clean.ts)
ALL.push(ROUND_CLEAN_SCENARIOS);
// appended (Beacon — the light at dusk, its ring, its moves, its HUD: tools/scenarios/beacon.ts)
ALL.push(BEACON_SCENARIOS);
// appended (Nightfall — dusk, the wake, midnight, a Hollow close up, the fallen, dawn: tools/scenarios/nightfall.ts)
ALL.push(NIGHTFALL_SCENARIOS);
// appended (Capture the Flag — the flag on its stand, carried, dropped, the HUD, a capture, the setup: tools/scenarios/ctf.ts)
ALL.push(CTF_SCENARIOS);
// appended (Strike over a link, from a joined player's screen: tools/scenarios/strike-online.ts)
ALL.push(STRIKE_ONLINE_SCENARIOS);
// appended (seats on a server: a late joiner watching, a link that drops — tools/scenarios/seats.ts)
ALL.push(SEATS_SCENARIOS);
// appended (the match rules — the setup's and Host a game's Rules, health climbing back: tools/scenarios/rules.ts)
ALL.push(RULES_SCENARIOS);
// appended (smoke over the bodies in it, the idle of a body standing still: tools/scenarios/smoke-idle.ts)
ALL.push(SMOKE_IDLE_SCENARIOS);
// appended (the server's console from the app: tools/scenarios/server-console.ts)
ALL.push(SERVER_CONSOLE_SCENARIOS);
ALL.push(CHAT_SCENARIOS);
// appended (a rocket's smoke is a smoke grenade's: tools/scenarios/rocket-smoke.ts)
ALL.push(ROCKET_SMOKE_SCENARIOS);
// appended (a vehicle's lights and engine: tools/scenarios/vehicle-lights.ts)
ALL.push(VEHICLE_LIGHTS_SCENARIOS);
// appended (spectating — following a mate, the free camera under Everyone and Team only, None: tools/scenarios/spectate.ts)
ALL.push(SPECTATE_SCENARIOS);
// appended (replays: kept, listed, watched — tools/scenarios/replays.ts)
ALL.push(REPLAY_SCENARIOS);
// appended (the flashlight on the shoulder and the soft cones: tools/scenarios/flashlight.ts)
ALL.push(FLASHLIGHT_SCENARIOS);
// appended (the armours' looks — the lineup, stealth, the ghillie, the heavy gaits, the blast vest: tools/scenarios/armour.ts)
ALL.push(ARMOUR_SCENARIOS);
// appended (the owner's item asks — the baton, cuffs in the sandbox, the high-power torch: tools/scenarios/items-baton.ts)
ALL.push(ITEMS_BATON_SCENARIOS);
// appended (the owner's asks: the laser rifle in its beam's colour, a suppressor off as a gun comes and as it lies)
ALL.push(GUN_STATES_SCENARIOS);
// appended (cuffs from behind, uncuffing, hands up: tools/scenarios/cuffs-hands.ts)
ALL.push(CUFFS_HANDS_SCENARIOS);
ALL.push(SAP_TAKEDOWN_SCENARIOS);
ALL.push(HEIST_TAKE_SCENARIOS);
ALL.push(HEIST_CHASE_SCENARIOS);
ALL.push(HEIST_SHUFFLE_SCENARIOS);
// appended (keys bound to console lines: tools/scenarios/console-binds.ts)
ALL.push(CONSOLE_BINDS_SCENARIOS);
// appended (a game's brief, opened by its key: tools/scenarios/mode-brief.ts)
ALL.push(MODE_BRIEF_SCENARIOS);

function merge(): Scenarios {
  const out: Record<string, Scenarios[string]> = {};
  for (const group of ALL) {
    for (const [name, scenario] of Object.entries(group)) {
      if (out[name]) throw new Error(`Scenario "${name}" is defined twice`);
      out[name] = scenario;
    }
  }
  return out;
}

export const SCENARIOS: Scenarios = merge();

/**
 * The map a scenario's page opens on (tools/shot.ts adds `map=` unless
 * SHOT_QUERY names one): Dust Yard for every scenario written before Dust
 * Valley became the default map (their spots are Dust Yard's), Dust Valley
 * for its own. A scenario may still `reopen` on another map.
 */
export function pageMapFor(name: string): string {
  if (name in WILDCARD_SCENARIOS) return "wildcard";
  if (name in SHARDFALL_SCENARIOS) return "meridian";
  if (name in DEADWATCH_SCENARIOS) return "quarantine";
  if (name in TERRAIN_SCENARIOS) return "doghouse";
  if (name in DOGHOUSE_SCENARIOS) return "doghouse";
  // Heist's world pieces stand on the test annex (src/maps/test-annex.ts).
  if (name in HEIST_WORLD_SCENARIOS) return "test-annex";
  // Heist's characters stand on its test map (src/maps/heist-test.ts).
  if (name in HEIST_LOOKS_SCENARIOS) return "test-heist";
  // Heist's guards are shown on the heist's test map (src/maps/heist-test.ts), which the scenario reopens in its mode.
  if (name in HEIST_GUARDS_SCENARIOS) return "test-heist";
  // Heist's level is the Depot (src/maps/depot); the scenario reopens the page in the heist's mode.
  if (name in HEIST_LEVEL_SCENARIOS || name in HEIST_TAKE_SCENARIOS || name in HEIST_CHASE_SCENARIOS || name in HEIST_SHUFFLE_SCENARIOS) return "depot";
  // Strike's first map (src/maps/dust-strike).
  if (name in STRIKE_MAP_SCENARIOS) return "dust-strike";
  if (name in OLD_TOWN_SCENARIOS || name in COMMANDER_SCENARIOS) return "old-town";
  // Strike over a link: its page warmed up on the map its server plays (tools/scenarios/strike-online.ts).
  if (name in STRIKE_ONLINE_SCENARIOS) return "dust-strike";
  if (name in SEATS_SCENARIOS) return "dust-strike";
  return name in VALLEY_SCENARIOS || name in EMPLACEMENT_SCENARIOS || name in DRONE_SCENARIOS || name in VEHICLE_SCENARIOS || name in QUAD_SCENARIOS || name in VEHICLE_LIGHTS_SCENARIOS || name in BOOT_SCENARIOS || name in FIRE_LOOK_SCENARIOS ? "dust-valley" : "dust-yard";
}

/**
 * The other URL options a scenario's page opens with (tools/shot.ts adds them after SHOT_QUERY's, which win): the
 * mode of a scenario staged in one — so its page is built once, not opened and reopened.
 */
export function pageOptionsFor(name: string): string {
  if (name in WILDCARD_SCENARIOS) return "mode=wildcard&bots=7v8&ai=0";
  if (name === "shardfall-demo") return "mode=shardfall-demo&bots=0v0&ai=1";
  if (name in SHARDFALL_SCENARIOS) return "mode=shardfall&bots=4v5&ai=1";
  if (name in DEADWATCH_SCENARIOS) return "mode=deadwatch&bots=0v0&ai=1";
  if (name === "tutorial" || name === "tutorial-cheats") return "mode=tutorial";
  if (name in HAMMER_SCENARIOS) return "mode=sandbox&bots=0v0";
  if (name === "commander-live" || name === "commander-possess" || name === "commander-sound") return "mode=basewar";
  if (name in COMMANDER_SCENARIOS) return "commander=demo&bots=0v0";
  if (name in ESCORT_DRONE_SCENARIOS || name in MEDIC_DRONE_SCENARIOS || name in DRONE_COMBAT_SCENARIOS) return "mode=sandbox&bots=0v0";
  if (name in TERRAIN_SCENARIOS) return "mode=sandbox&bots=0v0";
  if (name in DOGHOUSE_SCENARIOS) return "mode=sandbox&bots=0v0";
  return name in HEIST_LOOKS_SCENARIOS ? "mode=heist" : "";
}
