/**
 * The rifles of the Phase 3 arsenal (sim/content/arsenal/rifles.ts): their
 * numbers against CS2's, the time-to-kill tables through the real damage path
 * (by hit zone, with and without kevlar, near and far), the FAMAS's fire
 * selector, the scoped rifles' scope, the recoil patterns (learnable and
 * reproducible), and the bots' hints — bots fight with every one of them.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { AMMO, ITEMS } from "../src/sim/content";
import { AK47, AUG, F2000, FAMAS, GALIL, M4A1S, M4A4, RIFLES, SG553, sway } from "../src/sim/content/arsenal/rifles";
import { applyDamage, falloffDamage } from "../src/sim/damage/damage";
import { held } from "../src/sim/items/inventory";
import { fireOf, startMode } from "../src/sim/items/modes";
import { recoilAt, spreadCone } from "../src/sim/items/spread";
import type { HitscanAction, ItemDef } from "../src/sim/items/types";
import { load } from "../src/sim/items/weight";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks, seconds, tapping } from "./sim-fixtures";
import { ARENA } from "./sim-yards";
import { MAPS } from "../src/maps";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { parseMap } from "../src/sim/map-parser";

const fire = (d: ItemDef): HitscanAction => d.fire as HitscanAction;
/** Aim straight up at the near wall so nobody is ever hit. */
const UP = -Math.PI / 2;
const FIRE = cmd({ buttons: BUTTON.Fire, aimAngle: UP });

/** CS2's numbers for the seven it has (damage, rounds a minute, magazine, reserve, reload s, units a second). */
const CS2: Readonly<Record<string, readonly [number, number, number, number, number, number]>> = {
  galil: [30, 666, 35, 90, 3.0, 215],
  famas: [30, 666, 25, 90, 3.3, 220],
  ak47: [36, 600, 30, 90, 2.45, 215],
  m4a4: [33, 666, 30, 90, 3.1, 225],
  m4a1s: [38, 600, 20, 80, 3.1, 225],
  sg553: [30, 545, 30, 90, 2.8, 210],
  aug: [28, 600, 30, 90, 3.8, 220],
};

