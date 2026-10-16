/**
 * The safe (docs/plan M14; sim/heist/safe.ts): its lock gives to a held E
 * with a lockpick — eight seconds, standing still, unhurt, in reach —, then
 * it stands open and what it held lies in front of it for the opener's side.
 * Soldiers walk round it.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS, LOOTS, SAFES } from "../src/sim/content";
import { SAFE as SAFE_DEF } from "../src/sim/content/heist";
import { applyDamage } from "../src/sim/damage/damage";
import { inSafe, LOOT } from "../src/sim/heist/loot";
import { CRACK_SAFE, MOUTH, SAFE, SAFE_REACH } from "../src/sim/heist/safe";
import type { SafeEntity } from "../src/sim/heist/types";
import { putIn } from "../src/sim/loadout";
import { parseMap } from "../src/sim/map-parser";
import { isPlacementKind, PLACEMENT_KINDS } from "../src/sim/map-placements";
import type { MapDef } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { interactable } from "../src/sim/world/interact";
import { blow } from "./damage-fixtures";
import { addAt, cmd, of, runTicks, type Logged } from "./sim-fixtures";

/** A walled yard with a safe at (10.5, 4.5), its door facing west (toward the thief's side). */
const VAULT: MapDef = {
  id: "test-vault",
  name: "Vault",
  map: [
    "HHHHHHHHHHHHHHHHHHHH",
    "H..................H",
    "H.A..............B.H",
    "H..................H",
    "H..................H",
    "H..................H",
    "H..................H",
    "HHHHHHHHHHHHHHHHHHHH",
  ],
  entities: [{ kind: "safe", x: 10.5, y: 4.5, angle: Math.PI }],
};
const MAP = parseMap(VAULT);

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const E = (s: Soldier, extra: Partial<Parameters<typeof cmd>[0]> = {}) => cmd({ aimAngle: s.aim, buttons: BUTTON.Use, ...extra });
const holdUse = (sim: Sim, who: Soldier, seconds: number): Logged[] => runTicks(sim, ticks(seconds), () => new Map([[who.id, E(who)]]));
const busyOf = (log: readonly Logged[]) => of(log, "busy").map((e) => [e.what, e.state, e.reason ?? ""]);

/** A thief with a lockpick a metre west of the safe, facing it, and a guard with keys by the east wall. */
function setup(): { sim: Sim; thief: Soldier; guard: Soldier; safe: SafeEntity } {
  const sim = new Sim(MAP, { seed: 3, rules: { infiniteAmmo: false } });
  const thief = addAt(sim, 9.5, 4.5, { primary: null });
  const guard = addAt(sim, 16.5, 4.5, { team: 1, primary: null, aim: Math.PI });
  putIn(sim.state, thief, "lockpick");
  putIn(sim.state, guard, "keys");
  return { sim, thief, guard, safe: sim.world.all(SAFE)[0]! };
}

