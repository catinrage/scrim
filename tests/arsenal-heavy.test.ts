/**
 * The heavy guns of the Phase 3 arsenal (sim/content/arsenal/heavy.ts): the
 * M249's and the Negev's numbers against CS2's, their weight and speed, the
 * M134's spin-up (it fires only at full spin; Alt spins it without firing),
 * its one round a tick, its heat (it overheats after about seven seconds of
 * continuous fire and cools locked), the Negev's spray tightening into a
 * laser, the time-to-kill tables through the real damage path, the recoil
 * (learnable and reproducible), and the bots' hints — bots fight with each,
 * the minigun's pre-spin, the machine guns' suppressive fire.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { AMMO, CATEGORIES, ITEMS } from "../src/sim/content";
import { HEAVY, M134, M249, NEGEV } from "../src/sim/content/arsenal/heavy";
import { applyDamage, falloffDamage } from "../src/sim/damage/damage";
import { held } from "../src/sim/items/inventory";
import { recoilAt, tightness } from "../src/sim/items/spread";
import type { HitscanAction, ItemDef } from "../src/sim/items/types";
import { load } from "../src/sim/items/weight";
import { Sim } from "../src/sim/sim";
import { maxSpeed } from "../src/sim/soldiers";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks, seconds } from "./sim-fixtures";
import { ARENA } from "./sim-yards";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { parseMap } from "../src/sim/map-parser";

const fire = (d: ItemDef): HitscanAction => d.fire as HitscanAction;
/** Aim straight up at the near wall so nobody is ever hit. */
const UP = -Math.PI / 2;
const FIRE = cmd({ buttons: BUTTON.Fire, aimAngle: UP });
const ALT = cmd({ buttons: BUTTON.Alt, aimAngle: UP });
const IDLE = cmd({ aimAngle: UP });
const ticks = (s: number): number => Math.round(s / TICK_DT);

/** CS2's numbers (damage, rounds a minute, belt, reserve, reload s, units a second, range modifier, armour penetration). */
const CS2: Readonly<Record<string, readonly [number, number, number, number, number, number, number, number]>> = {
  m249: [32, 750, 100, 200, 5.7, 195, 0.97, 0.8],
  negev: [35, 800, 150, 300, 5.7, 150, 0.97, 0.71],
};

function shooter(id: string, rules = {}): { sim: Sim; s: Soldier } {
  const sim = rangeSim({ rules });
  const s = addAt(sim, 5.5, 4.5, { aim: UP });
  arm(sim, s, id);
  return { sim, s };
}

describe("the heavy guns' numbers", () => {
  test("the M249 and the Negev are primaries (as in CS), the M134 the heavy category's; dropped and picked up like any gun", () => {
    expect(HEAVY.map((d) => d.name)).toEqual(["M249", "Negev", "M134 Minigun"]);
    for (const d of HEAVY) {
      expect(ITEMS.get(d.id)).toBe(d);
      expect({ id: d.id, droppable: d.droppable, aim: d.aim, stack: d.stack, auto: d.tags.includes("automatic") }).toEqual({ id: d.id, droppable: true, aim: "chest", stack: 1, auto: true });
    }
    expect([M249.category, NEGEV.category, M134.category]).toEqual(["primary", "primary", "heavy"]);
    expect([M249.tags.includes("lmg"), NEGEV.tags.includes("lmg"), M134.tags.includes("minigun")]).toEqual([true, true, true]);
    expect(CATEGORIES.get(M134.category).key).toBe("5");
  });

  test("CS2's damage, rate, belt, reserve, reload, speed (5 − 0.012 × (250 − units)), falloff (r^1.34) and armour penetration", () => {
    for (const d of [M249, NEGEV]) {
      const [damage, rpm, belt, reserve, reload, units, range, pierce] = CS2[d.id]!;
      const f = fire(d);
      expect({ id: d.id, damage: f.damage, rpm: f.trigger.rpm, belt: d.ammo!.magazine, reserve: d.ammo!.reserve, reload: d.ammo!.reload.kind === "mag" && d.ammo!.reload.time, pierce: f.armourPierce }).toEqual({
        id: d.id,
        damage,
        rpm,
        belt,
        reserve,
        reload,
        pierce,
      });
      expect(d.runSpeed).toBeCloseTo(5 - 0.012 * (250 - units), 2);
      expect(f.falloff).toBeCloseTo(Math.pow(range, 1.34), 3);
    }
    // Calibres: the M249's 5.56, the Negev's and the minigun's 7.62 NATO (which beats more armour).
    expect([M249, NEGEV, M134].map((d) => d.ammo!.types[0])).toEqual(["556", "762x51", "762x51"]);
    expect(AMMO.get("762x51").penetration).toBeGreaterThan(AMMO.get("556").penetration);
  });

  test("heavy and slow: with the kit an M249 runs at 4.0 m/s, a Negev at 3.3, the minigun at 2.7 — a rifle at 4.7", () => {
    const top = (id: string | null): { load: number; speed: number } => {
      const sim = rangeSim();
      const s = addAt(sim, 5.5, 4.5, { primary: id });
      return { load: Math.round(load(s) * 100) / 100, speed: Math.round(maxSpeed(s, false) * 100) / 100 };
    };
    expect(top("m249")).toEqual({ load: 0.93, speed: 4.03 });
    expect(top("negev")).toEqual({ load: 0.88, speed: 3.33 });
    expect(top("m134")).toEqual({ load: 0.69, speed: 2.7 });
    expect(top("carbine").speed).toBe(4.7);
    // The minigun carried beside a primary weighs as much again: whatever is in hand, the soldier is slow.
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    arm(sim, s, "m134");
    expect(load(s)).toBeLessThan(0.62);
  });
});