describe("the rifles' numbers", () => {
  test("eight primaries, in the roadmap's order, rifles, dropped and picked up like any gun", () => {
    expect(RIFLES.map((d) => d.name)).toEqual(["Galil AR", "FAMAS", "AK-47", "M4A4", "M4A1-S", "SG 553", "AUG", "FN F2000"]);
    for (const d of RIFLES) {
      expect(ITEMS.get(d.id)).toBe(d);
      expect({ id: d.id, category: d.category, rifle: d.tags.includes("rifle"), droppable: d.droppable, aim: d.aim, stack: d.stack }).toEqual({
        id: d.id,
        category: "primary",
        rifle: true,
        droppable: true,
        aim: "chest",
        stack: 1,
      });
    }
  });

  test("CS2's damage, fire rate, magazine, reserve and reload; run speed from CS2's units (250 → 5 m/s, 225 → 4.7)", () => {
    for (const d of RIFLES.filter((r) => CS2[r.id])) {
      const [damage, rpm, mag, reserve, reload, units] = CS2[d.id]!;
      const f = fire(d);
      expect({ id: d.id, damage: f.damage, rpm: f.trigger.rpm, mag: d.ammo!.magazine, reserve: d.ammo!.reserve, reload: d.ammo!.reload }).toEqual({
        id: d.id,
        damage,
        rpm,
        mag,
        reserve,
        reload: { kind: "mag", time: reload },
      });
      expect(d.runSpeed).toBeCloseTo(5 - 0.012 * (250 - units), 2);
    }
    // The Carbine is CS2's M4A4 at this game's scale: the same run speed, the falloff the mapping is built on.
    expect(M4A4.runSpeed).toBe(ITEMS.get("carbine").runSpeed);
    expect(fire(M4A4).falloff).toBe(fire(ITEMS.get("carbine")).falloff);
  });

  test("the calibre sets the penetration: the AK's 7.62 × 39 mm beats more armour than the 5.56s", () => {
    expect(AK47.ammo!.types).toEqual(["762x39"]);
    for (const d of RIFLES.filter((r) => r !== AK47)) expect({ id: d.id, round: d.ammo!.types[0] }).toEqual({ id: d.id, round: "556" });
    expect(AMMO.get("762x39").penetration).toBeGreaterThan(AMMO.get("556").penetration);
  });

  test("a soldier's kit with any rifle stays under the 8 kg allowance: weight changes no speed", () => {
    for (const d of RIFLES) {
      const sim = rangeSim();
      const s = addAt(sim, 5.5, 4.5, { primary: d.id });
      expect({ id: d.id, load: load(s) }).toEqual({ id: d.id, load: 1 });
      expect(d.weight).toBeGreaterThanOrEqual(3);
      expect(d.weight).toBeLessThanOrEqual(4.5);
    }
  });

  test("CS2's order: the M4s the most precise, the AK hardest to spray, the scoped rifles near perfect scoped, the FAMAS falling off fastest", () => {
    const base = (d: ItemDef) => fire(d).spread.base;
    expect(Math.min(...RIFLES.map(base))).toBe(base(M4A1S));
    expect(base(M4A4)).toBeLessThan(base(AK47));
    expect(base(AK47)).toBeLessThan(base(GALIL));
    const peak = (d: ItemDef) => Math.max(...fire(d).recoil.map(Math.abs));
    expect(Math.max(...RIFLES.map(peak))).toBe(peak(AK47));
    expect(peak(M4A1S)).toBeLessThan(peak(M4A4));
    for (const d of [SG553, AUG]) {
      expect(d.alt).toEqual({ kind: "zoom", levels: 1 });
      expect(fire(d).spread.scoped!).toBeLessThan(fire(d).spread.base / 4);
    }
    expect(Math.min(...RIFLES.map((d) => fire(d).falloff))).toBe(fire(FAMAS).falloff);
    expect(Math.max(...RIFLES.map((d) => fire(d).falloff))).toBe(fire(M4A1S).falloff);
    // Every shot of a burst flies: they reach past the play zoom.
    for (const d of RIFLES) expect(fire(d).range).toBeGreaterThanOrEqual(50);
  });

  test("each recoil pattern is a learnable sway: the first round true, a magazine long, smooth, bounded (the AK's sweep the steepest)", () => {
    for (const d of RIFLES) {
      const actions = [fire(d), ...(d.modes ?? []).map((m) => m.fire).filter((f) => f?.recoil)] as Pick<HitscanAction, "recoil">[];
      for (const a of actions) {
        const r = a.recoil;
        expect({ id: d.id, first: r[0] }).toEqual({ id: d.id, first: 0 });
        for (const v of r) expect(Math.abs(v)).toBeLessThanOrEqual(0.075);
        for (let i = 1; i < r.length; i++) expect(Math.abs(r[i]! - r[i - 1]!)).toBeLessThanOrEqual(d === AK47 ? 0.026 : 0.016);
      }
      // The whole magazine is patterned (a spray never loops its tail).
      expect({ id: d.id, pattern: fire(d).recoil.length }).toEqual({ id: d.id, pattern: d.ammo!.magazine });
    }
    // The sway passes through its keys.
    const s = sway(8, [
      [0, 0],
      [4, 0.04],
      [7, -0.01],
    ]);
    expect([s[0], s[4], s[7]]).toEqual([0, 0.04, -0.01]);
  });
});

// ------------------------------------------------------------------ TTK

/** Where a round passes a body's centre (a share of its radius) for each hit zone. */
const ZONE = { centre: 0.1, body: 0.5, graze: 0.9 } as const;
type Zone = keyof typeof ZONE;

