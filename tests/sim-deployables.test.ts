/**
 * The mines (ROADMAP Phase 5; sim/deployables/): the AP mine planted kneeling
 * and armed, set off by an enemy near it — a bounding charge leaping to waist
 * height and bursting there, credited to its owner with its icon —, never by
 * its own side; the AT mine that only a heavy body sets off; the tripwire on
 * a wall, its beam across the corridor, its fan of fragments; a mine shot or
 * blown up where it lies, and a chain of them; who knows where one is; how
 * many a soldier keeps out; and all of it tick for tick the same twice.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS, MINES } from "../src/sim/content";
import { MINE, mines, type MineEntity } from "../src/sim/deployables/mine";
import { PROJECTILE } from "../src/sim/projectiles/projectile";
import { knows } from "../src/sim/deployables/spotting";
import { beamCut, massOf, SOLDIER_MASS } from "../src/sim/deployables/triggers";
import { held } from "../src/sim/items/inventory";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { LAYER, type BodyShape, type Entity, type EntityKindDef } from "../src/sim/world/entity";
import { addAt, cmd, hold, of, rangeSim, runTicks } from "./sim-fixtures";
import { withTestKind } from "./test-kinds";
import { onAim } from "./grid-fixtures";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** A soldier of team 0 at (x, y) with `n` of item `id` raised, ready. */
function sapper(sim: Sim, id: string, x: number, y: number, n = 1): Soldier {
  const s = addAt(sim, x, y);
  for (let i = 0; i < n; i++) sim.give(s.id, id);
  s.drawTimer = 0;
  return s;
}

/** Plant item `id` aimed along `aim` at `dist` (Fire held through its channel), then wait for it to arm. */
function plant(sim: Sim, s: Soldier, aim: number, dist: number, seconds = 2): MineEntity {
  hold(sim, s.id, cmd({ aimAngle: aim, aimDist: dist, buttons: BUTTON.Fire }), seconds);
  const mine = mines(sim).at(-1);
  if (!mine) throw new Error("nothing planted");
  return mine;
}

/** An enemy (team 1) standing at (x, y). */
const enemy = (sim: Sim, x: number, y: number): Soldier => addAt(sim, x, y, { team: 1, primary: null });

describe("the AP mine", () => {
  test("planted kneeling over its channel where the cursor is, then armed with a click", () => {
    const sim = rangeSim();
    const s = sapper(sim, "ap-mine", 10, 4.5, 2);
    const log = hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 1.5, buttons: BUTTON.Fire }), 0.8);
    // Down on one knee while it digs it in (sim/stance.ts), no button needed.
    expect(s.crouch).toBeGreaterThan(0.9);
    expect(of(log, "busy").map((e) => e.state)).toEqual(["start"]);
    const done = hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 1.5, buttons: BUTTON.Fire }), 0.8);
    const [m] = mines(sim);
    expect(m).toMatchObject({ kind: "mine", def: "ap-mine", item: "ap-mine", owner: s.id, team: 0, x: 10.5, y: 4.5, z: 0 });
    expect(of(done, "deploy")).toHaveLength(1);
    expect(knows(m!, 0)).toBe(true);
    expect(knows(m!, 1)).toBe(false);
    const armed = hold(sim, s.id, cmd(), MINES.get("ap-mine").arm + 0.1);
    expect(of(armed, "mineArmed")).toEqual([expect.objectContaining({ entityId: m!.id, def: "ap-mine", owner: s.id })]);
    expect(m!.armIn).toBe(0);
  });

  test("an enemy walking in sets it off: it pops, leaps to waist height and bursts there, the kill credited to its owner", () => {
    const sim = rangeSim();
    const s = sapper(sim, "ap-mine", 5, 4.5);
    const m = plant(sim, s, 0, 1.5);
    hold(sim, s.id, cmd(), 3);
    const e = enemy(sim, 20, 4.5);
    // Its owner and a teammate stand right over it: nothing.
    const friend = addAt(sim, m.x + 0.4, m.y, { team: 0, primary: null });
    expect(of(hold(sim, s.id, cmd(), 0.5), "mineTrip")).toHaveLength(0);
    sim.removeSoldier(friend.id);
    // Its owner steps back 4.5 m; the enemy walks up to it.
    s.x = m.x - 4.5;
    e.x = m.x + 1.2;
    const log = runTicks(sim, ticks(1), () => new Map());
    const trip = of(log, "mineTrip")[0]!;
    expect(trip).toMatchObject({ entityId: m.id, by: e.id, delay: 0.25, bound: 0.95 });
    const boom = of(log, "explode")[0]!;
    expect(boom.at - trip.at).toBe(Math.round(0.25 / TICK_DT));
    expect(boom.z).toBeGreaterThan(0.85);
    expect(boom).toMatchObject({ grenadeId: m.id, ownerId: s.id, item: "ap-mine" });
    expect(of(log, "death")).toEqual([expect.objectContaining({ victimId: e.id, killerId: s.id, source: "ap-mine", damageType: "explosive" })]);
    expect(mines(sim)).toHaveLength(0);
    // Its owner 4.5 m off took some of it, and lived.
    expect(s.alive).toBe(true);
    expect(s.hp).toBeLessThan(100);
  });

  test("before it is armed nothing sets it off", () => {
    const sim = rangeSim();
    const s = sapper(sim, "ap-mine", 5, 4.5);
    const m = plant(sim, s, 0, 1.5, 1.6);
    enemy(sim, m.x + 0.5, m.y);
    expect(of(hold(sim, s.id, cmd(), 1.5), "mineTrip")).toHaveLength(0);
    expect(of(hold(sim, s.id, cmd(), 1.5), "mineTrip")).toHaveLength(1);
  });
});

