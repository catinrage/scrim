/**
 * What the tests of Strike's bomb share (not a test file itself): a live round on the Strike yard with the bomb in an
 * attacker's inventory, and the player's own acts as the commands they are — key 8 takes the bomb in hand, Fire held
 * in a site plants it, G drops it, E held at it defuses it.
 */
import { BUTTON, type Command } from "../src/sim/command";
import { BOMB_ITEM } from "../src/sim/content/strike-bomb";
import { CATEGORIES } from "../src/sim/content";
import { itemOf } from "../src/sim/items/inventory";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { BOMB } from "../src/sim/strike/bomb";
import { bombCarriers } from "../src/sim/strike/bomb-issue";
import { bombCarried } from "../src/sim/strike/bomb-read";
import type { BombEntity } from "../src/sim/strike/bomb-types";
import { TICK_DT } from "../src/sim/types";
import { cmd, runTicks, type Logged } from "./sim-fixtures";
import { goLive, QUICK, sides, SPOT, strikeSim } from "./strike-fixtures";

/** The ticks of `seconds`. */
export const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** The bomb's slot (Command.slot: its category's index — key 8). */
export const BOMB_SLOT = CATEGORIES.get(BOMB_ITEM.category).index;

/** E held by `s`, as it faces (more of a command given). */
export const useCmd = (s: Soldier, extra: Partial<Command> = {}): Command => cmd({ aimAngle: s.aim, buttons: BUTTON.Use, ...extra });

/** Fire held by `s`, as it faces. */
export const fireCmd = (s: Soldier, extra: Partial<Command> = {}): Command => cmd({ aimAngle: s.aim, buttons: BUTTON.Fire, ...extra });

/** `s` holds E for `seconds`. */
export const holdUse = (sim: Sim, s: Soldier, seconds: number, extra: Partial<Command> = {}): Logged[] => runTicks(sim, ticks(seconds), () => new Map([[s.id, useCmd(s, extra)]]));

/** `s` holds Fire for `seconds` (its first tick a press). */
export const holdFire = (sim: Sim, s: Soldier, seconds: number, extra: Partial<Command> = {}): Logged[] => runTicks(sim, ticks(seconds), () => new Map([[s.id, fireCmd(s, extra)]]));

/** `s` lets go of everything for `seconds`. */
export const letGo = (sim: Sim, seconds: number): Logged[] => runTicks(sim, ticks(seconds));

/** `s` presses key 8 and waits out the draw: the bomb is up in its hands. */
export function takeInHand(sim: Sim, s: Soldier): Logged[] {
  const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ aimAngle: s.aim, slot: BOMB_SLOT })]]));
  return [...log, ...letGo(sim, BOMB_ITEM.drawTime + 0.05)];
}

/** `s` presses G (what is in hand is let go of). */
export const pressDrop = (sim: Sim, s: Soldier): Logged[] => runTicks(sim, 1, () => new Map([[s.id, cmd({ aimAngle: s.aim, buttons: BUTTON.Drop })]]));

/** Is the bomb in `s`'s hands? */
export const inHand = (s: Soldier): boolean => itemOf(s, s.hand)?.def === BOMB_ITEM.id;

/** `s` carries the bomb (in hand or not). */
export const carries = (s: Soldier): boolean => bombCarried(s) !== undefined;

/** The bombs lying in the world (dropped, planted, defused). */
export const bombsOf = (sim: Sim): readonly BombEntity[] => sim.world.all(BOMB);

/** The round's one bomb lying in the world. */
export function bombOf(sim: Sim): BombEntity {
  const all = bombsOf(sim);
  if (all.length !== 1) throw new Error(`${all.length} bombs are in the world`);
  return all[0]!;
}

/** The one soldier carrying the bomb. */
export function carrierOf(sim: Sim): Soldier {
  const all = bombCarriers(sim);
  if (all.length !== 1) throw new Error(`${all.length} soldiers carry the bomb`);
  return all[0]!;
}

/** Put `s` at (x, y) at rest. */
export function stand(sim: Sim, s: Soldier, x: number, y: number): void {
  sim.dispatch({ type: "teleport", id: s.id, x, y });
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

/** `s` takes the bomb in hand where it stands and holds Fire through a whole plant. */
export function plant(sim: Sim, s: Soldier): Logged[] {
  return [...takeInHand(sim, s), ...holdFire(sim, s, PLANT + 0.1)];
}

/** A live round: `n` a side, the bomb carried by one attacker (`carrier`; `mate`: another, when there is one). */
export function liveRound(n = 2, seed = 5, modeOptions = QUICK) {
  const sim = strikeSim(modeOptions, { seed });
  const [att, def] = sides(sim, n);
  goLive(sim);
  const carrier = carrierOf(sim);
  const mate = att.find((s) => s.id !== carrier.id) ?? null;
  return { sim, att, def, carrier, mate };
}

/** A live round with the bomb planted by its carrier in site A (where it stands: the site's middle, facing east): the defenders are still at their spawn. */
export function plantedRound(n = 2, seed = 5, modeOptions = QUICK) {
  const round = liveRound(n, seed, modeOptions);
  stand(round.sim, round.carrier, SPOT.site.x, SPOT.site.y);
  plant(round.sim, round.carrier);
  const bomb = bombOf(round.sim);
  if (bomb.state !== "planted") throw new Error(`the bomb is ${bomb.state}, not planted`);
  return { ...round, bomb };
}