/** Rounds of `d` to kill a fresh soldier (hp 100, `armour`) at `distance` m, every one through `zone`: the game's own damage path. */
function hitsToKill(d: ItemDef, zone: Zone, armour: number, distance = 0): number {
  const sim = rangeSim({ rules: { armour: armour > 0 } });
  const s = addAt(sim, 5.5, 4.5);
  s.hp = 100;
  s.armour = armour;
  const f = fire(d);
  let n = 0;
  while (s.alive && n < 40) {
    n++;
    applyDamage(sim, s.id, {
      attackerId: -1,
      source: d.id,
      damage: falloffDamage(f, distance),
      angle: 0,
      x: s.x,
      y: s.y,
      z: 1.2,
      type: f.damageType,
      penetration: AMMO.get(d.ammo!.types[0]!).penetration,
      byId: -1,
      fromAbove: false,
      offset: ZONE[zone],
      distance,
      // As the hitscan hands it on (sim/items/hitscan.ts): the share of the round through kevlar.
      ...(f.armourPierce !== undefined ? { armourPierce: f.armourPierce } : {}),
    });
  }
  return n;
}

/** Seconds from the first round to the one that kills, held on target. */
const ttk = (d: ItemDef, hits: number): number => ((hits - 1) * 60) / fire(d).trigger.rpm;

describe("time to kill", () => {
  test("unarmoured, point blank, by hit zone: CS2's chest shots (the AK and the M4A1-S three, the rest four)", () => {
    const table = Object.fromEntries(RIFLES.map((d) => [d.id, (["centre", "body", "graze"] as const).map((z) => hitsToKill(d, z, 0))]));
    expect(table).toEqual({
      galil: [3, 4, 5],
      famas: [3, 4, 5],
      ak47: [3, 3, 4],
      m4a4: [3, 4, 4],
      m4a1s: [3, 3, 4],
      sg553: [3, 4, 5],
      aug: [3, 4, 5],
      f2000: [3, 4, 5],
    });
  });

  test("against 100 kevlar (armourPierce: CS2's armour penetration): CS2's armoured chest shots, the AK's centre hits still three", () => {
    const table = Object.fromEntries(RIFLES.map((d) => [d.id, (["centre", "body", "graze"] as const).map((z) => hitsToKill(d, z, 100))]));
    expect(table).toEqual({
      galil: [4, 5, 6],
      famas: [4, 5, 6],
      ak47: [3, 4, 5],
      m4a4: [4, 5, 6],
      m4a1s: [3, 4, 5],
      sg553: [3, 4, 5],
      aug: [4, 4, 6],
      f2000: [4, 5, 6],
    });
    // CS2's: the AK, the M4A1-S, the SG 553 and the AUG four chest rounds through a vest; the M4A4, Galil and FAMAS five.
    const pierce = Object.fromEntries(RIFLES.map((d) => [d.id, fire(d).armourPierce]));
    expect(pierce).toEqual({ galil: 0.775, famas: 0.7, ak47: 0.775, m4a4: 0.7, m4a1s: 0.7, sg553: 1, aug: 0.9, f2000: 0.75 });
  });

  test("the times: the AK and the M4A1-S kill in 0.2 s held on the body, the fast F2000 in 0.24 s, the slow SG 553 last", () => {
    const body = Object.fromEntries(RIFLES.map((d) => [d.id, Math.round(ttk(d, hitsToKill(d, "body", 0)) * 1000)]));
    expect(body).toEqual({ galil: 270, famas: 270, ak47: 200, m4a4: 270, m4a1s: 200, sg553: 330, aug: 300, f2000: 240 });
  });

  test("with range: the AK keeps its three-round kill to 26 m, the M4A1-S all the way, the FAMAS falls to five by 40 m", () => {
    expect([10, 20, 26, 27].map((m) => hitsToKill(AK47, "body", 0, m))).toEqual([3, 3, 3, 4]);
    expect([20, 40, 60].map((m) => hitsToKill(M4A1S, "body", 0, m))).toEqual([3, 3, 3]);
    expect([20, 30, 40].map((m) => hitsToKill(FAMAS, "body", 0, m))).toEqual([4, 4, 5]);
    expect([20, 40, 60].map((m) => hitsToKill(M4A4, "body", 0, m))).toEqual([4, 4, 4]);
    expect([40, 60].map((m) => hitsToKill(SG553, "body", 0, m))).toEqual([4, 4]);
  });
});