// ------------------------------------------------------------ the minigun

describe("the M134: spin up, one round a tick", () => {
  test("held Fire spins it up for 0.7 s and fires as it gets there — never before", () => {
    const { sim, s } = shooter("m134");
    const t0 = sim.state.tick;
    const shots = of(hold(sim, s.id, FIRE, 1.2), "shot");
    const first = seconds(shots[0]!.at - t0);
    expect(first).toBeGreaterThanOrEqual(0.7);
    expect(first).toBeLessThan(0.72);
    expect(M134.spin).toEqual({ up: 0.7, down: 1.5, by: "either" });
  });

  test("Alt spins it without firing; spun, Fire fires on the very first tick", () => {
    const { sim, s } = shooter("m134");
    const spun = hold(sim, s.id, ALT, 0.8);
    expect(of(spun, "shot")).toEqual([]);
    expect(held(s)!.spin).toBe(1);
    const t0 = sim.state.tick;
    const log = runTicks(sim, 3, () => new Map([[s.id, cmd({ aimAngle: UP, buttons: BUTTON.Fire | BUTTON.Alt })]]));
    expect(of(log, "shot").map((e) => e.at - t0)).toEqual([1, 2, 3]);
  });

  test("once spun it fires one round every tick at 64 Hz: 3,840 a minute", () => {
    const { sim, s } = shooter("m134");
    hold(sim, s.id, ALT, 0.8);
    const t0 = sim.state.tick;
    const shots = of(hold(sim, s.id, cmd({ aimAngle: UP, buttons: BUTTON.Fire | BUTTON.Alt }), 1), "shot");
    expect(shots.length).toBe(64);
    expect(shots.every((e, i) => e.at - t0 === i + 1)).toBe(true);
    expect(fire(M134).trigger).toEqual({ press: "hold", rpm: 3840, needsSpin: true });
    // Every second a tracer.
    expect(shots.filter((e) => e.tracer).length).toBe(32);
  });

  test("let go, it runs down over 1.5 s: fired again at once it waits for the spin to come back, and not from rest", () => {
    const { sim, s } = shooter("m134");
    hold(sim, s.id, ALT, 0.8);
    hold(sim, s.id, IDLE, 0.3);
    expect(held(s)!.spin).toBeCloseTo(0.8, 1);
    const t0 = sim.state.tick;
    const shots = of(hold(sim, s.id, FIRE, 0.5), "shot");
    const wait = seconds(shots[0]!.at - t0);
    // 0.2 of its spin back at 0.7 s a spin: 0.14 s, where from rest it takes 0.7.
    expect(wait).toBeGreaterThan(0.12);
    expect(wait).toBeLessThan(0.18);
    hold(sim, s.id, IDLE, 1.6);
    expect(held(s)!.spin).toBe(0);
  });
});

