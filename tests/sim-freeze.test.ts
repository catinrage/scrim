/**
 * The freeze grenade in the sim (content/cryo.ts; the `burst` payload, sim/projectiles/burst.ts; the `frost` area;
 * the `frozen`, `thawed` and `chilled` statuses; the held soldier in sim/sim.ts): its burst freezes whoever it reaches
 * within 2 m — not past a wall, its thrower too, friends only with friendly fire — encased 2 s where it stood (no
 * moving, turning, firing or throwing, its stance kept, 5 of cold), then thawed 3 s when no second freeze takes; its
 * vapour chills whoever it reaches (40 % run speed, a slower swing and trigger), 3 s past leaving it; frost puts out
 * fire and a burning soldier, heat melts frost faster; and the same throws on the same seed play out the same.
 */
import { describe, expect, test } from "bun:test";
import type { AreaEntity } from "../src/sim/areas/area";
import { floodHas } from "../src/sim/areas/flood";
import { BUTTON, type Command } from "../src/sim/command";
import { AREAS, ITEMS, PROJECTILES, STATUSES } from "../src/sim/content";
import { FREEZE_GRENADE } from "../src/sim/content/cryo";
import { applyStatus, isHeld, statusAmount, statusMod, statusOf } from "../src/sim/damage/status";
import { held } from "../src/sim/items/inventory";
import { SWING } from "../src/sim/melee/heft";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, hold, of, runTicks, type Logged } from "./sim-fixtures";
import { addCloud, addGrenade, areas } from "./world-fixtures";

/** An open yard (x 1–24, y 1–6) south of a 2.2 m wall (row 7), a corridor beyond it (y 8–9). */
const YARD = parseMap({
  id: "test-freeze-yard",
  name: "Freeze yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHH",
    "HA.......................H",
    "H........................H",
    "H........................H",
    "H........................H",
    "H........................H",
    "H........................H",
    "H########################H",
    "H.......................BH",
    "H........................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
});

const make = (rules: Partial<SimRules> = {}, seed = 5): Sim => new Sim(YARD, { seed, rules: { botsAi: false, infiniteAmmo: true, ...rules } });
const ticks = (s: number): number => Math.round(s / TICK_DT);

/** A freeze grenade going off on the next tick at (x, y), thrown by `by` (its team's): the log of `after` s from then. */
function burstAt(sim: Sim, x: number, y: number, by: Soldier | null, after = 0): Logged[] {
  addGrenade(sim, "freeze-grenade", x, y, { owner: by?.id ?? -1, team: by?.team ?? 0, resting: true, fuse: 0.001 });
  return runTicks(sim, 1 + ticks(after));
}

/** `s` throws `item` along `aim` at a point `dist` m out: the pin held 0.3 s, then let go. The throw's log. */
function throwAt(sim: Sim, s: Soldier, item: string, aim: number, dist: number): Logged[] {
  arm(sim, s, item);
  const c: Partial<Command> = { aimAngle: aim, aimDist: dist };
  const log = runTicks(sim, ticks(0.3), () => new Map([[s.id, cmd({ ...c, buttons: BUTTON.Fire })]]));
  return [...log, ...runTicks(sim, 1, () => new Map([[s.id, cmd(c)]]))];
}

const frostOf = (sim: Sim): AreaEntity | undefined => areas(sim).find((a) => a.def === "frost");
const frozen = (s: Soldier): boolean => statusAmount(s, "frozen") > 0;

describe("the freeze grenade's numbers", () => {
  test("a grenade thrown as the HE, a 1.5 s fuse, a 2 m burst of `frozen` for 2 s that leaves `frost`; bots lob it", () => {
    expect(ITEMS.get("freeze-grenade")).toBe(FREEZE_GRENADE);
    expect(FREEZE_GRENADE).toMatchObject({ category: "grenade", fire: { kind: "throw", projectile: "freeze-grenade" }, bot: { role: "lob" } });
    expect(PROJECTILES.get("freeze-grenade")).toMatchObject({ motion: "bounce", fuse: 1.5, trigger: "fuse", payload: { kind: "burst", status: "frozen", hold: 2, radius: 2, area: "frost" } });
    expect(AREAS.get("frost")).toMatchObject({ radius: 4.5, duration: 6, fade: 2, pool: false, apply: { status: "chilled", hold: 3 } });
    expect(STATUSES.get("frozen")).toMatchObject({ holds: true, rigid: true, blocks: ["frozen"], then: { status: "thawed" }, damage: { type: "cold" } });
    expect(STATUSES.get("thawed").blocks).toEqual(["frozen"]);
    expect(STATUSES.get("chilled").mods).toEqual({ speed: 0.4, turn: 0.5, swing: 0.5, fireRate: 0.7 });
  });

  test("thrown at the cursor, it goes off 1.5 s after the throw and leaves its thrower's frost there", () => {
    const sim = make();
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    const thrown = of(throwAt(sim, s, "freeze-grenade", 0, 9), "throw")[0]!;
    const log = runTicks(sim, ticks(2));
    const burst = of(log, "burst")[0]!;
    expect(burst).toMatchObject({ grenadeId: thrown.grenadeId, ownerId: s.id, status: "frozen", radius: 2, item: "freeze-grenade", took: 0 });
    expect((burst.at - thrown.at) * TICK_DT).toBeCloseTo(1.5, 1);
    expect(Math.hypot(burst.x - (s.x + 9), burst.y - s.y)).toBeLessThan(1.2);
    expect(of(log, "area").find((e) => e.def === "frost")).toMatchObject({ owner: s.id, item: "freeze-grenade", sourceId: thrown.grenadeId });
  });
});