// ----------------------------------------------------------- mechanics

function shooter(id: string, rules = {}): { sim: Sim; s: Soldier } {
  const sim = rangeSim({ rules });
  const s = addAt(sim, 5.5, 4.5, { aim: UP });
  arm(sim, s, id);
  return { sim, s };
}

const gaps = (ticks: number[]): number[] => ticks.slice(1).map((t, i) => seconds(t - ticks[i]!));

describe("fire rates and the FAMAS's fire selector", () => {
  test("held, each fires at its own rate until the magazine runs dry", () => {
    for (const d of RIFLES) {
      const { sim, s } = shooter(d.id);
      const shots = of(hold(sim, s.id, FIRE, d.ammo!.magazine * (60 / fire(d).trigger.rpm) + 0.5), "shot");
      expect({ id: d.id, shots: shots.length }).toEqual({ id: d.id, shots: d.ammo!.magazine });
      const span = seconds(shots.at(-1)!.at - shots[0]!.at);
      expect({ id: d.id, rate: Math.round(((shots.length - 1) / span) * 60) }).toEqual({ id: d.id, rate: expect.closeTo(fire(d).trigger.rpm, -1) });
    }
  });

  test("Alt switches the FAMAS to three-round bursts at once, and back", () => {
    const { sim, s } = shooter("famas");
    const toggles: number[] = [];
    sim.events.on("toggle", (e) => toggles.push(e.mode));
    runTicks(sim, 4, (i) => new Map([[s.id, cmd({ aimAngle: UP, buttons: i === 0 ? BUTTON.Alt : 0 })]]));
    expect(toggles).toEqual([1]);
    expect(held(s)!.mode).toBe(1);
    expect(fireOf(FAMAS, held(s))).toMatchObject({ trigger: { press: "burst", burst: { count: 3 } } });
    runTicks(sim, 4, (i) => new Map([[s.id, cmd({ aimAngle: UP, buttons: i === 0 ? BUTTON.Alt : 0 })]]));
    expect(toggles).toEqual([1, 0]);
    expect(fireOf(FAMAS, held(s))).toBe(FAMAS.fire);
  });

  test("in bursts: a press fires three rounds 60 ms apart, held or not; the next burst waits for a new press", () => {
    const { sim, s } = shooter("famas");
    held(s)!.mode = 1;
    // One press held for a second: one burst of three, 0.06 s apart (to the tick).
    const one = of(hold(sim, s.id, FIRE, 1), "shot");
    expect(one).toHaveLength(3);
    for (const g of gaps(one.map((e) => e.at))) expect(g).toBeCloseTo(0.06, 1);
    // A tap (one tick) fires the whole burst too.
    runTicks(sim, 40, () => new Map([[s.id, cmd({ aimAngle: UP })]]));
    const tap = of(runTicks(sim, 30, (i) => new Map([[s.id, cmd({ aimAngle: UP, buttons: i === 0 ? BUTTON.Fire : 0 })]])), "shot");
    expect(tap).toHaveLength(3);
    // Tapping as fast as it will for 2 s: a burst every 0.45 s (its three rounds, then a third of a second), no faster.
    const { sim: sim2, s: s2 } = shooter("famas");
    held(s2)!.mode = 1;
    const spam = of(runTicks(sim2, 128, tapping(s2.id, BUTTON.Fire, { aimAngle: UP })), "shot");
    expect(spam.length).toBeGreaterThanOrEqual(12);
    expect(spam.length).toBeLessThanOrEqual(15);
    const starts = spam.filter((_, i) => i % 3 === 0).map((e) => e.at);
    for (const g of gaps(starts)) expect(g).toBeGreaterThanOrEqual(0.12 + 60 / 180 - TICK_DT - 1e-9);
  });

  test("its bursts stay tighter than its automatic fire: less bloom, a smaller kick", () => {
    const auto = fire(FAMAS);
    const burst = fireOf(FAMAS, { mode: 1 }) as HitscanAction;
    expect(burst.spread.perShot).toBeLessThan(auto.spread.perShot / 2);
    expect(Math.max(...burst.recoil.slice(0, 3).map(Math.abs))).toBeLessThan(Math.max(...auto.recoil.slice(0, 3).map(Math.abs)));
    expect(burst.damage).toBe(auto.damage);
  });
});

