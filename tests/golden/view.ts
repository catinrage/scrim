/**
 * The canonical view (foundation §5.1): what the golden logs record of the
 * state, read ONLY through the accessors in this file. A migration step that
 * changes the state's shape (dummies, grenades and drops moving onto the
 * entity store, inventories becoming item instances, blindness becoming a
 * status …) updates these accessors in the same commit, so the view — and the
 * logs — do not change.
 *
 * - Soldiers, by id: position, velocity, aim, hp, armour, alive, and while
 *   alive the item in hand with its magazine and reserve (a grenade: how many
 *   of that kind are carried); blindness; kills and deaths.
 * - World objects, by id: what it is (`grenade:he`, `drop:carbine`, `dummy`,
 *   an area's definition: `smoke`), position and velocity (an area: its
 *   centre, at rest), and a dummy's hp.
 */
import { AREA } from "../../src/sim/areas/area";
import { blindness } from "../../src/sim/damage/status";
import { PICKUP } from "../../src/sim/drops";
import { DUMMY as DUMMY_KIND } from "../../src/sim/dummies";
import { PROJECTILE } from "../../src/sim/projectiles/projectile";
import { heldDef, held, onBelt } from "../../src/sim/items/inventory";
import type { Sim } from "../../src/sim/sim";
import type { Soldier } from "../../src/sim/state";
import { pairs } from "./format";

export interface HandView {
  readonly item: string;
  readonly mag: number;
  readonly reserve: number;
}

export interface SoldierView {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly aim: number;
  readonly hp: number;
  readonly armour: number;
  readonly alive: boolean;
  /** What is in hand (null while dead). */
  readonly hand: HandView | null;
  readonly blind: number;
  readonly kills: number;
  readonly deaths: number;
}

export interface ObjectView {
  readonly id: number;
  readonly what: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  /** A dummy's hp (absent for the rest). */
  readonly hp?: number;
}

// ------------------------------------------------------------------ accessors

/** The item in a living soldier's hand (since P3b an instance in its inventory; a grenade: how many of that kind are on the belt). */
export function handOf(s: Soldier): HandView {
  const item = heldDef(s).id;
  const it = held(s);
  if (it && onBelt(it.def)) return { item, mag: it.count, reserve: 0 };
  return { item, mag: it?.mag ?? 0, reserve: it?.reserve ?? 0 };
}

/** Flash blindness, 0..1 (the `blinded` status since P2.2). */
export const blindnessOf = (s: Soldier): number => blindness(s);

export const killsOf = (s: Soldier): number => s.kills;
export const deathsOf = (s: Soldier): number => s.deaths;

/** The world's objects, in no particular order (`objectViews` sorts them). */
function worldObjects(sim: Sim): ObjectView[] {
  const out: ObjectView[] = [];
  for (const g of sim.world.all(PROJECTILE)) out.push({ id: g.id, what: `grenade:${g.def}`, x: g.x, y: g.y, z: g.z, vx: g.vx, vy: g.vy, vz: g.vz });
  for (const d of sim.world.all(PICKUP)) out.push({ id: d.id, what: `drop:${d.item.def}`, x: d.x, y: d.y, z: d.z, vx: d.vx, vy: d.vy, vz: d.vz });
  for (const d of sim.world.all(DUMMY_KIND)) out.push({ id: d.id, what: "dummy", x: d.x, y: d.y, z: 0, vx: 0, vy: 0, vz: 0, hp: d.hp });
  // Areas (smoke clouds were `state.smokes` before foundation P5): what they are is their definition ("smoke"), at rest.
  for (const a of sim.world.all(AREA)) out.push({ id: a.id, what: a.def, x: a.x, y: a.y, z: 0, vx: 0, vy: 0, vz: 0 });
  return out;
}

// ------------------------------------------------------------------ the view

export function soldierViews(sim: Sim): SoldierView[] {
  return sim.state.soldiers
    .map((s) => ({
      id: s.id,
      x: s.x,
      y: s.y,
      vx: s.vx,
      vy: s.vy,
      aim: s.aim,
      hp: s.hp,
      armour: s.armour,
      alive: s.alive,
      hand: s.alive ? handOf(s) : null,
      blind: blindnessOf(s),
      kills: killsOf(s),
      deaths: deathsOf(s),
    }))
    .sort((a, b) => a.id - b.id);
}

export const objectViews = (sim: Sim): ObjectView[] => worldObjects(sim).sort((a, b) => a.id - b.id);

const LIVING = ["x", "y", "vx", "vy", "aim", "hp", "armour", "alive", "hand", "mag", "reserve", "blind", "kills", "deaths"] as const;
const FALLEN = ["x", "y", "vx", "vy", "aim", "hp", "armour", "alive", "blind", "kills", "deaths"] as const;
const THING = ["x", "y", "z", "vx", "vy", "vz"] as const;
const DUMMY = ["x", "y", "z", "vx", "vy", "vz", "hp"] as const;

/** Each line as last written, by its head: most of the world rests from tick to tick, so most lines are written once. */
const written = new Map<string, { keys: readonly string[]; values: readonly unknown[]; text: string }>();

/** `head key=value …`: the same text for the same values (format.ts `val`), written only when one changed. */
function line(head: string, keys: readonly string[], values: readonly unknown[]): string {
  const last = written.get(head);
  if (last && last.keys === keys && last.values.every((v, i) => Object.is(v, values[i]))) return last.text;
  const text = `${head} ${pairs(keys.map((k, i) => [k, values[i]] as const))}`;
  written.set(head, { keys, values, text });
  return text;
}

/** The view as lines: `S <id> …` per soldier, then `O <id> <what> …` per object. */
export function viewLines(sim: Sim): string[] {
  const out: string[] = [];
  for (const s of soldierViews(sim)) {
    const head = `S ${s.id}`;
    const common = [s.x, s.y, s.vx, s.vy, s.aim, s.hp, s.armour, s.alive];
    const tail = [s.blind, s.kills, s.deaths];
    out.push(s.hand ? line(head, LIVING, [...common, s.hand.item, s.hand.mag, s.hand.reserve, ...tail]) : line(head, FALLEN, [...common, ...tail]));
  }
  for (const o of objectViews(sim)) {
    const values = [o.x, o.y, o.z, o.vx, o.vy, o.vz];
    out.push(o.hp === undefined ? line(`O ${o.id} ${o.what}`, THING, values) : line(`O ${o.id} ${o.what}`, DUMMY, [...values, o.hp]));
  }
  return out;
}