describe("the burst: frozen within 2 m, where its line reaches", () => {
  test("within 2 m of it (to the body's edge) frozen; farther, not — the vapour only chills them as it reaches them", () => {
    const sim = make();
    const thrower = addAt(sim, 2.5, 2.5, { team: 0 });
    // 1 m off; 2.25 m (its edge 1.95 m); 2.7 m (its edge 2.4 m); 3.6 m.
    const close = addAt(sim, 11, 4.5, { team: 1 });
    const edge = addAt(sim, 12.25, 4.5, { team: 1 });
    const out = addAt(sim, 10, 1.8, { team: 1 });
    const far = addAt(sim, 13.4, 3.5, { team: 1 });
    burstAt(sim, 10, 4.5, thrower);
    expect([close, edge].map(frozen)).toEqual([true, true]);
    expect([out, far, thrower].map(frozen)).toEqual([false, false, false]);
    expect(statusOf(close, "frozen")).toMatchObject({ by: thrower.id, source: "freeze-grenade" });
    // The frost rolls out to them: chilled, not frozen.
    runTicks(sim, ticks(1));
    expect([out, far].map((s) => statusAmount(s, "chilled") > 0)).toEqual([true, true]);
    expect([out, far].map(frozen)).toEqual([false, false]);
  });

  test("never past a wall: a soldier a metre beyond the 2.2 m wall is neither frozen nor chilled", () => {
    const sim = make();
    const thrower = addAt(sim, 2.5, 2.5, { team: 0 });
    const beyond = addAt(sim, 10.5, 8.4, { team: 1 });
    const here = addAt(sim, 11.5, 5.5, { team: 1 });
    burstAt(sim, 10.5, 6.4, thrower, 2);
    expect(frozen(here) || statusOf(here, "thawed") !== undefined).toBe(true);
    expect(statusOf(beyond, "frozen")).toBeUndefined();
    expect(statusOf(beyond, "chilled")).toBeUndefined();
    const frost = frostOf(sim)!;
    for (let x = 6; x <= 15; x++) expect(floodHas(frost.flood, x, 8)).toBe(false);
  });

  test("its thrower is frozen too; a friend only with friendly fire on", () => {
    for (const friendlyFire of [false, true]) {
      const sim = make({ friendlyFire });
      const thrower = addAt(sim, 10, 3.5, { team: 0 });
      const friend = addAt(sim, 11, 4.5, { team: 0 });
      burstAt(sim, 10.5, 4, thrower);
      expect({ friendlyFire, thrower: frozen(thrower), friend: frozen(friend) }).toEqual({ friendlyFire, thrower: true, friend: friendlyFire });
    }
  });
});