describe("the M4A1-S's suppressor", () => {
  test("off as it comes; screwed on, Alt screws it off over 1.5 s with the hands busy, and on again; each shot says its mode", () => {
    const { sim, s } = shooter("m4a1s");
    expect(held(s)!.mode).toBe(1);
    held(s)!.mode = 0;
    expect(M4A1S.modes!.map((m) => [m.id, m.tags])).toEqual([
      ["suppressed", ["silenced"]],
      ["bare", []],
    ]);
    const log = runTicks(sim, Math.round(1.7 / TICK_DT), (i) => new Map([[s.id, cmd({ aimAngle: UP, buttons: i === 0 ? BUTTON.Alt : BUTTON.Fire })]]));
    const busy = of(log, "busy").map((e) => [e.state, e.what, e.item]);
    expect(busy).toEqual([
      ["start", "toggle", "m4a1s"],
      ["done", "toggle", "m4a1s"],
    ]);
    expect(held(s)!.mode).toBe(1);
    // No round while the hands turn the can; then Fire, held, fires bare.
    const shots = of(log, "shot");
    const done = of(log, "busy").find((e) => e.state === "done")!.at;
    expect(shots.every((e) => e.at > done)).toBe(true);
    const bare = of(runTicks(sim, 20, () => new Map([[s.id, cmd({ aimAngle: UP, buttons: BUTTON.Fire })]])), "shot");
    expect(bare.length).toBeGreaterThan(0);
    expect(bare.every((e) => e.mode === 1)).toBe(true);
    runTicks(sim, 30, () => new Map([[s.id, cmd({ aimAngle: UP })]]));
    runTicks(sim, Math.round(1.7 / TICK_DT), (i) => new Map([[s.id, cmd({ aimAngle: UP, buttons: i === 0 ? BUTTON.Alt : 0 })]]));
    expect(held(s)!.mode).toBe(0);
  });

  test("bare it loses reach, opens wider and kicks harder; its damage and rate stay", () => {
    const on = fire(M4A1S);
    const off = fireOf(M4A1S, { mode: 1 }) as HitscanAction;
    expect(off.falloff).toBeLessThan(on.falloff);
    expect(off.spread.base).toBeGreaterThan(on.spread.base);
    expect(Math.max(...off.recoil.map(Math.abs))).toBeGreaterThan(Math.max(...on.recoil.map(Math.abs)));
    expect([off.damage, off.trigger.rpm, off.armourPierce]).toEqual([on.damage, on.trigger.rpm, on.armourPierce]);
  });

  test("bots hear it through its can only close by (10 m), bare as any gun (30 m)", () => {
    for (const [mode, heard] of [
      [0, false],
      [1, true],
    ] as const) {
      const sim = arena();
      const bot = addAt(sim, 3.5, 2.5, { team: 1, isBot: true, name: "bot", aim: Math.PI });
      const s = addAt(sim, 20.5, 8.5, { team: 0, aim: UP });
      arm(sim, s, "m4a1s");
      held(s)!.mode = mode;
      runTicks(sim, 30, () => new Map([[s.id, cmd({ aimAngle: UP, buttons: BUTTON.Fire })], [bot.id, cmd({ aimAngle: Math.PI })]]));
      expect({ mode, searching: bot.bot!.mode === "search" }).toEqual({ mode, searching: heard });
    }
  });
});

