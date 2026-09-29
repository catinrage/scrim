import { describe, expect, test } from "bun:test";
import { FLASH, flashAmount, HE, heDamageAt, SMOKE_DURATION, SMOKE_RADIUS } from "../src/sim/blast";
import { BUTTON } from "../src/sim/command";
import { THROW, throwSpeed } from "../src/sim/grenade-throw";
import { FUSE, PIN_TIME, REDRAW_TIME, throwArc } from "../src/sim/grenades";
import { lineOfSight } from "../src/sim/los";
import { Sim } from "../src/sim/sim";
import type { ProjectileEntity } from "../src/sim/grenades";
import type { SimRules, Soldier } from "../src/sim/state";
import { SOLDIER_RADIUS, TICK_DT, type GrenadeKind } from "../src/sim/types";
import { addAt, cmd, DUMMY_RANGE, hold, of, rangeSim, runTicks } from "./sim-fixtures";
import { addGrenade, dummies, grenades } from "./world-fixtures";
import { PHYS } from "./sim-yards";
import { blindness, blindHold } from "../src/sim/damage/status";
import { STATUSES } from "../src/sim/content";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

function yardSim(rules: Partial<SimRules> = {}): Sim {
  return new Sim(PHYS, { seed: 5, rules: { infiniteAmmo: true, ...rules } });
}

/** A grenade of `kind` in hand, drawn and ready. */
function holding(s: Soldier, kind: GrenadeKind): void {
  s.activeSlot = 3;
  s.grenadeKind = kind;
  s.drawTimer = 0;
}

/** Put a live grenade straight into the world (owner, fuse and motion given). */
function place(sim: Sim, kind: GrenadeKind, x: number, y: number, o: { z?: number; fuse?: number; owner?: Soldier; vx?: number; vy?: number; vz?: number } = {}): ProjectileEntity {
  const { owner, ...rest } = o;
  return addGrenade(sim, kind, x, y, { ...rest, owner: owner?.id ?? -1, team: owner?.team ?? 0 });
}