describe("the safe", () => {
  test("is content and a map placement: a fixture with a definition, shut where the map put it", () => {
    expect(SAFES.all.map((d) => d.id)).toEqual(["safe"]);
    expect(SAFE_DEF).toMatchObject({ time: 8, tool: "lockpick", loot: "loot-bag" });
    expect(LOOTS.has(SAFE_DEF.loot)).toBe(true);
    expect(ITEMS.all.some((d) => d.tags.includes(SAFE_DEF.tool))).toBe(true);
    expect(isPlacementKind("safe") && PLACEMENT_KINDS.safe.category).toBe("fixture");
    const { safe } = setup();
    expect(safe).toMatchObject({ kind: "safe", def: "safe", x: 10.5, y: 4.5, angle: Math.PI, open: false, by: -1, openedAt: -1 });
  });

  test("E held with a lockpick works its lock for eight seconds; then it stands open and the loot lies in front of it", () => {
    const { sim, thief, safe } = setup();
    expect(interactable(sim, thief)).toBe(safe);
    const start = runTicks(sim, 1, () => new Map([[thief.id, E(thief)]]));
    expect(busyOf(start)).toEqual([[CRACK_SAFE, "start", ""]]);
    expect(thief.busy).toMatchObject({ what: CRACK_SAFE, total: 8, entity: safe.id, item: "lockpick" });
    holdUse(sim, thief, 7.9);
    expect(safe.open).toBe(false);
    expect(sim.world.all(LOOT)).toEqual([]);
    const end = holdUse(sim, thief, 0.2);
    expect(busyOf(end)).toEqual([[CRACK_SAFE, "done", ""]]);
    expect(safe).toMatchObject({ open: true, by: thief.id });
    expect(safe.openedAt).toBeCloseTo(8, 1);
    expect(of(end, "heist").map((e) => [e.what, e.by, e.entityId, e.note])).toEqual([["safe", thief.id, safe.id, "safe"]]);
    // Its bolts are heard, put down to whoever opened it.
    expect(of(end, "noise").map((e) => [e.source, e.reach, e.by, e.sourceId])).toEqual([["safe", SAFE_DEF.noise, thief.id, safe.id]]);
    // What it holds: one bag in its mouth (its door faces west) — inside its footprint, where nobody stands —, the
    // opener's side's.
    const [bag] = sim.world.all(LOOT);
    expect(bag).toMatchObject({ def: "loot-bag", carrier: -1, safe: safe.id, owner: thief.id, team: thief.team, taken: false, z: MOUTH.z });
    expect(inSafe(bag!)).toBe(true);
    expect(bag!.x).toBeCloseTo(safe.x - (SAFE_DEF.radius - MOUTH.inside), 9);
    expect(Math.hypot(bag!.x - safe.x, bag!.y - safe.y)).toBeLessThan(SAFE_DEF.radius);
    expect(bag!.y).toBeCloseTo(safe.y, 9);
    // The lock is done with: the next E is the bag's.
    sim.step(new Map([[thief.id, cmd({ aimAngle: thief.aim })]]));
    expect(interactable(sim, thief)).toBe(bag!);
    sim.step(new Map([[thief.id, E(thief)]]));
    expect(bag!.carrier).toBe(thief.id);
    expect([inSafe(bag!), bag!.z]).toEqual([false, 0]);
    expect(thief.busy).toBeNull();
  });

  test("the work is lost when E is let go and when a blow lands — the move keys hold the thief still", () => {
    const { sim, thief, guard, safe } = setup();
    holdUse(sim, thief, 3);
    expect(busyOf(runTicks(sim, 1, () => new Map([[thief.id, cmd({ aimAngle: thief.aim })]])))).toEqual([[CRACK_SAFE, "cancel", "released"]]);
    // From the start again, and this time its move keys go down: not heard — it works on where it is.
    holdUse(sim, thief, 3);
    expect(thief.busy?.left).toBeCloseTo(5, 1);
    const x = thief.x;
    const walk = runTicks(sim, ticks(0.5), () => new Map([[thief.id, E(thief, { moveX: -1 })]]));
    expect(busyOf(walk)).toEqual([]);
    expect(thief.x).toBeCloseTo(x, 2);
    runTicks(sim, 1, () => new Map([[thief.id, cmd({ aimAngle: thief.aim })]]));
    // Hit while it works: the work is lost.
    thief.x = 9.5;
    thief.vx = 0;
    sim.step(new Map([[thief.id, cmd({ aimAngle: thief.aim })]]));
    holdUse(sim, thief, 2);
    expect(thief.busy?.what).toBe(CRACK_SAFE);
    applyDamage(sim, thief.id, blow({ damage: 5, attackerId: guard.id }));
    expect(thief.busy).toBeNull();
    expect(safe.open).toBe(false);
    expect(sim.world.all(LOOT)).toEqual([]);
  });

  test("out of reach, or without the tool, E does nothing to it", () => {
    const { sim, thief, guard, safe } = setup();
    thief.x = safe.x - SAFE_REACH - 0.2;
    expect(interactable(sim, thief)).toBeNull();
    // A guard has keys, not a lockpick: a safe's lock is not a door's.
    guard.x = 11.5;
    expect(interactable(sim, guard)).toBeNull();
    holdUse(sim, guard, 1);
    expect(guard.busy).toBeNull();
    // The lockpick lost while it works: the work stops.
    thief.x = 9.5;
    holdUse(sim, thief, 1);
    expect(thief.busy?.what).toBe(CRACK_SAFE);
    thief.items = thief.items.filter((it) => it.def !== "lockpick");
    holdUse(sim, thief, 0.1);
    expect(thief.busy).toBeNull();
  });

  test("two at one lock: the first to finish opens it, the other's work stops", () => {
    const { sim, thief, safe } = setup();
    const second = addAt(sim, 10.5, 5.5, { primary: null, aim: -Math.PI / 2 });
    putIn(sim.state, second, "lockpick");
    holdUse(sim, thief, 2);
    const log = runTicks(sim, ticks(6.2), () => new Map([[thief.id, E(thief)], [second.id, E(second)]]));
    expect(safe).toMatchObject({ open: true, by: thief.id });
    expect(of(log, "busy").filter((e) => e.soldierId === second.id).map((e) => [e.state, e.reason ?? ""])).toEqual([["start", ""], ["cancel", "moved"]]);
    expect(sim.world.all(LOOT).length).toBe(1);
  });

  test("the guards cannot carry off what a thief's lock work let out", () => {
    const { sim, thief, guard, safe } = setup();
    holdUse(sim, thief, 8.1);
    const [bag] = sim.world.all(LOOT);
    guard.x = bag!.x - 0.7;
    guard.y = bag!.y;
    thief.x = 3.5;
    expect(interactable(sim, guard)).toBeNull();
    expect(safe.open).toBe(true);
  });

  test("it stands on the floor: a soldier walks round it, not through it", () => {
    const { sim, thief, safe } = setup();
    thief.x = 8.5;
    runTicks(sim, ticks(2), () => new Map([[thief.id, cmd({ moveX: 1 })]]));
    // Stopped at its footprint (the body's radius and the safe's), never inside it.
    expect(Math.hypot(thief.x - safe.x, thief.y - safe.y)).toBeGreaterThanOrEqual(SAFE_DEF.radius + thief.radius - 1e-6);
    expect(thief.x).toBeLessThan(safe.x);
  });

  test("a restart shuts it and takes the loot back", () => {
    const { sim, thief } = setup();
    holdUse(sim, thief, 8.1);
    expect(sim.world.all(LOOT).length).toBe(1);
    sim.reset();
    expect(sim.world.all(SAFE)[0]).toMatchObject({ open: false, by: -1 });
    expect(sim.world.all(LOOT)).toEqual([]);
  });
});