describe("the scoped rifles", () => {
  test("Alt scopes the SG 553 and the AUG in and out; scoped, a still first round is near perfect", () => {
    for (const d of [SG553, AUG]) {
      const { sim, s } = shooter(d.id);
      runTicks(sim, 2, () => new Map([[s.id, cmd({ aimAngle: UP })]]));
      const open = spreadCone(s);
      const scopes = of(runTicks(sim, 4, (i) => new Map([[s.id, cmd({ aimAngle: UP, buttons: i === 0 ? BUTTON.Alt : 0 })]])), "scope");
      expect(scopes.map((e) => e.level)).toEqual([1]);
      expect(s.scope).toBe(1);
      expect(spreadCone(s)).toBeCloseTo(fire(d).spread.scoped!, 6);
      expect(open).toBeCloseTo(fire(d).spread.base, 6);
      runTicks(sim, 4, (i) => new Map([[s.id, cmd({ aimAngle: UP, buttons: i === 0 ? BUTTON.Alt : 0 })]]));
      expect(s.scope).toBe(0);
    }
  });

  test("a reload takes the scope down", () => {
    const { sim, s } = shooter("sg553");
    held(s)!.mag = 10;
    runTicks(sim, 3, (i) => new Map([[s.id, cmd({ aimAngle: UP, buttons: i === 0 ? BUTTON.Alt : 0 })]]));
    expect(s.scope).toBe(1);
    runTicks(sim, 3, (i) => new Map([[s.id, cmd({ aimAngle: UP, buttons: i === 0 ? BUTTON.Reload : 0 })]]));
    expect(s.scope).toBe(0);
  });
});

describe("recoil", () => {
  /** Hold Fire standing still for a magazine; each shot's centre off the aim. */
  function spray(id: string, seed = 7): number[] {
    const sim = rangeSim({ seed });
    const s = addAt(sim, 5.5, 4.5, { aim: UP });
    arm(sim, s, id);
    const d = ITEMS.get(id);
    return of(hold(sim, s.id, FIRE, d.ammo!.magazine * (60 / fire(d).trigger.rpm) + 0.3), "shot").map((e) => e.angle - UP);
  }

  test("a spray follows the gun's pattern, each round within its seeded jitter", () => {
    for (const d of RIFLES) {
      const offsets = spray(d.id);
      // As it comes (an M4A1-S bare: sim/items/modes.ts startMode).
      const f = fireOf(d, { mode: startMode(d) }) as HitscanAction;
      offsets.forEach((o, i) => expect({ id: d.id, i, off: Math.abs(o - recoilAt(f, i)) <= f.recoilJitter + 1e-9 }).toEqual({ id: d.id, i, off: true }));
    }
  });

  test("it is reproducible: the same commands, the same rounds — shot by shot", () => {
    for (const d of RIFLES) expect({ id: d.id, same: spray(d.id) }).toEqual({ id: d.id, same: spray(d.id) });
  });

  test("the jitter is seeded by the shooter (another soldier's spray differs), the pattern is the gun's", () => {
    const sim = rangeSim();
    addAt(sim, 3.5, 2.5);
    const s = addAt(sim, 5.5, 4.5, { aim: UP });
    arm(sim, s, "ak47");
    const other = of(hold(sim, s.id, FIRE, 1.5), "shot").map((e) => e.angle - UP);
    const first = spray("ak47");
    expect(other.slice(0, 10)).not.toEqual(first.slice(0, 10));
    other.slice(0, 10).forEach((o, i) => expect(Math.abs(o - recoilAt(fire(AK47), i))).toBeLessThanOrEqual(fire(AK47).recoilJitter + 1e-9));
  });
});

// ----------------------------------------------------------------- bots

/** The arena with a bot's screen wide enough to see across it; humans spared. */
const arena = (): Sim => new Sim(ARENA, { seed: 5, rules: { godMode: true, botViewHalfWidth: 30, botViewHalfHeight: 12, botsCrouch: false } });