describe("frozen: encased where it stood", () => {
  test("for 2 s it can't move, turn, fire or throw, takes 5 of cold from the thrower, then thaws and moves again", () => {
    const sim = make();
    const thrower = addAt(sim, 2.5, 2.5, { team: 0 });
    const foe = addAt(sim, 10.5, 4.5, { team: 1, primary: "carbine" });
    foe.armour = 100;
    const flee = cmd({ moveX: 1, buttons: BUTTON.Fire, aimAngle: 2, aimDist: 5 });
    burstAt(sim, 10, 4.5, thrower);
    expect(isHeld(foe)).toBe(true);
    const at = { x: foe.x, y: foe.y, aim: foe.aim, mag: held(foe)!.mag };
    const log = hold(sim, foe.id, flee, 1.9);
    expect(Math.hypot(foe.x - at.x, foe.y - at.y)).toBeLessThan(1e-9);
    expect(foe.aim).toBe(at.aim);
    expect(of(log, "shot").filter((e) => e.soldierId === foe.id)).toEqual([]);
    expect(held(foe)!.mag).toBe(at.mag);
    const thaw = hold(sim, foe.id, flee, 0.3);
    expect(of(thaw, "statusEnd").find((e) => e.targetId === foe.id && e.status === "frozen")?.reason).toBe("faded");
    // 5 of cold over the freeze (kevlar does not stop it), credited to the thrower, the grenade's icon.
    const cold = [...log, ...thaw].filter((e) => e.type === "hit" && e.targetId === foe.id) as Extract<Logged, { type: "hit" }>[];
    expect(cold.reduce((n, h) => n + h.damage, 0)).toBe(5);
    expect(cold.every((h) => h.damageType === "cold" && h.attackerId === thrower.id && h.source === "freeze-grenade")).toBe(true);
    expect(foe.hp).toBe(95);
    expect(isHeld(foe)).toBe(false);
    expect(statusOf(foe, "thawed")).toBeDefined();
    const x = foe.x;
    hold(sim, foe.id, flee, 0.5);
    expect(foe.x).toBeGreaterThan(x + 0.1);
  });

  test("it keeps its stance: crouched it stays down, standing it stays up (no stun's collapse)", () => {
    const sim = make();
    const thrower = addAt(sim, 2.5, 2.5, { team: 0 });
    const up = addAt(sim, 10.5, 4.5, { team: 1 });
    const down = addAt(sim, 9.5, 3.5, { team: 1 });
    hold(sim, down.id, cmd({ buttons: BUTTON.Crouch }), 0.6);
    expect(down.crouch).toBe(1);
    addGrenade(sim, "freeze-grenade", 10, 4, { owner: thrower.id, team: 0, resting: true, fuse: 0.001 });
    runTicks(sim, 1, () => new Map([[down.id, cmd({ buttons: BUTTON.Crouch })]]));
    // Frozen, the one down lets go of Crouch and the one up holds it: neither moves.
    runTicks(sim, ticks(1.5), () => new Map([[down.id, cmd()], [up.id, cmd({ buttons: BUTTON.Crouch })]]));
    expect([frozen(up), frozen(down)]).toEqual([true, true]);
    expect([up.crouch, down.crouch]).toEqual([0, 1]);
  });

  test("no chain-freezing: thawed for 3 s after it, a second burst takes nothing; after that a third freezes again", () => {
    const sim = make();
    const thrower = addAt(sim, 2.5, 2.5, { team: 0 });
    const foe = addAt(sim, 10.5, 4.5, { team: 1 });
    foe.hp = 1000;
    burstAt(sim, 10, 4.5, thrower);
    // A second while frozen: nothing.
    expect(of(burstAt(sim, 10, 4.5, thrower), "burst")[0]!.took).toBe(0);
    runTicks(sim, ticks(2.1));
    expect(frozen(foe)).toBe(false);
    expect(statusOf(foe, "thawed")).toBeDefined();
    // A third while thawed: nothing.
    const again = burstAt(sim, 10, 4.5, thrower);
    expect(of(again, "burst")[0]!.took).toBe(0);
    expect(frozen(foe)).toBe(false);
    runTicks(sim, ticks(3));
    expect(statusOf(foe, "thawed")).toBeUndefined();
    expect(of(burstAt(sim, 10, 4.5, thrower), "burst")[0]!.took).toBe(1);
    expect(frozen(foe)).toBe(true);
  });
});

