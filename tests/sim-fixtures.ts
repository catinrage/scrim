/**
 * Shared helpers for the sim gameplay tests (not a test file itself): a small
 * firing range, soldiers placed by hand, and a runner that records every event
 * with the tick it happened on.
 */
import { idleCommand, type Command } from "../src/sim/command";
import type { SimEvent, SimEventType } from "../src/sim/events";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { Sim, type SimOptions } from "../src/sim/sim";
import { fullItem, type Soldier } from "../src/sim/state";
import type { GunId, Team } from "../src/sim/types";
import { TICK_DT } from "../src/sim/types";

/**
 * 50 × 9 open range with walls all round. `r` is a weapon rack holding a
 * Longshot; `D` dummies stand at known spots. Spawns: A (team 0), B (team 1).
 */
export const RANGE_DEF: MapDef = {
  id: "test-range",
  name: "Test Range",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H................................................H",
    "H.A..............................................H",
    "H................................................H",
    "H................................................H",
    "H................................................H",
    "H.r............................................B.H",
    "H................................................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
  legend: { r: { marker: { kind: "prop", prop: "rack", weapon: "longshot" } } },
};
export const RANGE = parseMap(RANGE_DEF);

/** Same range with two dummies on the firing line (x = 12.5 and 32.5, y = 4.5). */
export const DUMMY_RANGE = parseMap({
  ...RANGE_DEF,
  id: "test-dummies",
  map: RANGE_DEF.map.map((row, y) => (y === 4 ? `${row.slice(0, 12)}D${row.slice(13, 32)}D${row.slice(33)}` : row)),
});

/** A range sim. Infinite ammo is OFF unless the test asks for it (reserves are checked). */
export function rangeSim(opts: SimOptions & { map?: typeof RANGE } = {}): Sim {
  return new Sim(opts.map ?? RANGE, { seed: 7, ...opts, rules: { infiniteAmmo: false, ...opts.rules } });
}

export interface PlaceOpts {
  team?: Team;
  primary?: GunId | null;
  isBot?: boolean;
  aim?: number;
  name?: string;
}

/** Add a soldier at an exact point (not a spawn). */
export function addAt(sim: Sim, x: number, y: number, o: PlaceOpts = {}): Soldier {
  return sim.addSoldier({
    name: o.name ?? "s",
    team: o.team ?? 0,
    isBot: o.isBot ?? false,
    x,
    y,
    aim: o.aim ?? 0,
    ...(o.primary !== undefined ? { primary: o.primary } : {}),
  });
}

/** Put a gun in a soldier's hand, ready to fire. */
export function arm(s: Soldier, gun: GunId): void {
  const slot = gun === "sidearm" ? 1 : 0;
  s.slots[slot] = fullItem(gun);
  s.activeSlot = slot;
  s.drawTimer = 0;
}

export const cmd = (p: Partial<Command> = {}): Command => ({ ...idleCommand(p.aimAngle ?? 0), ...p });

export type Logged = SimEvent & { at: number };

/**
 * Step `ticks` times. `commands(i)` gives the commands for the i-th step
 * (0-based). Every event is recorded with the tick it happened on.
 */
export function runTicks(sim: Sim, ticks: number, commands: (i: number) => ReadonlyMap<number, Command> = () => new Map()): Logged[] {
  const out: Logged[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.step(commands(i));
    for (const e of sim.log) out.push({ ...e, at: sim.state.tick });
  }
  return out;
}

/** Hold one command for one soldier for `seconds`. */
export const hold = (sim: Sim, id: number, c: Command, seconds: number): Logged[] =>
  runTicks(sim, Math.round(seconds / TICK_DT), () => new Map([[id, c]]));

/** Events of one type, typed. */
export function of<K extends SimEventType>(log: readonly Logged[], type: K): (Extract<SimEvent, { type: K }> & { at: number })[] {
  return log.filter((e) => e.type === type) as (Extract<SimEvent, { type: K }> & { at: number })[];
}

/** Commands alternating press / release of `buttons` (a fresh press every other tick). */
export const tapping = (id: number, buttons: number, base: Partial<Command> = {}) => (i: number) =>
  new Map([[id, cmd({ ...base, buttons: i % 2 === 0 ? buttons : 0 })]]);

export const seconds = (ticks: number): number => ticks * TICK_DT;