describe("bots", () => {
  test("every rifle has fighting hints: a range it likes inside the range it opens fire from, inside its reach", () => {
    for (const d of RIFLES) {
      const b = d.bot!;
      expect({ id: d.id, role: b.role, ordered: b.range < b.fireRange && b.fireRange <= fire(d).range + 1e-9, burst: b.burst[0] >= 1 && b.burst[0] <= b.burst[1] }).toEqual({
        id: d.id,
        role: "fight",
        ordered: true,
        burst: true,
      });
    }
    // The AK's spray runs off: shorter bursts than the M4s'; the scoped rifles open fire from farthest.
    expect(AK47.bot!.burst[1]).toBeLessThan(M4A4.bot!.burst[1]);
    expect(Math.max(...RIFLES.map((d) => d.bot!.fireRange))).toBe(SG553.bot!.fireRange);
    expect(F2000.bot!.burst[1]).toBeGreaterThanOrEqual(M4A4.bot!.burst[1]);
  });

  test("a bot fights with each: it keeps the rifle in hand, fires at a foe 12 m off and hits (scoping the scoped ones)", () => {
    for (const d of RIFLES) {
      const sim = arena();
      const bot = addAt(sim, 3.5, 2.5, { team: 1, isBot: true, name: "bot", primary: d.id, aim: 0 });
      const foe = addAt(sim, 15.5, 2.5, { team: 0, name: "target", aim: Math.PI });
      const log = runTicks(sim, Math.round(4 / TICK_DT), () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]));
      const shots = of(log, "shot").filter((e) => e.soldierId === bot.id);
      const hits = of(log, "hit").filter((e) => e.attackerId === bot.id);
      expect({ id: d.id, inHand: held(bot)?.def, fired: shots.length > 0, weapon: shots[0]?.weapon, hit: hits.length > 0 }).toEqual({
        id: d.id,
        inHand: d.id,
        fired: true,
        weapon: d.id,
        hit: true,
      });
      if (d.alt?.kind === "zoom") expect({ id: d.id, scoped: of(log, "scope").some((e) => e.soldierId === bot.id && e.level > 0) }).toEqual({ id: d.id, scoped: true });
    }
  });
});

describe("on the maps", () => {
  test("every rack and item spawn of every map holds a droppable item there is", () => {
    for (const def of MAPS) {
      const data = parseMap(def);
      const held = [...data.props.filter((p) => p.kind === "rack").map((p) => p.weapon), ...data.entities.filter((e) => e.kind === "item").map((e) => e.params?.item)];
      for (const id of held.filter((w) => w !== undefined)) expect({ map: def.id, id, ok: typeof id === "string" && ITEMS.find(id)?.droppable === true }).toEqual({ map: def.id, id, ok: true });
    }
  });

  test("Dust Valley: the M4A4 on the task force's rack, the AK-47 on the raiders', five more lying about", () => {
    const data = parseMap(DUST_VALLEY);
    const racks = data.props.filter((p) => p.kind === "rack");
    expect(racks.find((r) => r.weapon === "m4a4")!.x).toBeLessThan(96);
    expect(racks.find((r) => r.weapon === "ak47")!.x).toBeGreaterThan(96);
    const spawns = data.entities.filter((e) => e.kind === "item").map((e) => e.params?.item);
    for (const id of ["galil", "famas", "sg553", "aug", "f2000"]) expect({ id, placed: spawns.includes(id) }).toEqual({ id, placed: true });
  });

  test("a soldier takes the AK-47 off the raiders' rack with E, and it refills", () => {
    const sim = new Sim(parseMap(DUST_VALLEY), { seed: 3 });
    const rack = sim.map.data.props.find((p) => p.kind === "rack" && p.weapon === "ak47")!;
    const s = addAt(sim, rack.x - 0.8, rack.y, { aim: 0 });
    const log = runTicks(sim, 3, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(of(log, "pickup")).toEqual([expect.objectContaining({ soldierId: s.id, weapon: "ak47", fromRack: true })]);
    expect(held(s)?.def).toBe("ak47");
  });
});
