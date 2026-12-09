/**
 * Which game modes a map suits (`MapDef.modes`): the lists the maps share, and the question the hosts ask.
 *
 * A map that names none suits every mode. A map made for one game names it (the Depot: Heist), and the open grounds
 * name the games fought on them — so the menu's setup and the sandbox panel offer the Depot for a heist and the
 * yards for a fight, never the other way round. A hint for whoever offers a choice, not a rule: an address or a
 * server may still put any mode on any map.
 */
import type { MapDef } from "../sim/map-types";

/** The modes an open fighting ground suits: the sandbox, the deathmatches and Elimination. A new mode fought on any ground joins them here. */
export const FIGHT_MODES: readonly string[] = ["sandbox", "tdm", "dm", "elimination", "scripted"];

/** Strike and its practice (sim/teams/mode-strike.ts): a map that marks out their spawns, buy zones and sites names them (sim/strike/map.ts). */
export const STRIKE_MODES: readonly string[] = ["strike", "strike-practice"];

/** Beacon (sim/teams/mode-beacon.ts): a map that marks out its beacon spots names it (sim/beacon/map.ts). */
export const BEACON_MODES: readonly string[] = ["beacon"];
/** Nightfall (sim/teams/mode-nightfall.ts): fought at night on the grounds that suit it — the Depot, made for the dark, and the yards. */
export const NIGHT_MODES: readonly string[] = ["nightfall"];
/** Capture the Flag (sim/teams/mode-ctf.ts): a map that marks out a base for each side (`flag` regions: sim/ctf/map.ts) names it. */
export const CTF_MODES: readonly string[] = ["ctf"];

/** The Tutorial (sim/teams/mode-tutorial.ts): a map a course is laid out on (content/tutorial.ts) names it. */
export const TUTORIAL_MODES: readonly string[] = ["tutorial"];

/** Base war (sim/teams/mode-basewar.ts): a map that marks out its HQs, build ground, pads and lanes names it (sim/basewar/map.ts); the yard stands in until one does. */
export const BASEWAR_MODES: readonly string[] = ["basewar"];

/** Battle Royale (sim/teams/mode-br.ts): big-world maps like Riverbend. */
export const BR_MODES: readonly string[] = ["battle-royale"];

/** Does `map` suit `mode`? An empty mode list needs a server's script; an absent list suits every mode. */
export const mapSuits = (map: Pick<MapDef, "modes">, mode: string, scripted = false): boolean => map.modes === undefined || map.modes.includes(mode) || (scripted && map.modes.length === 0);
