/**
 * What the tests of Strike's bomb share (not a test file itself): a live round on the Strike yard with the bomb in an
 * attacker's hands, and the player's own acts — hold E in a site, hold E at the bomb — as the commands they are.
 */
import { BUTTON, type Command } from "../src/sim/command";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { BOMB } from "../src/sim/strike/bomb";
import { BOMB_STATE, type BombEntity } from "../src/sim/strike/bomb-types";
import { TICK_DT } from "../src/sim/types";
import { cmd, runTicks, type Logged } from "./sim-fixtures";
import { goLive, QUICK, sides, SPOT, strikeSim } from "./strike-fixtures";

/** The ticks of `seconds`. */
export const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** E held by `s`, as it faces (more of a command given). */
export const useCmd = (s: Soldier, extra: Partial<Command> = {}): Command => cmd({ aimAngle: s.aim, buttons: BUTTON.Use, ...extra });

/** `s` holds E for `seconds`. */
export const holdUse = (sim: Sim, s: Soldier, seconds: number, extra: Partial<Command> = {}): Logged[] => runTicks(sim, ticks(seconds), () => new Map([[s.id, useCmd(s, extra)]]));

/** `s` lets go of everything for `seconds`. */
export const letGo = (sim: Sim, seconds: number): Logged[] => runTicks(sim, ticks(seconds));

/** The bombs in the world. */
export const bombsOf = (sim: Sim): readonly BombEntity[] => sim.world.all(BOMB);

/** The round's one bomb. */
export function bombOf(sim: Sim): BombEntity {
  const all = bombsOf(sim);
  if (all.length !== 1) throw new Error(`${all.length} bombs are in the world`);
  return all[0]!;
}

/** Put `s` at (x, y) at rest — the bomb on its back with it (it rides a tick behind a soldier carried off by hand). */
export function stand(sim: Sim, s: Soldier, x: number, y: number): void {
  sim.dispatch({ type: "teleport", id: s.id, x, y });
  for (const b of bombsOf(sim)) {
    if (b.state === BOMB_STATE.Carried && b.carrier === s.id) {
      b.x = x;
      b.y = y;
    }
  }
}

/** The soldier with id `id`. */
export function soldierOf(sim: Sim, id: number): Soldier {
  const s = sim.state.soldiers.find((x) => x.id === id);
  if (!s) throw new Error(`no soldier ${id}`);
  return s;
}

/** Seconds a plant takes, and a defuse bare-handed and with the kit (content/strike-bomb.ts C4). */
export const PLANT = 3.2;
export const FUSE = 40;
export const DEFUSE = 10;
export const KIT = 5;

/** A live round: `n` a side, the bomb carried by one attacker (`carrier`; `mate`: another, when there is one). */
export function liveRound(n = 2, seed = 5, modeOptions = QUICK) {
  const sim = strikeSim(modeOptions, { seed });
  const [att, def] = sides(sim, n);
  goLive(sim);
  const bomb = bombOf(sim);
  const carrier = soldierOf(sim, bomb.carrier);
  const mate = att.find((s) => s.id !== carrier.id) ?? null;
  return { sim, att, def, bomb, carrier, mate };
}

/** A live round with the bomb planted by its carrier in site A (where it stands: the site's middle, facing east): the defenders are still at their spawn. */
export function plantedRound(n = 2, seed = 5, modeOptions = QUICK) {
  const round = liveRound(n, seed, modeOptions);
  stand(round.sim, round.carrier, SPOT.site.x, SPOT.site.y);
  holdUse(round.sim, round.carrier, PLANT + 0.1);
  if (round.bomb.state !== BOMB_STATE.Planted) throw new Error(`the bomb is ${round.bomb.state}, not planted`);
  return round;
}