describe("the M134's heat", () => {
  test("continuous fire overheats it after about 7 s (440 rounds): it locks, and fires nothing while it cools, held or not", () => {
    const { sim, s } = shooter("m134");
    const log = hold(sim, s.id, FIRE, 9);
    const shots = of(log, "shot");
    const locks = of(log, "overheat");
    expect(locks.map((e) => e.locked)).toEqual([true]);
    const firstShot = shots[0]!.at;
    const lockedAt = locks[0]!.at;
    const firing = seconds(lockedAt - firstShot + 1);
    expect(firing).toBeGreaterThan(6.5);
    expect(firing).toBeLessThan(7.5);
    expect(shots.filter((e) => e.at <= lockedAt).length).toBeGreaterThanOrEqual(440);
    expect(shots.filter((e) => e.at <= lockedAt).length).toBeLessThanOrEqual(441);
    // Locked: not one round more, the trigger held all along.
    expect(shots.filter((e) => e.at > lockedAt)).toEqual([]);
    expect(held(s)!.locked).toBe(true);
  });

  test("it cools locked for about 3 s, frees at 0.3 of its heat, and fires again", () => {
    const { sim, s } = shooter("m134");
    const lock = of(hold(sim, s.id, FIRE, 7.8), "overheat");
    expect(held(s)!.locked).toBe(true);
    const log = hold(sim, s.id, IDLE, 3.5);
    const free = of(log, "overheat");
    expect(free.map((e) => e.locked)).toEqual([false]);
    const cooled = seconds(free[0]!.at - lock[0]!.at);
    expect(cooled).toBeGreaterThan(2.6);
    expect(cooled).toBeLessThan(3.1);
    expect(held(s)!.heat).toBeLessThan(0.3);
    hold(sim, s.id, ALT, 0.8);
    expect(of(hold(sim, s.id, cmd({ aimAngle: UP, buttons: BUTTON.Fire | BUTTON.Alt }), 0.2), "shot").length).toBeGreaterThan(10);
  });

  test("bursts with rests as long as themselves never overheat it", () => {
    const { sim, s } = shooter("m134", { infiniteAmmo: true });
    let locked = 0;
    sim.events.on("overheat", (e) => (locked += e.locked ? 1 : 0));
    for (let i = 0; i < 12; i++) {
      hold(sim, s.id, cmd({ aimAngle: UP, buttons: BUTTON.Fire | BUTTON.Alt }), 1.5);
      hold(sim, s.id, ALT, 1.5);
    }
    expect(locked).toBe(0);
    expect(held(s)!.heat).toBeLessThan(0.9);
  });

  test("hip only: no Alt of its own, a wide cone that narrows to 70 % over its first second held", () => {
    expect(M134.alt).toBeUndefined();
    const f = fire(M134);
    const cone = (burst: number) => (f.spread.base + 0) * tightness(f.spread, burst);
    expect(cone(0)).toBeCloseTo(0.06, 6);
    expect(cone(64)).toBeCloseTo(0.042, 6);
    const { sim, s } = shooter("m134");
    hold(sim, s.id, ALT, 0.8);
    const shots = of(hold(sim, s.id, cmd({ aimAngle: UP, buttons: BUTTON.Fire | BUTTON.Alt }), 1.5), "shot");
    expect(shots[0]!.spread!).toBeCloseTo(0.06, 4);
    expect(shots[80]!.spread!).toBeCloseTo(0.042, 4);
    // The widest of the family, still: a rifle's first round is ten times tighter.
    expect(f.spread.base).toBeGreaterThan(fire(NEGEV).spread.base * 4);
  });
});

// ----------------------------------------------------------- the Negev

