/**
 * Bots from the sandbox panel (PLAN §4 "Sandbox panel": add or remove per
 * team) through the sim's sandbox actions — `addSoldier` / `removeSoldier`,
 * the only writes the ui may make. Names and guns follow the game's roster
 * (client/game.ts addBots); the local player is never removed.
 */
import { MAX_BOTS_PER_TEAM } from "../client/game";
import type { Sim } from "../sim/sim";
import type { GunId, Team } from "../sim/types";

const NAMES: Readonly<Record<Team, readonly string[]>> = {
  0: ["Hawk", "Falcon", "Kestrel", "Merlin", "Harrier", "Osprey", "Kite", "Hobby"],
  1: ["Viper", "Cobra", "Jackal", "Mamba", "Hyena", "Adder", "Krait", "Taipan"],
};
const GUNS: Readonly<Record<Team, readonly GunId[]>> = {
  0: ["carbine", "scattergun", "longshot"],
  1: ["carbine", "longshot", "scattergun"],
};

export { MAX_BOTS_PER_TEAM };

/** Bots on a team. */
export const botCount = (sim: Sim, team: Team): number => sim.state.soldiers.filter((s) => s.isBot && s.team === team).length;

/** Add a bot to `team` (the first free name, the next gun in turn). Returns its id, or -1 at the cap. */
export function addBot(sim: Sim, team: Team): number {
  const n = botCount(sim, team);
  if (n >= MAX_BOTS_PER_TEAM) return -1;
  const taken = new Set(sim.state.soldiers.map((s) => s.name));
  const names = NAMES[team];
  const name = names.find((x) => !taken.has(x)) ?? `${names[n % names.length]} ${Math.floor(n / names.length) + 2}`;
  const guns = GUNS[team];
  return sim.addSoldier({ name, team, isBot: true, primary: guns[n % guns.length]! }).id;
}

/** Remove the newest bot of `team`. Returns its id, or -1 when the team has none. */
export function removeBot(sim: Sim, team: Team): number {
  const bots = sim.state.soldiers.filter((s) => s.isBot && s.team === team);
  const last = bots[bots.length - 1];
  if (!last) return -1;
  sim.removeSoldier(last.id);
  return last.id;
}