describe("throwing", () => {
  test("Fire pulls the pin; releasing throws along the aim, as hard as the aim point is far", () => {
    const sim = yardSim();
    const s = addAt(sim, 3.5, 7.5, { aim: 0 });
    holding(s, "he");
    const held = hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 0.5);
    expect(of(held, "pin")).toEqual([expect.objectContaining({ soldierId: s.id, kind: "he", at: 1 })]);
    expect(of(held, "throw")).toHaveLength(0);
    expect(s.grenadeHold).toBe(1);
    const log = runTicks(sim, 1, () => new Map([[s.id, cmd()]]));
    const t = of(log, "throw")[0]!;
    expect(t).toMatchObject({ soldierId: s.id, kind: "he", lob: false, x: 3.5, y: 7.5, z: THROW.height });
    // The command's aim point is 4 m off (cmd's default aimDist).
    expect(Math.hypot(t.vx, t.vy, t.vz)).toBeCloseTo(throwSpeed(sim.map, 3.5, 7.5, 0, 4, FUSE.he), 9);
    expect(Math.hypot(t.vx, t.vy, t.vz)).toBeLessThan(THROW.maxSpeed);
    expect(Math.atan2(t.vz, Math.hypot(t.vx, t.vy))).toBeCloseTo((18 * Math.PI) / 180, 6);
    expect(Math.atan2(t.vy, t.vx)).toBeCloseTo(0, 9);
    expect(grenades(sim).map((g) => g.id)).toEqual([t.grenadeId]);
    expect(grenades(sim)[0]).toMatchObject({ kind: "projectile", def: "he", item: "he", owner: s.id, team: 0 });
    expect(s.grenadeHold).toBe(0);
  });

  test("a quick tap still throws, as soon as the pin is out", () => {
    const sim = yardSim();
    const s = addAt(sim, 3.5, 7.5);
    holding(s, "he");
    const log = runTicks(sim, 40, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    const pin = of(log, "pin")[0]!;
    const t = of(log, "throw")[0]!;
    expect(t.at - pin.at).toBeGreaterThanOrEqual(ticks(PIN_TIME) - 1);
    expect(t.at - pin.at).toBeLessThanOrEqual(ticks(PIN_TIME) + 1);
  });

  test("holding keeps it in hand; switching away puts the pin back", () => {
    const sim = yardSim();
    const s = addAt(sim, 3.5, 7.5);
    holding(s, "he");
    const log = [
      ...hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 3),
      ...runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Fire, slot: 1 })]])),
      ...runTicks(sim, 30),
    ];
    expect(of(log, "throw")).toHaveLength(0);
    expect(of(log, "explode")).toHaveLength(0);
    expect(s.grenadeHold).toBe(0);
    expect(s.activeSlot).toBe(1);
    expect(grenades(sim)).toHaveLength(0);
  });

  test("with infinite grenades the next one is in hand shortly after a throw", () => {
    const sim = yardSim();
    const s = addAt(sim, 3.5, 7.5);
    holding(s, "smoke");
    const period = ticks(REDRAW_TIME + PIN_TIME) + 8;
    const log = runTicks(sim, period * 3, (i) => new Map([[s.id, cmd({ buttons: i % period < 4 ? BUTTON.Fire : 0 })]]));
    expect(of(log, "throw")).toHaveLength(3);
    expect(s.grenades).toEqual({ he: 1, flash: 1, smoke: 1 });
    expect(s.activeSlot).toBe(3);
  });

  test("counted grenades run out: the next kind comes up, then the previous weapon", () => {
    const sim = yardSim({ infiniteAmmo: false });
    const s = addAt(sim, 3.5, 7.5);
    s.grenades = { he: 1, flash: 1, smoke: 0 };
    s.lastSlot = 0;
    holding(s, "he");
    const period = 60;
    const log = runTicks(sim, period * 2, (i) => new Map([[s.id, cmd({ buttons: i % period < 4 ? BUTTON.Fire : 0 })]]));
    expect(of(log, "throw").map((e) => e.kind)).toEqual(["he", "flash"]);
    expect(s.grenades).toEqual({ he: 0, flash: 0, smoke: 0 });
    const switches = of(log, "switch");
    expect(switches[0]).toMatchObject({ slot: 3, from: "he", to: "flash" });
    expect(switches[1]).toMatchObject({ slot: 0, from: "flash", to: "carbine" });
    expect(s.activeSlot).toBe(0);
  });

  test("a thrown grenade flies exactly the predicted arc", () => {
    const sim = yardSim();
    const s = addAt(sim, 3.5, 7.5, { aim: -0.4 });
    holding(s, "he");
    hold(sim, s.id, cmd({ aimAngle: -0.4, buttons: BUTTON.Fire }), 0.3);
    const arc = throwArc(sim.map, s, "he");
    runTicks(sim, 1, () => new Map([[s.id, cmd({ aimAngle: -0.4 })]]));
    const g = grenades(sim)[0]!;
    // Tick for tick until it rests (a 4 m throw rests before its fuse), then it lies where the arc ends.
    for (let k = 1; k < ticks(FUSE.he) - 1; k++) {
      expect({ x: g.x, y: g.y, z: g.z }).toEqual(arc.points[Math.min(k, arc.points.length - 1)]!);
      runTicks(sim, 1);
    }
    expect(arc.rested).toBe(true);
  });

  test("a soldier who dies holding a grenade never throws it", () => {
    const sim = yardSim();
    const s = addAt(sim, 3.5, 7.5);
    const enemy = addAt(sim, 6.5, 7.5, { team: 1, aim: Math.PI });
    holding(s, "he");
    hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 0.3);
    s.hp = 1;
    // Still holding Fire (the pin out) when the bullet lands.
    const log = runTicks(
      sim,
      40,
      (i) =>
        new Map([
          [s.id, cmd({ buttons: BUTTON.Fire })],
          [enemy.id, cmd({ aimAngle: Math.PI, buttons: i === 0 ? BUTTON.Fire : 0 })],
        ]),
    );
    expect(s.alive).toBe(false);
    expect(of(log, "throw")).toHaveLength(0);
    expect(grenades(sim)).toHaveLength(0);
  });
});