describe("the Negev's spray tightens into a laser", () => {
  /** Hold Fire standing still; each shot's cone and its centre off the aim. */
  function spray(id: string, secs: number, seed = 7): { spread: number; off: number }[] {
    const sim = rangeSim({ seed });
    const s = addAt(sim, 5.5, 4.5, { aim: UP });
    arm(sim, s, id);
    return of(hold(sim, s.id, FIRE, secs), "shot").map((e) => ({ spread: e.spread!, off: e.angle - UP }));
  }

  test("wild for ten rounds — the cone blooms to seven times its first — then a tenth of it by the eighteenth, and it stays", () => {
    const shots = spray("negev", 5);
    expect(shots[0]!.spread).toBeCloseTo(fire(NEGEV).spread.base, 6);
    const wild = Math.max(...shots.slice(0, 11).map((e) => e.spread));
    expect(wild).toBeGreaterThan(fire(NEGEV).spread.base * 6);
    for (const e of shots.slice(18, 60)) expect(e.spread).toBeLessThan(0.01);
    // The laser: 42 rounds held after it tightened land in a sliver, where its first ten scatter over a wide arc.
    const arc = (xs: { off: number; spread: number }[]) => Math.max(...xs.map((e) => e.off + e.spread)) - Math.min(...xs.map((e) => e.off - e.spread));
    expect(arc(shots.slice(18, 60))).toBeLessThan(0.03);
    expect(arc(shots.slice(0, 11))).toBeGreaterThan(0.12);
  });

  test("a rested trigger opens it again: each burst starts wild", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5, { aim: UP });
    arm(sim, s, "negev");
    hold(sim, s.id, FIRE, 2);
    hold(sim, s.id, IDLE, 0.6);
    const again = of(hold(sim, s.id, FIRE, 0.3), "shot");
    expect(again[0]!.spread).toBeCloseTo(fire(NEGEV).spread.base, 3);
  });

  test("only the Negev and the minigun tighten; the M249's bloom simply stops early (a machine gun, planted)", () => {
    expect(M249.fire && "spread" in M249.fire && M249.fire.spread.tighten).toBeUndefined();
    expect(fire(M249).spread.max).toBeLessThan(fire(ITEMS.get("ak47")).spread.max / 2);
    // …and moving it is the widest of any primary but the Negev's: heavy on the move.
    expect(fire(M249).spread.moving).toBeGreaterThan(fire(ITEMS.get("ak47")).spread.moving * 1.5);
    expect(fire(NEGEV).spread.moving).toBeGreaterThan(fire(M249).spread.moving);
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
      ...(f.armourPierce !== undefined ? { armourPierce: f.armourPierce } : {}),
    });
  }
  return n;
}

/** Seconds from the first round to the one that kills, held on target (spun up). */
const ttk = (d: ItemDef, hits: number): number => ((hits - 1) * 60) / fire(d).trigger.rpm;

describe("time to kill", () => {
  const zones = ["centre", "body", "graze"] as const;
  test("unarmoured, point blank, by hit zone: the M249 four body rounds (CS2's), the Negev three, the minigun six", () => {
    const table = Object.fromEntries(HEAVY.map((d) => [d.id, zones.map((z) => hitsToKill(d, z, 0))]));
    expect(table).toEqual({ m249: [3, 4, 5], negev: [3, 3, 4], m134: [5, 6, 8] });
  });

  test("against 100 kevlar (armourPierce, CS2's): both machine guns four body rounds, the minigun seven", () => {
    const table = Object.fromEntries(HEAVY.map((d) => [d.id, zones.map((z) => hitsToKill(d, z, 100))]));
    expect(table).toEqual({ m249: [4, 4, 5], negev: [4, 4, 6], m134: [6, 7, 9] });
  });

  test("the times held on the body: the Negev 0.15 s, the M249 0.24 s, the spun minigun 0.08 s — it throws so many that most may miss", () => {
    const body = Object.fromEntries(HEAVY.map((d) => [d.id, Math.round(ttk(d, hitsToKill(d, "body", 0)) * 1000)]));
    expect(body).toEqual({ m249: 240, negev: 150, m134: 78 });
  });

  test("with range: the M249 keeps four body rounds past 40 m, the Negev three to 10 m; the minigun's rounds fall off fastest", () => {
    expect([10, 20, 30, 40].map((m) => hitsToKill(M249, "body", 0, m))).toEqual([4, 4, 4, 4]);
    expect([10, 20, 30].map((m) => hitsToKill(NEGEV, "body", 0, m))).toEqual([3, 4, 4]);
    expect([10, 20, 30, 45].map((m) => hitsToKill(M134, "body", 0, m))).toEqual([6, 7, 8, 8]);
    expect(fire(M134).falloff).toBeLessThan(fire(M249).falloff);
  });
});