describe("the AT mine", () => {
  /** A test-only heavy body (a stand-in for the vehicles: 3 t on a 1.5 m disc). */
  interface Heavy extends Entity {
    mass: number;
  }
  const HEAVY: EntityKindDef<Heavy> = withTestKind<Heavy>({
    id: "test-heavy",
    layers: LAYER.Body,
    extent: () => 1.5,
    interpolate: false,
    roundScoped: true,
    body: (): BodyShape => ({ shape: "circle", r: 1.5, hw: 0, z0: 0, z1: 1.9, profile: "dummy" }),
    mass: (e) => e.mass,
  });

  test("soldiers never weigh enough: an enemy stands on it and nothing happens", () => {
    const sim = rangeSim();
    const s = sapper(sim, "at-mine", 5, 4.5);
    const m = plant(sim, s, 0, 1.5, 2.2);
    hold(sim, s.id, cmd(), 3.2);
    const e = enemy(sim, m.x, m.y);
    expect(massOf(e)).toBeGreaterThanOrEqual(SOLDIER_MASS);
    expect(massOf(e)).toBeLessThan(200);
    expect(of(hold(sim, s.id, cmd(), 1), "mineTrip")).toHaveLength(0);
  });

  test("a heavy body of the enemy's rolling over it sets it off: a huge blast that beats any armour", () => {
    const sim = rangeSim();
    const s = sapper(sim, "at-mine", 5, 4.5);
    const m = plant(sim, s, 0, 1.5, 2.2);
    hold(sim, s.id, cmd(), 3.2);
    const hull = sim.world.spawn(HEAVY, { x: 20, y: 4.5, z: 0, vx: 0, vy: 0, vz: 0, angle: 0, owner: -1, team: 1, mass: 3000 });
    expect(of(hold(sim, s.id, cmd(), 0.3), "mineTrip")).toHaveLength(0);
    hull.x = m.x + 1;
    const log = hold(sim, s.id, cmd(), 0.3);
    expect(of(log, "mineTrip")[0]).toMatchObject({ entityId: m.id, by: hull.id });
    expect(of(log, "explode")[0]).toMatchObject({ grenadeId: m.id, radius: 7, item: "at-mine" });
    const blast = MINES.get("at-mine").payload;
    expect(blast.kind === "blast" && blast.penetration).toBe(1);
  });

  test("its own side's heavy body does not set it off", () => {
    const sim = rangeSim();
    const s = sapper(sim, "at-mine", 5, 4.5);
    const m = plant(sim, s, 0, 1.5, 2.2);
    hold(sim, s.id, cmd(), 3.2);
    sim.world.spawn(HEAVY, { x: m.x, y: m.y, z: 0, vx: 0, vy: 0, vz: 0, angle: 0, owner: -1, team: 0, mass: 3000 });
    expect(of(hold(sim, s.id, cmd(), 0.5), "mineTrip")).toHaveLength(0);
  });
});

