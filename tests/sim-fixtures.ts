/**
 * Shared helpers for the sim gameplay tests (not a test file itself): a small
 * firing range, soldiers placed by hand, and a runner that records every event
 * with the tick it happened on.
 */
import { idleCommand, type Command } from "../src/sim/command";
import type { SimEvent, SimEventType } from "../src/sim/events";
import { categoryIndex, handCategory, inCategory, itemOf, pickOf, type ItemInstance } from "../src/sim/items/inventory";
import type { ItemId } from "../src/sim/items/types";
import { armWith } from "../src/sim/loadout";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { Sim, type SimOptions } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import type { Team } from "../src/sim/types";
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

/**
 * Change some of a sim's rules in a test: the `setRules` action (sim/actions.ts). The rules are no longer assigned
 * (`sim.rules = { ...sim.rules, … }` is gone: the sim's only inputs are commands and actions) — name the rules that
 * change. Checked like any action: a rule the sim does not have is dropped, a number is held to its range; and where
 * the sim has an environment (`state.env`: a match's), the rules that follow from it are not set this way
 * (sim/environment.ts ENV_RULES: set the hour or the weather instead).
 */
export function setRules(sim: Sim, rules: Partial<SimRules>): void {
  sim.dispatch({ type: "setRules", rules });
}

export interface PlaceOpts {
  team?: Team;
  primary?: ItemId | null;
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

/** Put an item in a soldier's hand, ready: a fresh gun in place of its category's (nothing drops), a belt's kind raised. */
export const arm = (sim: Sim, s: Soldier, id: ItemId): ItemInstance => armWith(sim.state, s, id);

/** Category indices (Command.slot): today's four keys. */
export const SLOT = { primary: 0, sidearm: 1, knife: 2, grenades: 3 } as const;

/** The item a category holds (its pick, used up or not), or null: what `s.slots[i]` was. */
export const slotItem = (s: Soldier, index: number): ItemInstance | null => pickOf(s, index, { infiniteAmmo: true });

/** The category in hand (what `s.activeSlot` was; -1: nothing). */
export const handSlot = (s: Soldier): number => handCategory(s);

/** Hold what category `index` holds at once, no draw (what setting `s.activeSlot` did). */
export function holdSlot(s: Soldier, index: number): ItemInstance {
  const it = slotItem(s, index);
  if (!it) throw new Error(`nothing in category ${index}`);
  s.hand = it.uid;
  s.picks[index] = it.uid;
  return it;
}

/** Raise the carried `id` at once, drawn (what setting `s.activeSlot` and `s.grenadeKind` did). */
export function raise(s: Soldier, id: ItemId): ItemInstance {
  const it = s.items.find((x) => x.def === id);
  if (!it) throw new Error(`${id} is not carried`);
  s.hand = it.uid;
  s.picks[categoryIndex(id)] = it.uid;
  s.drawTimer = 0;
  return it;
}

/** The category Q goes back to (what `s.lastSlot` was; -1: none). */
export function lastSlot(s: Soldier): number {
  const it = itemOf(s, s.lastHand);
  return it ? categoryIndex(it.def) : -1;
}

/** Q's target: what category `index` holds (what setting `s.lastSlot` did). */
export function setLastSlot(s: Soldier, index: number): void {
  s.lastHand = slotItem(s, index)!.uid;
}

/** How many of each grenade the belt holds (what `s.grenades` was). */
export const belt = (s: Soldier): Record<string, number> =>
  Object.fromEntries(inCategory(s, categoryIndex("he")).map((it) => [it.def, it.count]));

/** Set how many of each grenade the belt holds. */
export function setBelt(s: Soldier, counts: Record<string, number>): void {
  for (const it of inCategory(s, categoryIndex("he"))) if (counts[it.def] !== undefined) it.count = counts[it.def]!;
}

/** Drop what category `index` holds without a trace (what `s.slots[i] = null` did). */
export function emptySlot(s: Soldier, index: number): void {
  s.items = s.items.filter((it) => categoryIndex(it.def) !== index);
}

export const cmd = (p: Partial<Command> = {}): Command => ({ ...idleCommand(p.aimAngle ?? 0), ...p });

export type Logged = SimEvent & { at: number };

/**
 * `given`, with an idle command for every human soldier it leaves out: these tests mean "it lets go of everything" by
 * leaving a soldier out, and say so — left without a command, the sim would hold its last one for a while
 * (sim/sim.ts `CommandSet`: the missing-command policy, tested in tests/sim-missing-command.test.ts).
 */
export function letGo(sim: Sim, given: ReadonlyMap<number, Command>): ReadonlyMap<number, Command> {
  let out: Map<number, Command> | null = null;
  for (const s of sim.state.soldiers) {
    if (s.isBot || !s.lastCommand || given.has(s.id)) continue;
    out ??= new Map(given);
    out.set(s.id, idleCommand(s.aim));
  }
  return out ?? given;
}

/**
 * Step `ticks` times. `commands(i)` gives the commands for the i-th step
 * (0-based); a human soldier it leaves out idles (`letGo`). Every event is
 * recorded with the tick it happened on.
 */
export function runTicks(sim: Sim, ticks: number, commands: (i: number) => ReadonlyMap<number, Command> = () => new Map()): Logged[] {
  const out: Logged[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.step(letGo(sim, commands(i)));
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