// ----------------------------------------------------------------- recoil

describe("recoil", () => {
  /** Hold Fire standing still (the minigun spun first); each shot's centre off the aim. */
  function spray(id: string, secs: number, seed = 7): number[] {
    const sim = rangeSim({ seed });
    const s = addAt(sim, 5.5, 4.5, { aim: UP });
    arm(sim, s, id);
    if (id === "m134") hold(sim, s.id, ALT, 0.8);
    const c = id === "m134" ? cmd({ aimAngle: UP, buttons: BUTTON.Fire | BUTTON.Alt }) : FIRE;
    return of(hold(sim, s.id, c, secs), "shot").map((e) => e.angle - UP);
  }

  test("each is a learnable pattern: a belt long for the machine guns, each round within its seeded jitter of it", () => {
    for (const d of HEAVY) {
      const f = fire(d);
      const offsets = spray(d.id, 2);
      expect(offsets.length).toBeGreaterThan(20);
      offsets.forEach((o, i) => expect({ id: d.id, i, off: Math.abs(o - recoilAt(f, i)) <= f.recoilJitter + 1e-9 }).toEqual({ id: d.id, i, off: true }));
      expect(f.recoil[0]).toBe(0);
      for (const v of f.recoil) expect(Math.abs(v)).toBeLessThanOrEqual(0.06);
      for (let i = 1; i < f.recoil.length; i++) expect(Math.abs(f.recoil[i]! - f.recoil[i - 1]!)).toBeLessThanOrEqual(0.012);
    }
    expect([M249, NEGEV].map((d) => fire(d).recoil.length)).toEqual([100, 150]);
    // The Negev's kick settles flat once it has tightened.
    const tail = fire(NEGEV).recoil.slice(20);
    expect(Math.max(...tail) - Math.min(...tail)).toBeLessThan(0.002);
  });

  test("it is reproducible: the same commands, the same rounds — shot by shot", () => {
    for (const d of HEAVY) expect({ id: d.id, same: spray(d.id, 1.5) }).toEqual({ id: d.id, same: spray(d.id, 1.5) });
  });
});

// ----------------------------------------------------------------- bots

/** The arena with a bot's screen wide enough to see across it; humans spared. */
const arena = (): Sim => new Sim(ARENA, { seed: 5, rules: { godMode: true, botViewHalfWidth: 30, botViewHalfHeight: 12, botsCrouch: false } });