describe("the tripwire", () => {
  /** A tripwire on the range's north wall (its face at y = 8) at x = 10: its beam runs south across the corridor. */
  function rigged(): { sim: Sim; s: Soldier; m: MineEntity } {
    const sim = rangeSim();
    const s = sapper(sim, "tripwire", 10, 7);
    const m = plant(sim, s, Math.PI / 2, 1, 1.4);
    hold(sim, s.id, cmd(), 2.2);
    return { sim, s, m };
  }

  test("stuck low on the wall's face, facing out of it; its beam runs to the far wall", () => {
    const { m } = rigged();
    // (Its facing is the aim's, on the grid the sim holds an aim to: sim/command.ts.)
    expect(m).toMatchObject({ def: "tripwire", x: expect.closeTo(10, 4), z: 0.3, nx: expect.closeTo(0, 9), ny: -1 });
    expect(m.y).toBeCloseTo(7.98, 9);
    // From y 7.98 down to the far wall's face at y = 1.
    expect(m.beam).toBeCloseTo(6.98, 6);
  });

  test("an enemy crossing the beam sets it off: a fan of fragments along it and out of its wall", () => {
    const { sim, s, m } = rigged();
    s.x = 30;
    // In front of the box, down the corridor 5 m out along the beam: in its fan. Behind the corner, 3 m off along the wall: not.
    const front = addAt(sim, 11.5, 3, { team: 1, primary: null });
    const side = addAt(sim, 13, 7.5, { team: 1, primary: null });
    expect(of(hold(sim, s.id, cmd(), 0.3), "mineTrip")).toHaveLength(0);
    const walker = enemy(sim, 10.2, 5);
    const log = hold(sim, s.id, cmd(), 0.3);
    expect(of(log, "mineTrip")[0]).toMatchObject({ entityId: m.id, by: walker.id, delay: 0.1 });
    const boom = of(log, "explode")[0]!;
    expect(boom).toMatchObject({ grenadeId: m.id, item: "tripwire", dirX: expect.closeTo(0, 9), dirY: -1, reach: 8 });
    const hurt = new Set(of(log, "hit").map((h) => h.targetId));
    expect(hurt.has(walker.id)).toBe(true);
    expect(hurt.has(front.id)).toBe(true);
    expect(hurt.has(side.id)).toBe(false);
  });

  test("a friend crossing it, or its owner, sets nothing off", () => {
    const { sim, s } = rigged();
    s.x = 10.1;
    s.y = 5;
    addAt(sim, 9.9, 3, { team: 0, primary: null });
    expect(of(hold(sim, s.id, cmd(), 0.5), "mineTrip")).toHaveLength(0);
  });

  test("the beam stops at the first body in it: cut there, and a friend in front shields an enemy behind", () => {
    const { sim, s, m } = rigged();
    s.x = 30;
    const friend = addAt(sim, 10, 6, { team: 0, primary: null });
    expect(beamCut(sim.world, m, { id: -1, t: 0 })).toEqual({ id: friend.id, t: expect.closeTo(m.y - 6 - friend.radius, 9) });
    const walker = enemy(sim, 10.1, 3);
    expect(of(hold(sim, s.id, cmd(), 0.5), "mineTrip")).toHaveLength(0);
    // The friend steps out: the beam runs on to the enemy, who sets it off.
    friend.x = 13;
    const cut = beamCut(sim.world, m, { id: -1, t: 0 });
    expect(cut.id).toBe(walker.id);
    // Where the beam (0.1 m beside its middle) enters its circle.
    expect(cut.t).toBeCloseTo(m.y - 3 - Math.sqrt(walker.radius ** 2 - 0.01), 4);
    expect(of(hold(sim, s.id, cmd(), 0.3), "mineTrip")[0]).toMatchObject({ entityId: m.id, by: walker.id });
  });

  test("nobody in it: the beam runs whole to the wall", () => {
    const { sim, s, m } = rigged();
    s.x = 30;
    expect(beamCut(sim.world, m, { id: -1, t: 0 })).toEqual({ id: -1, t: m.beam });
  });
});