describe("fuses", () => {
  /** A throw along the yard's open top row, aimed as far as a throw goes (so it is still rolling when the fuse runs out). */
  function throwAndWatch(kind: GrenadeKind, seconds: number, aim = 0, aimDist: number = THROW.maxRange) {
    const sim = yardSim();
    const s = addAt(sim, 3.5, 1.5, { aim });
    holding(s, kind);
    const log = runTicks(sim, ticks(seconds), (i) => new Map([[s.id, cmd({ aimAngle: aim, aimDist, buttons: i < 16 ? BUTTON.Fire : 0 })]]));
    return { sim, s, log, thrown: of(log, "throw")[0]! };
  }

  test("HE goes off 1.6 s after the throw", () => {
    expect(FUSE.he).toBe(1.6);
    const { sim, s, log, thrown } = throwAndWatch("he", 2.5);
    const e = of(log, "explode");
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ grenadeId: thrown.grenadeId, ownerId: s.id, radius: HE.radius });
    expect(Math.abs((e[0]!.at - thrown.at) * TICK_DT - 1.6)).toBeLessThanOrEqual(TICK_DT);
    expect(grenades(sim)).toHaveLength(0);
  });

  test("a flashbang pops 1.4 s after the throw", () => {
    expect(FUSE.flash).toBe(1.4);
    const { log, thrown } = throwAndWatch("flash", 2);
    const f = of(log, "flash");
    expect(f).toHaveLength(1);
    expect(Math.abs((f[0]!.at - thrown.at) * TICK_DT - 1.4)).toBeLessThanOrEqual(TICK_DT);
  });

  test("smoke starts once the canister comes to rest", () => {
    const sim = yardSim();
    const g = place(sim, "smoke", 12.5, 2.5, { z: 0.6, fuse: FUSE.smoke });
    const log = runTicks(sim, ticks(1.4));
    const rest = of(log, "rest")[0]!;
    const smoke = of(log, "smoke")[0]!;
    expect(rest).toMatchObject({ grenadeId: g.id, kind: "smoke" });
    expect(smoke.at).toBe(rest.at);
    expect(smoke).toMatchObject({ grenadeId: g.id, radius: SMOKE_RADIUS, duration: SMOKE_DURATION });
    expect(sim.state.smokes).toEqual([expect.objectContaining({ id: smoke.smokeId, radius: SMOKE_RADIUS, duration: SMOKE_DURATION })]);
  });

  test("...or after 1.5 s at most, even still rolling", () => {
    const { log, thrown } = throwAndWatch("smoke", 2);
    const smoke = of(log, "smoke")[0]!;
    expect(of(log, "rest").filter((e) => e.at <= smoke.at)).toHaveLength(0);
    expect(Math.abs((smoke.at - thrown.at) * TICK_DT - 1.5)).toBeLessThanOrEqual(TICK_DT);
  });
});

describe("smoke clouds", () => {
  test("fill 3.5 m, block sight for about 15 s, then end", () => {
    expect(SMOKE_RADIUS).toBe(3.5);
    const sim = yardSim();
    place(sim, "smoke", 12.5, 1.5, { fuse: 0 });
    const early = runTicks(sim, ticks(2.5));
    const id = of(early, "smoke")[0]!.smokeId;
    const sees = () => lineOfSight(sim.map, sim.state.smokes, 5.5, 1.5, 19.5, 1.5);
    expect(sees()).toBe(false);
    runTicks(sim, ticks(11.5));
    expect(sees()).toBe(false);
    const late = runTicks(sim, ticks(SMOKE_DURATION - 14 + 0.1));
    expect(of(late, "smokeEnd")).toEqual([expect.objectContaining({ smokeId: id })]);
    expect(sim.state.smokes).toHaveLength(0);
    expect(sees()).toBe(true);
  });
});