describe("bots", () => {
  test("every heavy gun has fighting hints: long bursts, a range it likes inside the one it opens fire from, suppressive fire", () => {
    for (const d of HEAVY) {
      const b = d.bot!;
      expect({ id: d.id, role: b.role, ordered: b.range < b.fireRange && b.fireRange <= fire(d).range + 1e-9, suppress: (b.suppress ?? 0) > 0 }).toEqual({
        id: d.id,
        role: "fight",
        ordered: true,
        suppress: true,
      });
      // Longer bursts than any rifle's.
      expect(b.burst[0]).toBeGreaterThanOrEqual(8);
    }
    expect(M134.bot!.prespin).toBeGreaterThan(0);
    expect(M249.bot!.prespin).toBeUndefined();
  });

  test("a bot fights with each: it keeps the gun in hand, fires at a foe 12 m off and hits", () => {
    for (const d of HEAVY) {
      const sim = arena();
      const bot = addAt(sim, 3.5, 2.5, { team: 1, isBot: true, name: "bot", primary: d.id, aim: 0 });
      const foe = addAt(sim, 15.5, 2.5, { team: 0, name: "target", aim: Math.PI });
      const log = runTicks(sim, ticks(4), () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]));
      const shots = of(log, "shot").filter((e) => e.soldierId === bot.id);
      const hits = of(log, "hit").filter((e) => e.attackerId === bot.id);
      expect({ id: d.id, inHand: held(bot)?.def, fired: shots.length > 0, weapon: shots[0]?.weapon, hit: hits.length > 0 }).toEqual({
        id: d.id,
        inHand: d.id,
        fired: true,
        weapon: d.id,
        hit: true,
      });
    }
  });

  test("a minigun bot spins up as soon as it sees a foe — during its reaction — so its first round is not 0.7 s late", () => {
    const sim = arena();
    const bot = addAt(sim, 3.5, 2.5, { team: 1, isBot: true, name: "bot", primary: "m134", aim: 0 });
    const foe = addAt(sim, 15.5, 2.5, { team: 0, name: "target", aim: Math.PI });
    const log = runTicks(sim, ticks(2), () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]));
    const first = of(log, "shot").find((e) => e.soldierId === bot.id)!;
    // Its reaction is 0.25–0.4 s; the spin (0.7 s) ran through it.
    expect(seconds(first.at)).toBeLessThan(0.72);
    // And it keeps the barrels turning while it expects the foe back: gone out of sight, a moment later still spinning.
    foe.x = 26.5;
    foe.y = 6.5;
    runTicks(sim, ticks(1.5), () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]));
    expect(bot.bot!.mode).toBe("search");
    expect(held(bot)!.spin).toBe(1);
  });

  test("suppressive fire: a foe that ducks out of sight is fired at where it went — for a moment, then the bot searches", () => {
    for (const d of HEAVY) {
      const sim = arena();
      const bot = addAt(sim, 3.5, 6.5, { team: 1, isBot: true, name: "bot", primary: d.id, aim: 0 });
      const foe = addAt(sim, 10.5, 6.5, { team: 0, name: "target", aim: Math.PI });
      const engaged = of(runTicks(sim, ticks(2), () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]])), "shot").filter((e) => e.soldierId === bot.id);
      expect({ id: d.id, engaged: engaged.length > 0 }).toEqual({ id: d.id, engaged: true });
      // Behind the block in the middle.
      foe.x = 22.5;
      const t0 = sim.state.tick;
      const after = runTicks(sim, ticks(3), () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]));
      const shots = of(after, "shot").filter((e) => e.soldierId === bot.id);
      const window = d.bot!.suppress!;
      expect({ id: d.id, suppressing: shots.length > 5 }).toEqual({ id: d.id, suppressing: true });
      // Toward where the foe was seen, and no longer than the hint says (a burst begun may finish its tick).
      for (const e of shots) expect(Math.abs(e.angle)).toBeLessThan(0.25);
      expect({ id: d.id, stops: seconds(shots.at(-1)!.at - t0) <= window + 0.1 }).toEqual({ id: d.id, stops: true });
    }
  });
});

// ------------------------------------------------------------------ maps

describe("on Dust Valley", () => {
  test("the M249 in the task force's checkpoint nest, the Negev in the raiders' gate nest, the minigun on the compound's forecourt", () => {
    const data = parseMap(DUST_VALLEY);
    const at = (id: string) => data.entities.find((e) => e.kind === "item" && e.params?.item === id)!;
    expect(at("m249").x).toBeLessThan(96);
    expect(at("negev").x).toBeGreaterThan(96);
    // Near a mounted gun each; the minigun in the middle of the map, south of the crossroads.
    for (const id of ["m249", "negev"]) expect(data.entities.some((e) => e.kind === "mg" && Math.hypot(e.x - at(id).x, e.y - at(id).y) < 2)).toBe(true);
    expect(Math.abs(at("m134").x - 96)).toBeLessThan(4);
  });

  test("a soldier picks the minigun up off the forecourt with E: heavy in hand, the primary kept", () => {
    const sim = new Sim(parseMap(DUST_VALLEY), { seed: 3 });
    const spot = sim.map.data.entities.find((e) => e.kind === "item" && e.params?.item === "m134")!;
    const s = addAt(sim, spot.x - 0.7, spot.y, { aim: 0 });
    const log = runTicks(sim, 3, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(of(log, "pickup").map((e) => e.weapon)).toEqual(["m134"]);
    expect(s.items.map((it) => it.def)).toContain("carbine");
    expect(s.items.map((it) => it.def)).toContain("m134");
  });
});