describe("chilled: stiff with cold in the vapour, 3 s past it", () => {
  test("it runs at 40 %, its aim swings at half the free rate, its trigger cycles 30 % slower", () => {
    const sim = make();
    const s = addAt(sim, 5.5, 3.5, { team: 0, primary: "carbine" });
    applyStatus(sim, s, "chilled", 1, { source: "test", by: -1, hold: 3 });
    expect(statusMod(s, "speed")).toBeCloseTo(0.4, 9);
    // Running east for a second: 40 % of a free run.
    const free = addAt(sim, 5.5, 5.5, { team: 0, primary: "carbine" });
    const x0 = s.x;
    const f0 = free.x;
    runTicks(sim, ticks(1), () => new Map([[s.id, cmd({ moveX: 1 })], [free.id, cmd({ moveX: 1 })]]));
    expect((s.x - x0) / (free.x - f0)).toBeCloseTo(0.4, 1);
    // Its aim swings round at SWING.free × 0.5 rad/s.
    runTicks(sim, 1, () => new Map([[s.id, cmd({ aimAngle: Math.PI / 2 })]]));
    expect(s.aim).toBeCloseTo(SWING.free * 0.5 * TICK_DT, 9);
    // One round: the next is 1 / 0.7 as long coming.
    s.aim = 0;
    arm(sim, s, "carbine");
    s.drawTimer = 0;
    runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Fire, aimAngle: 0 })]]));
    const rpm = (ITEMS.get("carbine").fire as { trigger: { rpm: number } }).trigger.rpm;
    expect(s.fireCooldown).toBeCloseTo(60 / rpm / 0.7, 9);
  });

  test("dosed while it stands in the frost, and for 3 s after it walks out", () => {
    const sim = make();
    const thrower = addAt(sim, 2.5, 2.5, { team: 0 });
    const s = addAt(sim, 13.5, 4.5, { team: 1 });
    burstAt(sim, 10, 4.5, thrower, 1);
    expect(statusAmount(s, "chilled")).toBeGreaterThan(0.5);
    expect(frozen(s)).toBe(false);
    // Out of it, east: still chilled for 3 s from its last dose, then not.
    const log = hold(sim, s.id, cmd({ moveX: 1 }), 6);
    const last = of(log, "status").filter((e) => e.targetId === s.id && e.status === "chilled").at(-1)!;
    const end = of(log, "statusEnd").find((e) => e.targetId === s.id && e.status === "chilled")!;
    expect((end.at - last.at) * TICK_DT).toBeCloseTo(3, 1);
  });
});

describe("frost and fire", () => {
  test("a freeze grenade's frost puts out a Molotov's burning pool, fast", () => {
    const sim = make();
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    throwAt(sim, s, "molotov", 0, 9);
    const fire = (): AreaEntity | undefined => areas(sim).find((a) => a.def === "fire");
    runTicks(sim, ticks(1.2));
    const pool = fire()!;
    expect(pool).toBeDefined();
    const log = burstAt(sim, pool.x + 0.5, pool.y, s, 2);
    expect(of(log, "areaEnd").find((e) => e.areaId === pool.id)?.reason).toBe("smothered");
  });

  test("frost puts out a burning soldier it reaches, and so does a freeze", () => {
    const sim = make();
    const thrower = addAt(sim, 2.5, 2.5, { team: 0 });
    const inFrost = addAt(sim, 13.4, 4.5, { team: 1 });
    const inBurst = addAt(sim, 10.5, 4.5, { team: 1 });
    for (const s of [inFrost, inBurst]) applyStatus(sim, s, "burning", 1, { source: "molotov", by: thrower.id, hold: 5 });
    const log = burstAt(sim, 10, 4.5, thrower, 1);
    for (const s of [inFrost, inBurst]) {
      expect(statusOf(s, "burning")).toBeUndefined();
      expect(of(log, "statusEnd").find((e) => e.targetId === s.id && e.status === "burning")?.reason).toBe("cleansed");
    }
  });

  test("heat melts frost faster: a fire at its heart, a blast in it", () => {
    const strength = (withFire: boolean, blast: boolean): number => {
      const sim = make();
      const frost = addCloud(sim, { def: "frost", x: 12, y: 4.5, age: 2 });
      if (withFire) addCloud(sim, { def: "fire", x: 12.5, y: 4.5, age: 1 });
      if (blast) {
        addGrenade(sim, "he", 12.2, 4.5, { resting: true });
        runTicks(sim, 3);
      }
      runTicks(sim, ticks(0.5));
      return frost.dead ? 0 : frost.strength;
    };
    const plain = strength(false, false);
    expect(plain).toBe(1);
    expect(strength(true, false)).toBeLessThan(0.99);
    expect(strength(false, true)).toBeCloseTo(0.5, 1);
  });
});

describe("the freeze grenade is deterministic", () => {
  test("the same throws on the same seed: the same state, tick for tick", () => {
    const play = (): string[] => {
      const sim = make({ windX: 1, windY: 0.5 }, 21);
      const a = addAt(sim, 3.5, 3.5, { team: 0 });
      addAt(sim, 11.5, 4.5, { team: 1 });
      addAt(sim, 13.5, 2.5, { team: 1 });
      const hashes: string[] = [];
      throwAt(sim, a, "freeze-grenade", 0.05, 9);
      for (let i = 0; i < ticks(8); i++) {
        sim.step(new Map());
        hashes.push(String(sim.stateHash()));
      }
      return hashes;
    };
    expect(play()).toEqual(play());
  });
});