describe("HE damage", () => {
  test("falls off from 95 at the body to nothing at 4.5 m", () => {
    expect(heDamageAt(0)).toBe(95);
    expect(heDamageAt(2.25)).toBe(Math.round(95 / 2));
    expect(heDamageAt(4.5)).toBe(0);
    expect(heDamageAt(6)).toBe(0);
    for (let d = 0.5; d < 4.5; d += 0.5) expect(heDamageAt(d)).toBeLessThan(heDamageAt(d - 0.5));
  });

  test("each body in reach takes the damage for its distance", () => {
    const sim = yardSim();
    const owner = addAt(sim, 3.5, 11.5);
    const at = [
      [20.5, 2.5, 1],
      [19.5, 4.5, 2],
      [16.5, 2.5, 3],
      [19.5, 6.5, 4],
      [19.5, 7.5, 5],
    ] as const;
    const victims = at.map(([x, y]) => addAt(sim, x, y, { team: 1 }));
    place(sim, "he", 19.5, 2.5, { owner });
    const hits = of(runTicks(sim, 8), "hit");
    for (let i = 0; i < 4; i++) {
      const h = hits.find((e) => e.targetId === victims[i]!.id);
      expect(h).toMatchObject({ source: "he", attackerId: owner.id, damage: heDamageAt(at[i]![2] - SOLDIER_RADIUS) });
      expect(h!.distance).toBeCloseTo(at[i]![2], 9);
    }
    expect(hits.find((e) => e.targetId === victims[4]!.id)).toBeUndefined();
  });

  test("walls stop the blast", () => {
    const sim = yardSim();
    const owner = addAt(sim, 3.5, 11.5);
    const behind = addAt(sim, 17.5, 6.5, { team: 1 });
    const open = addAt(sim, 13.5, 6.5, { team: 1 });
    place(sim, "he", 15.5, 6.5, { owner });
    const hits = of(runTicks(sim, 8), "hit");
    expect(hits.map((h) => h.targetId)).toEqual([open.id]);
    expect(behind.hp).toBe(100);
  });

  test("a crate shields a blast on the floor; a grenade on the crate top reaches over it", () => {
    const low = yardSim();
    const owner = addAt(low, 3.5, 11.5);
    const v = addAt(low, 9.3, 4.5, { team: 1 });
    place(low, "he", 5.5, 4.5, { owner });
    runTicks(low, 8);
    expect(v.hp).toBe(100);
    const top = yardSim();
    const owner2 = addAt(top, 3.5, 11.5);
    const v2 = addAt(top, 10.5, 4.5, { team: 1 });
    const crate = top.map.heightAt(7, 4);
    place(top, "he", 7.5, 4.5, { owner: owner2, z: crate });
    runTicks(top, 8);
    expect(v2.hp).toBe(100 - heDamageAt(3 - SOLDIER_RADIUS));
  });

  test("hurts the thrower, spares teammates unless friendly fire is on, and armour takes half", () => {
    for (const ff of [false, true]) {
      const sim = yardSim({ friendlyFire: ff });
      const owner = addAt(sim, 12.5, 2.5);
      const mate = addAt(sim, 12.5, 0.5 + 1.5);
      const enemy = addAt(sim, 14.5, 2.5, { team: 1 });
      enemy.armour = 100;
      mate.y = 1.5;
      place(sim, "he", 13.5, 2.5, { owner });
      const hits = of(runTicks(sim, 8), "hit");
      const self = hits.find((h) => h.targetId === owner.id)!;
      expect(self).toMatchObject({ attackerId: owner.id, source: "he" });
      expect(hits.some((h) => h.targetId === mate.id)).toBe(ff);
      const e = hits.find((h) => h.targetId === enemy.id)!;
      const raw = heDamageAt(1 - SOLDIER_RADIUS);
      expect(e.armourDamage).toBe(Math.floor(raw / 2));
      expect(e.damage).toBe(raw - Math.floor(raw / 2));
    }
  });

  test("an HE kill is the thrower's", () => {
    const sim = yardSim();
    const owner = addAt(sim, 3.5, 11.5);
    const v = addAt(sim, 13.5, 2.5, { team: 1 });
    v.hp = 5;
    place(sim, "he", 12.5, 2.5, { owner });
    const deaths = of(runTicks(sim, 8), "death");
    expect(deaths).toEqual([expect.objectContaining({ victimId: v.id, killerId: owner.id, source: "he" })]);
    expect(owner.kills).toBe(1);
  });

  test("training dummies take blast damage too", () => {
    const sim = rangeSim({ map: DUMMY_RANGE });
    const owner = addAt(sim, 3.5, 2.5);
    const dummy = dummies(sim)[0]!;
    place(sim, "he", dummy.x + 2, dummy.y, { owner });
    const hits = of(runTicks(sim, 8), "hit").filter((h) => h.targetKind === "dummy");
    expect(hits).toEqual([expect.objectContaining({ targetId: dummy.id, damage: heDamageAt(2 - SOLDIER_RADIUS), source: "he" })]);
  });
});

