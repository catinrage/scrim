/**
 * Helpers for the snipers' and shotguns' tests (not a test file itself):
 * a long range, a still shooter firing at a soldier a given distance away
 * (scoped, for a scoped gun), counting what it took to kill, and the damage
 * model's own arithmetic for a round in a given zone.
 */
import { BUTTON } from "../src/sim/command";
import { ITEMS, PROFILES } from "../src/sim/content";
import { BODY_ZONES, KEVLAR_ABSORB } from "../src/sim/content/profiles";
import { absorbArmour, falloffDamage } from "../src/sim/damage/damage";
import { resist } from "../src/sim/damage/profiles";
import type { HitscanAction, ItemDef } from "../src/sim/items/types";
import { parseMap } from "../src/sim/map-parser";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { MAX_HP, TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { addAt, arm, cmd, of, RANGE_DEF, rangeSim, runTicks, type Logged } from "./sim-fixtures";

/** 160 × 9: the test range drawn out, walls all round. */
export const LONG_RANGE = parseMap({
  ...RANGE_DEF,
  id: "test-long-range",
  map: RANGE_DEF.map.map((row) => row[0] + row.slice(1, -1).padEnd(158, row[1]) + row.at(-1)),
});

export const fireOfDef = (id: string): HitscanAction => {
  const fire = ITEMS.get(id).fire;
  if (fire?.kind !== "hitscan") throw new Error(`${id} does not shoot`);
  return fire;
};

/** Ticks one cycle of the gun takes (and one more). */
export const cycleTicks = (def: ItemDef): number => Math.ceil(60 / (def.fire as HitscanAction).trigger.rpm / TICK_DT) + 1;

export interface Range {
  sim: Sim;
  shooter: Soldier;
  target: Soldier;
}

/**
 * A shooter at (1.5, 4.5) aiming due east with `gun` (scoped to level 1 if it scopes), a target `d` m east and
 * `dy` m to the side, with `armour`.
 */
export function range(gun: string, d: number, o: { dy?: number; armour?: number; hp?: number; scope?: boolean } = {}): Range {
  const sim = rangeSim({ map: LONG_RANGE, rules: { infiniteAmmo: true } });
  const shooter = addAt(sim, 1.5, 4.5, { team: 0, name: "shooter" });
  arm(sim, shooter, gun);
  const target = addAt(sim, 1.5 + d, 4.5 + (o.dy ?? 0), { team: 1, aim: Math.PI, name: "target" });
  target.armour = o.armour ?? 0;
  if (o.hp !== undefined) target.hp = o.hp;
  if (o.scope !== false && ITEMS.get(gun).alt?.kind === "zoom") runTicks(sim, 1, () => new Map([[shooter.id, cmd({ buttons: BUTTON.Alt })]]));
  return { sim, shooter, target };
}

/** Press Fire once every `every` ticks (default: the gun's cycle) for `shots` presses; every event logged. */
export function fire(r: Range, shots: number, every = cycleTicks(ITEMS.get(r.shooter.items.find((it) => it.uid === r.shooter.hand)!.def))): Logged[] {
  return runTicks(r.sim, every * shots, (i) => new Map([[r.shooter.id, cmd({ aimAngle: 0, buttons: i % every === 0 ? BUTTON.Fire : 0 })]]));
}

/** Presses until the target falls (at most `max`): how many it took, and the hits. */
export function shotsToKill(gun: string, d: number, o: { dy?: number; armour?: number; every?: number; max?: number } = {}): { shots: number; hits: Logged[] } {
  const r = range(gun, d, o);
  const every = o.every ?? cycleTicks(ITEMS.get(gun));
  const hits: Logged[] = [];
  for (let n = 1; n <= (o.max ?? 12); n++) {
    hits.push(...of(fire(r, 1, every), "hit").filter((h) => h.targetId === r.target.id));
    if (!r.target.alive) return { shots: n, hits };
  }
  return { shots: Infinity, hits };
}

/** A zone's offset in the middle of its band (the damage model's BODY_ZONES). */
export function zoneOffset(zone: "centre" | "body" | "graze"): number {
  const i = BODY_ZONES.findIndex((z) => z.id === zone);
  const lo = i > 0 ? BODY_ZONES[i - 1]!.within : 0;
  return (lo + BODY_ZONES[i]!.within) / 2;
}

/**
 * The hp one round of `gun` takes from a soldier `d` m away in `zone`, with `armour` left (and what the kevlar
 * takes: the round's own share through it, `armourPierce`, else half — sim/damage/damage.ts).
 */
export function roundOn(gun: string, d: number, zone: "centre" | "body" | "graze", armour = 0): { hp: number; armour: number } {
  const fire = fireOfDef(gun);
  const landed = resist(PROFILES.get("soldier"), blow({ damage: falloffDamage(fire, d), offset: zoneOffset(zone) })).damage;
  return absorbArmour(landed, armour, fire.armourPierce === undefined ? KEVLAR_ABSORB : 1 - fire.armourPierce);
}

/** Rounds of `gun`, each `d` m away in `zone`, that kill a soldier with full health and `armour` (the model's arithmetic). */
export function roundsToKill(gun: string, d: number, zone: "centre" | "body" | "graze", armour = 0): number {
  let hp = MAX_HP;
  let left = armour;
  for (let n = 1; n <= 50; n++) {
    const hit = roundOn(gun, d, zone, left);
    hp -= hit.hp;
    left -= hit.armour;
    if (hp <= 0) return n;
  }
  return Infinity;
}