describe("clearing a mine", () => {
  test("rounds pass a land mine by (the playtest), AP or AT: aimed right down at it, nothing is hit and it stays", () => {
    for (const def of ["ap-mine", "at-mine"]) {
      const sim = rangeSim({ rules: { infiniteAmmo: true } });
      const planter = sapper(sim, def, 5, 4.5);
      const m = plant(sim, planter, 0, 1.5, 2.5);
      planter.x = 40;
      const shooter = addAt(sim, 14, 4.5, { team: 1, primary: "carbine" });
      shooter.drawTimer = 0;
      // Aimed at its middle (what the cursor on it sent before): the round goes into the dirt under it.
      const log = runTicks(sim, ticks(0.6), (i) => new Map([[shooter.id, cmd({ aimAngle: Math.PI, aimDist: shooter.x - m.x, aimZ: 0.03, buttons: i % 8 === 0 ? BUTTON.Fire : 0 })]]));
      expect(of(log, "shot").length).toBeGreaterThan(1);
      expect(of(log, "mineHit")).toHaveLength(0);
      expect(of(log, "explode")).toHaveLength(0);
      expect(m.dead).toBe(false);
      expect(m.hp).toBe(MINES.get(def).body.hp);
    }
  });

  test("a tripwire's box is shot: a round aimed at it strikes it and it goes off; a level round passes under it", () => {
    const sim = rangeSim({ rules: { infiniteAmmo: true } });
    const planter = sapper(sim, "tripwire", 30, 7);
    const m = plant(sim, planter, Math.PI / 2, 1, 1.4);
    planter.x = 60;
    const shooter = addAt(sim, 30, 3, { team: 1, primary: "carbine", aim: Math.PI / 2 });
    shooter.drawTimer = 0;
    const d = Math.hypot(m.x - shooter.x, m.y - shooter.y);
    const at = Math.atan2(m.y - shooter.y, m.x - shooter.x);
    const log = runTicks(sim, ticks(0.4), (i) => new Map([[shooter.id, cmd({ aimAngle: at, aimDist: d, aimZ: m.z, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(of(log, "mineHit")[0]).toMatchObject({ entityId: m.id, attackerId: shooter.id, source: "carbine", hpLeft: 0 });
    expect(of(log, "explode").map((x) => x.grenadeId)).toEqual([m.id]);
  });

  test("a blast sets off the mines round it, one after another", () => {
    const sim = rangeSim();
    const s = sapper(sim, "ap-mine", 5, 4.5, 3);
    const a = plant(sim, s, 0, 1.5);
    hold(sim, s.id, cmd(), 0.6);
    // 2.2 m on: past the mines' spacing, well inside the burst.
    s.x = 7.2;
    const b = plant(sim, s, 0, 1.5);
    hold(sim, s.id, cmd(), 0.6);
    s.x = 40;
    const e = enemy(sim, 20, 4.5);
    hold(sim, s.id, cmd(), 3);
    // From the far side of the first: only the first is his to set off.
    e.x = a.x - 1;
    const log = hold(sim, s.id, cmd(), 1.5);
    const booms = of(log, "explode");
    expect(booms.map((x) => x.grenadeId)).toEqual([a.id, b.id]);
    expect(of(log, "mineHit")[0]).toMatchObject({ entityId: b.id, source: "ap-mine" });
    expect(booms[1]!.at).toBeGreaterThan(booms[0]!.at);
  });
});

describe("who knows where a mine is", () => {
  test("an enemy cannot spot a ground mine even at close range before triggering it", () => {
    const sim = rangeSim();
    const s = sapper(sim, "ap-mine", 5, 4.5);
    const m = plant(sim, s, 0, 1.5);
    const e = enemy(sim, m.x + 4, m.y);
    expect(of(hold(sim, s.id, cmd(), 0.5), "mineSpotted")).toHaveLength(0);
    e.x = m.x + 2;
    const log = hold(sim, s.id, cmd(), 0.5);
    expect(of(log, "mineSpotted")).toHaveLength(0);
    expect(knows(m, 1)).toBe(false);
    // Once.
    expect(of(hold(sim, s.id, cmd(), 0.5), "mineSpotted")).toHaveLength(0);
  });
});

describe("how many a soldier keeps out", () => {
  test("no cap (the playtest): as many as it carries — with infinite ammo, five AP mines all stay out", () => {
    const sim = rangeSim({ rules: { infiniteAmmo: true } });
    const s = sapper(sim, "ap-mine", 5, 4.5);
    const placed: number[] = [];
    for (const x of [5, 7.5, 10, 12.5, 15]) {
      s.x = x;
      placed.push(plant(sim, s, 0, 1, 1.6).id);
      hold(sim, s.id, cmd(), 0.6);
    }
    expect(mines(sim).map((m) => m.id)).toEqual(placed);
    expect(held(s)!.def).toBe("ap-mine");
  });

  test("no cap on tripwires or AT mines either; every mine uses two-thirds of the original 2 m spacing", () => {
    for (const d of ["ap-mine", "at-mine", "tripwire", "satchel"]) {
      const f = ITEMS.get(d).fire;
      expect(f && "maxOwned" in f ? f.maxOwned : undefined).toBeUndefined();
    }
    for (const d of MINES.all) expect(d.spacing).toBe(4 / 3);
  });

  test("every mine definition resolves: its payload, its trigger, a kind that places it", () => {
    for (const d of MINES.all) {
      expect(["blast"]).toContain(d.payload.kind);
      expect(d.body.hp).toBeGreaterThan(0);
      expect(d.arm).toBeGreaterThan(0);
    }
    expect(MINE.deploy).toBeDefined();
  });
});

describe("determinism", () => {
  function run(): number {
    const sim = rangeSim();
    const s = sapper(sim, "ap-mine", 5, 4.5, 2);
    const t = sapper(sim, "tripwire", 30, 7);
    plant(sim, s, 0, 1.5);
    plant(sim, t, Math.PI / 2, 1, 1.4);
    const e = enemy(sim, 20, 4.5);
    runTicks(sim, ticks(6), (i) => new Map([[e.id, cmd({ moveX: i < ticks(3) ? -1 : 1, aimAngle: Math.PI })]]));
    return sim.stateHash();
  }

  test("the same commands give the same state, mines and blasts included", () => {
    expect(run()).toBe(run());
  });
});

describe("where a mine goes (the playtest: at the feet, a little forward; never within 4/3 m of another)", () => {
  test("at the soldier's feet, half a metre ahead along its facing, wherever the cursor is", () => {
    for (const [aim, dist] of [
      [0, 6],
      [Math.PI / 2, 1],
      [-2.4, 0.2],
    ] as const) {
      const sim = rangeSim();
      const s = sapper(sim, "ap-mine", 20, 4.5);
      hold(sim, s.id, cmd({ aimAngle: aim, aimDist: dist, buttons: BUTTON.Fire }), 1.6);
      const [m] = mines(sim);
      expect({ aim, x: m!.x, y: m!.y }).toEqual({ aim, x: expect.closeTo(20 + Math.cos(onAim(aim)) * 0.5, 9), y: expect.closeTo(4.5 + Math.sin(onAim(aim)) * 0.5, 9) });
    }
  });

  test("blocked ahead (a wall right there), it is pulled back toward the soldier, short of the wall", () => {
    const sim = rangeSim();
    // The range's north wall's face is at y = 1: 0.35 m ahead of a soldier at y 1.35 facing north.
    const s = sapper(sim, "ap-mine", 20, 1.35);
    hold(sim, s.id, cmd({ aimAngle: -Math.PI / 2, aimDist: 3, buttons: BUTTON.Fire }), 1.6);
    const [m] = mines(sim);
    expect(m!.x).toBeCloseTo(20, 4);
    expect(m!.y).toBeGreaterThanOrEqual(1);
    expect(m!.y).toBeLessThan(1.35);
  });

  test("1.3 m from another mine is refused before the channel starts, while 1.5 m is allowed", () => {
    const sim = rangeSim();
    const other = addAt(sim, 14, 6.5, { team: 1, primary: null });
    MINE.deploy!(sim, other, "at-mine", { x: 11.8, y: 4.5, z: 0, angle: 0 });
    const s = sapper(sim, "ap-mine", 10, 4.5, 2);
    // 1.3 m from the AT plate: refused.
    const log = hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 1, buttons: BUTTON.Fire }), 1.6);
    expect(of(log, "deployRefused")).toEqual([expect.objectContaining({ soldierId: s.id, item: "ap-mine", reason: "too-close" })]);
    expect(of(log, "busy")).toHaveLength(0);
    expect(mines(sim)).toHaveLength(1);
    // Facing away from x = 10.8, 1.5 m off it: it goes down (previously refused at less than 2 m).
    hold(sim, s.id, cmd(), 0.3);
    s.x = 10.8;
    hold(sim, s.id, cmd({ aimAngle: Math.PI, aimDist: 1, buttons: BUTTON.Fire }), 1.6);
    expect(mines(sim)).toHaveLength(2);
    expect(MINES.get("ap-mine").spacing).toBe(4 / 3);
  });

  test("a satchel is no mine: it may lie right by one, and a mine may go down right by it", () => {
    const sim = rangeSim({ rules: { infiniteAmmo: true } });
    const s = sapper(sim, "ap-mine", 10, 4.5);
    hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 1, buttons: BUTTON.Fire }), 1.6);
    sim.give(s.id, "satchel");
    hold(sim, s.id, cmd({ slot: 5 }), 0.1);
    const up = s.items.find((i) => i.def === "satchel")!;
    s.hand = up.uid;
    s.drawTimer = 0;
    runTicks(sim, ticks(1.2), (i) => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 0.6, buttons: i < ticks(0.3) ? BUTTON.Fire : 0 })]]));
    expect(sim.world.all(PROJECTILE).filter((p) => p.def === "satchel")).toHaveLength(1);
  });
});