describe("flashbangs", () => {
  test("blind by how directly each soldier faced the flash", () => {
    const sim = yardSim();
    const facing = addAt(sim, 7.5, 2.5, { aim: 0 });
    const away = addAt(sim, 17.5, 2.5, { aim: 0 });
    const side = addAt(sim, 12.5, 7.5, { aim: 0 });
    place(sim, "flash", 12.5, 2.5);
    const aims = new Map([
      [facing.id, cmd({ aimAngle: 0 })],
      [away.id, cmd({ aimAngle: 0 })],
      [side.id, cmd({ aimAngle: 0 })],
    ]);
    const log = runTicks(sim, 8, () => aims);
    expect(of(log, "flash")).toHaveLength(1);
    const amount = (s: Soldier) => of(log, "blind").find((b) => b.soldierId === s.id)?.amount ?? 0;
    expect(amount(facing)).toBeGreaterThan(0.8);
    expect(amount(side)).toBeLessThan(amount(facing));
    expect(amount(side)).toBeGreaterThan(amount(away));
    expect(amount(away)).toBeLessThanOrEqual(0.15);
    expect(of(log, "blind").find((b) => b.soldierId === facing.id)).toMatchObject({ fromX: 12.5, fromY: 2.5 });
    expect(blindness(facing)).toBeCloseTo(amount(facing), 9);
  });

  test("no line of sight, no blindness: walls and smoke", () => {
    const sim = yardSim();
    const walled = addAt(sim, 18.5, 6.5, { aim: Math.PI });
    const smoked = addAt(sim, 20.5, 1.5, { aim: Math.PI });
    sim.state.smokes.push({ id: sim.state.nextId++, x: 17, y: 1.5, age: 5, duration: SMOKE_DURATION, radius: SMOKE_RADIUS, carves: [] });
    place(sim, "flash", 15.5, 6.5);
    place(sim, "flash", 12.5, 1.5);
    const aims = new Map([
      [walled.id, cmd({ aimAngle: Math.PI })],
      [smoked.id, cmd({ aimAngle: Math.PI })],
    ]);
    const log = runTicks(sim, 8, () => aims);
    expect(of(log, "flash")).toHaveLength(2);
    expect(of(log, "blind")).toHaveLength(0);
    expect(blindness(walled) + blindness(smoked)).toBe(0);
  });

  test("the effect fades with distance", () => {
    expect(flashAmount(1, 2)).toBe(1);
    expect(flashAmount(1, 12)).toBeLessThan(flashAmount(1, 6));
    expect(flashAmount(1, FLASH.far)).toBe(0);
    expect(flashAmount(-1, 2)).toBeCloseTo(FLASH.behind, 9);
  });

  test("blindness holds, then fades to nothing", () => {
    const sim = yardSim();
    const s = addAt(sim, 9.5, 2.5, { aim: 0 });
    place(sim, "flash", 12.5, 2.5);
    const aim = () => new Map([[s.id, cmd({ aimAngle: 0 })]]);
    const log = runTicks(sim, 4, aim);
    const amount = of(log, "blind")[0]!.amount;
    const holdFor = amount * STATUSES.get("blinded").hold;
    runTicks(sim, ticks(holdFor) - 8, aim);
    expect(blindness(s)).toBe(amount);
    runTicks(sim, ticks(amount / STATUSES.get("blinded").decay / 2) + 8, aim);
    expect(blindness(s)).toBeGreaterThan(0);
    expect(blindness(s)).toBeLessThan(amount * 0.6);
    runTicks(sim, ticks(amount / STATUSES.get("blinded").decay), aim);
    expect(blindness(s)).toBe(0);
    expect(blindHold(s)).toBe(0);
  });
});

describe("bounce and rest events", () => {
  test("carry the surface they hit; the grenade counts its bounces and says when it rests", () => {
    const sim = yardSim();
    const g = place(sim, "smoke", 3.5, 4.5, { z: 0.5, vx: 9, fuse: 5 });
    const log = runTicks(sim, ticks(4));
    const bounces = of(log, "bounce");
    expect(bounces[0]).toMatchObject({ grenadeId: g.id, kind: "smoke", surface: "wood", nx: -1, ny: 0, nz: 0 });
    expect(bounces.some((b) => b.surface === "sand" && b.nz === 1)).toBe(true);
    expect(bounces.every((b) => b.speed > 0)).toBe(true);
    const rest = of(log, "rest");
    expect(rest).toHaveLength(1);
    expect(rest[0]).toMatchObject({ grenadeId: g.id, z: 0 });
    expect(rest[0]!.x).toBeLessThan(6);
    expect(g.bounces).toBe(bounces.length);
  });
});
