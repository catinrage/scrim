/**
 * The SMGs of the Phase 3 arsenal (sim/content/arsenal/smgs.ts): their
 * numbers as modelled on CS2, how they fire and reload in the sim, how many
 * rounds kill — through the centre, the body or a graze, near and far, with
 * and without kevlar —, their recoil patterns (learnable: the same for every
 * shooter, a seeded jitter on top, reproducible), the hints bots fight with
 * them by, and the shape of their balance against the Carbine: deadly close
 * (and on the run), weak far.
 */
import { describe, expect, test } from "bun:test";
import { weaponChoice, armoury } from "../src/sim/bot-arms";
import { SENSES } from "../src/sim/bot-senses";
import { BUTTON } from "../src/sim/command";
import { AMMO, ITEMS } from "../src/sim/content";
import { SMG_FULL_DAMAGE, SMGS } from "../src/sim/content/arsenal/smgs";
import { applyDamage, falloffDamage } from "../src/sim/damage/damage";
import { held } from "../src/sim/items/inventory";
import { recoilAt } from "../src/sim/items/spread";
import type { HitscanAction, ItemDef } from "../src/sim/items/types";
import { load } from "../src/sim/items/weight";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks, seconds } from "./sim-fixtures";

const fire = (d: ItemDef): HitscanAction => d.fire as HitscanAction;
const gun = (id: string): ItemDef => ITEMS.get(id);
const IDS = SMGS.map((d) => d.id);
const CARBINE = gun("carbine");
const SIDEARM = gun("sidearm");

/** What CS2's numbers became here (damage, rpm, magazine / reserve, reload s, run speed, round, falloff per 10 m). */
const TABLE: Record<string, readonly [number, number, number, number, number, number, string, number]> = {
  mac10: [29, 800, 30, 100, 2.6, 4.88, "45acp", 0.742],
  mp9: [26, 857, 30, 120, 2.1, 4.88, "9mm", 0.83],
  mp7: [29, 750, 30, 120, 3.1, 4.64, "46", 0.804],
  mp5sd: [27, 750, 30, 120, 3.0, 4.82, "9mm", 0.804],
  ump45: [35, 666, 25, 100, 3.5, 4.76, "45acp", 0.68],
  p90: [26, 857, 50, 100, 3.3, 4.76, "57", 0.817],
  bizon: [27, 750, 64, 120, 2.4, 4.88, "9mm", 0.742],
};

const UP = -Math.PI / 2;

/** A still shooter on the range with `id` in hand (the near wall ahead unless aimed elsewhere), after `before` others were added. */
function shooter(id: string, before = 0): { sim: Sim; s: Soldier } {
  const sim = rangeSim();
  for (let k = 0; k < before; k++) addAt(sim, 1.5, 1.5 + (k % 6));
  const s = addAt(sim, 5.5, 4.5, { aim: UP });
  arm(sim, s, id);
  return { sim, s };
}

describe("the seven, modelled on CS2", () => {
  test("in the arsenal in order, primaries, automatic, each round its calibre", () => {
    expect(IDS).toEqual(["mac10", "mp9", "mp7", "mp5sd", "ump45", "p90", "bizon"]);
    expect(SMGS.map((d) => d.name)).toEqual(["MAC-10", "MP9", "MP7", "MP5-SD", "UMP-45", "P90", "PP-Bizon"]);
    for (const d of SMGS) {
      expect(gun(d.id)).toBe(d);
      expect({ id: d.id, category: d.category, droppable: d.droppable, stack: d.stack }).toEqual({ id: d.id, category: "primary", droppable: true, stack: 1 });
      expect(d.tags).toContain("smg");
      expect(d.tags).toContain("automatic");
      expect(fire(d)).toMatchObject({ kind: "hitscan", trigger: { press: "hold" }, damageType: "bullet", pellets: 1, falloffStart: SMG_FULL_DAMAGE });
      expect(AMMO.has(d.ammo!.types[0]!)).toBe(true);
    }
  });

  test("damage, rate, magazine, reserve and reload as CS2's; run speed from its units; its range modifier at this game's scale", () => {
    for (const d of SMGS) {
      const [damage, rpm, magazine, reserve, reload, run, round, falloff] = TABLE[d.id]!;
      const f = fire(d);
      expect({ id: d.id, damage: f.damage, rpm: f.trigger.rpm, magazine: d.ammo!.magazine, reserve: d.ammo!.reserve, reload: d.ammo!.reload, run: d.runSpeed, round: d.ammo!.types[0], falloff: f.falloff }).toEqual({
        id: d.id,
        damage,
        rpm,
        magazine,
        reserve,
        reload: { kind: "mag", time: reload },
        run,
        round,
        falloff,
      });
    }
  });

  test("the P90 feeds 50 rounds of 5.7 mm, the Bizon 64 of 9 mm; the MP7's 4.6 mm and the P90's 5.7 are armour-piercing", () => {
    expect(gun("p90").ammo).toMatchObject({ types: ["57"], magazine: 50 });
    expect(gun("bizon").ammo).toMatchObject({ types: ["9mm"], magazine: 64 });
    // Facing armour (a vehicle's) by the calibre, kevlar by CS2's armour penetration: the PDW rounds beat the pistol rounds at both.
    expect(AMMO.get("46").penetration).toBeGreaterThan(AMMO.get("9mm").penetration * 2);
    expect(AMMO.get("57").penetration).toBeGreaterThan(AMMO.get("9mm").penetration * 2);
    const pierce = (id: string) => fire(gun(id)).armourPierce!;
    expect(IDS.map(pierce)).toEqual([0.575, 0.6, 0.625, 0.625, 0.65, 0.69, 0.575]);
    for (const id of ["mac10", "mp9", "bizon"]) {
      expect(pierce("mp7")).toBeGreaterThan(pierce(id));
      expect(pierce("p90")).toBeGreaterThan(pierce(id));
    }
    // Every SMG's round goes through kevlar better than the kit's half (CS2: 57.5–69 %).
    for (const id of IDS) expect(pierce(id)).toBeGreaterThan(0.5);
  });

  test("the MP5-SD is suppressed: tagged silenced, never a bright tracer", () => {
    expect(gun("mp5sd").tags).toContain("silenced");
    expect(fire(gun("mp5sd")).tracerEvery).toBe(0);
    for (const d of SMGS.filter((g) => g.id !== "mp5sd")) {
      expect(d.tags).not.toContain("silenced");
      expect(fire(d).tracerEvery).toBe(3);
    }
  });

  test("they move nearly as fast as a pistol — all but the MP7 (slow in CS2 too) faster than the Carbine —, draw quicker, and keep a kit under the 8 kg allowance", () => {
    for (const d of SMGS) {
      if (d.id !== "mp7") expect(d.runSpeed).toBeGreaterThan(CARBINE.runSpeed);
      expect(d.runSpeed).toBeGreaterThan(CARBINE.runSpeed - 0.1);
      expect(d.runSpeed).toBeLessThanOrEqual(SIDEARM.runSpeed);
      expect(d.drawTime).toBeLessThan(CARBINE.drawTime);
      expect(d.drawTime).toBeGreaterThan(SIDEARM.drawTime);
      const { s } = shooter(d.id);
      expect({ id: d.id, load: load(s) }).toEqual({ id: d.id, load: 1 });
      expect(held(s)?.def).toBe(d.id);
    }
  });

  test("a first round lands where it is aimed, but in a cone several times a rifle's; on the move they lose a third of what a rifle does", () => {
    for (const d of SMGS) {
      const sp = fire(d).spread;
      expect(sp.base).toBeGreaterThan(fire(CARBINE).spread.base * 4);
      expect(sp.base).toBeLessThan(0.04);
      expect(sp.moving).toBeLessThanOrEqual(fire(CARBINE).spread.moving / 3 + 1e-9);
      expect(sp.max).toBeGreaterThan(sp.base);
    }
  });
});

describe("in the sim", () => {
  test("each fires its rate while held and empties its magazine, then reloads over its time", () => {
    for (const d of SMGS) {
      const { sim, s } = shooter(d.id);
      const mag = d.ammo!.magazine;
      const f = fire(d);
      const log = hold(sim, s.id, cmd({ aimAngle: UP, buttons: BUTTON.Fire }), (mag * 60) / f.trigger.rpm + 0.3);
      const shots = of(log, "shot");
      expect({ id: d.id, shots: shots.length }).toEqual({ id: d.id, shots: mag });
      expect(shots.map((e) => e.mag)).toEqual([...Array(mag).keys()].map((i) => mag - 1 - i));
      // The average rate is the rpm (single gaps are whole ticks: the cooldown carries its remainder).
      expect(seconds(shots.at(-1)!.at - shots[0]!.at) / (mag - 1)).toBeCloseTo(60 / f.trigger.rpm, 2);
      // Out of rounds with Fire held: the reload started on the dry pull, and ends after its time.
      const start = of(log, "reload").find((e) => e.stage === "start")!;
      expect(start).toBeDefined();
      const rest = runTicks(sim, Math.ceil((d.ammo!.reload as { time: number }).time / TICK_DT) + 4);
      const done = of(rest, "reload").find((e) => e.stage === "done")!;
      expect(Math.abs(seconds(done.at - start.at) - (d.ammo!.reload as { time: number }).time)).toBeLessThanOrEqual(TICK_DT * 2 + 1e-9);
      expect(held(s)).toMatchObject({ mag, reserve: d.ammo!.reserve - mag });
    }
  });

  test("the MP5-SD's rounds are never bright; the others' every third", () => {
    for (const id of ["mp5sd", "mp9"]) {
      const { sim, s } = shooter(id);
      const log = hold(sim, s.id, cmd({ aimAngle: UP, buttons: BUTTON.Fire }), 0.5);
      const bright = of(log, "bullet").map((e) => e.tracer);
      expect(bright.length).toBeGreaterThan(4);
      if (id === "mp5sd") expect(bright.every((b) => !b)).toBe(true);
      else expect(bright.slice(0, 6)).toEqual([true, false, false, true, false, false]);
    }
  });
});

/** Rounds of `id`, `dist` m away, struck `offset` off a body's centre (0.1 centre, 0.5 body, 0.9 graze), a soldier with `armour` takes to die. */
function roundsToKill(id: string, dist: number, offset: number, armour: number): number {
  const sim = rangeSim();
  const s = addAt(sim, 20.5, 4.5, { team: 1 });
  s.armour = armour;
  let n = 0;
  while (s.alive && n < 50) {
    const f = fire(gun(id));
    applyDamage(sim, s.id, blow({ attackerId: -1, source: id, damage: falloffDamage(f, dist), offset, ...(f.armourPierce !== undefined ? { armourPierce: f.armourPierce } : {}) }));
    n++;
  }
  return n;
}

const CENTRE = 0.1;
const BODY = 0.5;
const GRAZE = 0.9;

describe("time to kill", () => {
  test("within 4 m, CS2's counts: four body rounds (the UMP-45's .45 three), one fewer through the centre where it adds up", () => {
    const at = (offset: number, armour = 0) => Object.fromEntries(IDS.map((id) => [id, roundsToKill(id, 3, offset, armour)]));
    expect(at(BODY)).toEqual({ mac10: 4, mp9: 4, mp7: 4, mp5sd: 4, ump45: 3, p90: 4, bizon: 4 });
    // ×1.25 through the centre: 36, 33, 36, 34, 44, 33, 34 — the 26-damage guns stop at 99, one short.
    expect(at(CENTRE)).toEqual({ mac10: 3, mp9: 4, mp7: 3, mp5sd: 3, ump45: 3, p90: 4, bizon: 3 });
    expect(at(GRAZE)).toEqual({ mac10: 5, mp9: 5, mp7: 5, mp5sd: 5, ump45: 4, p90: 5, bizon: 5 });
    // Kevlar takes what CS2's armour penetration leaves of each round while it lasts (the Carbine's, half): one to three more.
    expect(at(BODY, 100)).toEqual({ mac10: 6, mp9: 7, mp7: 6, mp5sd: 6, ump45: 5, p90: 6, bizon: 7 });
  });

  test("in seconds of fire: the first round at 0, the killing one (n − 1) cycles later", () => {
    const ttk = (id: string, offset: number, armour = 0) => ((roundsToKill(id, 3, offset, armour) - 1) * 60) / fire(gun(id)).trigger.rpm;
    expect(ttk("ump45", BODY)).toBeCloseTo(0.18, 2);
    expect(ttk("mac10", BODY)).toBeCloseTo(0.225, 3);
    expect(ttk("mp9", BODY)).toBeCloseTo(0.21, 2);
    expect(ttk("mac10", CENTRE)).toBeCloseTo(0.15, 3);
    // Up close they kill at least as fast as the Carbine (0.2 s), through kevlar too (its 0.5 s).
    const carbine = ((roundsToKill("carbine", 3, BODY, 100) - 1) * 60) / fire(CARBINE).trigger.rpm;
    for (const id of IDS) expect(ttk(id, BODY, 100)).toBeLessThanOrEqual(carbine + 0.07);
  });

  test("weak far: every round loses more with distance than the Carbine's; by 30 m each needs more rounds than up close", () => {
    for (const id of IDS) {
      const f = fire(gun(id));
      expect(f.falloff).toBeLessThan(fire(CARBINE).falloff);
      expect(falloffDamage(f, SMG_FULL_DAMAGE)).toBe(f.damage);
      expect(falloffDamage(f, 30)).toBeLessThan(f.damage * 0.8);
      expect(roundsToKill(id, 30, BODY, 0)).toBeGreaterThan(roundsToKill(id, 3, BODY, 0));
      expect(roundsToKill(id, 30, BODY, 0)).toBeGreaterThan(roundsToKill("carbine", 30, BODY, 0));
    }
    // The UMP-45 falls off hardest: three rounds up close, six by 20 m.
    expect([3, 10, 20].map((d) => roundsToKill("ump45", d, BODY, 0))).toEqual([3, 4, 6]);
  });
});

describe("recoil: a learnable pattern and a seeded jitter", () => {
  /** The offsets of a held magazine's rounds from the aim (radians), shooter placed after `before` others. */
  function sprayOffsets(id: string, before: number): number[] {
    const { sim, s } = shooter(id, before);
    const f = fire(gun(id));
    const log = hold(sim, s.id, cmd({ aimAngle: 0, buttons: BUTTON.Fire }), (gun(id).ammo!.magazine * 60) / f.trigger.rpm);
    return of(log, "shot").map((e) => e.angle);
  }

  test("each round of a burst lands at its pattern's offset, within the jitter", () => {
    for (const d of SMGS) {
      const f = fire(d);
      const offsets = sprayOffsets(d.id, 0);
      expect(offsets.length).toBe(d.ammo!.magazine);
      offsets.forEach((a, i) => expect(Math.abs(a - recoilAt(f, i))).toBeLessThanOrEqual(f.recoilJitter + 1e-9));
    }
  });

  test("the same shooter's spray is the same every time; another shooter's jitters differently about the same pattern", () => {
    for (const id of IDS) {
      const a = sprayOffsets(id, 0);
      expect(sprayOffsets(id, 0)).toEqual(a);
      const b = sprayOffsets(id, 3);
      expect(b).not.toEqual(a);
      const f = fire(gun(id));
      b.forEach((x, i) => expect(Math.abs(x - a[i]!)).toBeLessThanOrEqual(2 * f.recoilJitter + 1e-9));
    }
  });

  test("each pattern has its own shape: the MAC-10 swings hardest both ways, the MP5-SD barely moves, the MP7 drifts the other way", () => {
    const peak = (id: string) => Math.max(...fire(gun(id)).recoil.map(Math.abs));
    const swing = (id: string) => Math.max(...fire(gun(id)).recoil) - Math.min(...fire(gun(id)).recoil);
    for (const id of IDS.filter((x) => x !== "mac10")) expect(swing("mac10")).toBeGreaterThan(swing(id));
    for (const id of IDS.filter((x) => x !== "mp5sd")) expect(peak("mp5sd")).toBeLessThan(peak(id));
    expect(Math.max(...fire(gun("mp7")).recoil)).toBeLessThanOrEqual(0);
    // They start slow: the first four rounds stay near the crosshair; a pattern covers its whole magazine.
    for (const d of SMGS) {
      const f = fire(d);
      expect(Math.max(...f.recoil.slice(0, 4).map(Math.abs))).toBeLessThanOrEqual(0.025);
      expect(f.recoil[0]).toBe(0);
      expect(f.recoil.length).toBeGreaterThanOrEqual(Math.min(d.ammo!.magazine, 40));
    }
    // No two alike.
    const shapes = new Set(IDS.map((id) => fire(gun(id)).recoil.slice(0, 16).join(",")));
    expect(shapes.size).toBe(IDS.length);
  });
});

describe("bots", () => {
  test("every SMG is a bot's to fight with: close-range hints, bursts they can hold, fire opened from further than a pistol's", () => {
    for (const d of SMGS) {
      const b = d.bot!;
      expect(b.role).toBe("fight");
      expect(b.range).toBeGreaterThanOrEqual(8);
      expect(b.range).toBeLessThan(CARBINE.bot!.range);
      expect(b.fireRange).toBeGreaterThan(SIDEARM.bot!.fireRange);
      expect(b.fireRange).toBeLessThan(CARBINE.bot!.fireRange);
      expect(b.fireRange).toBeLessThanOrEqual(fire(d).range);
      expect(b.burst[0]).toBeGreaterThanOrEqual(3);
      expect(b.burst[1]).toBeGreaterThanOrEqual(b.burst[0]);
      expect(b.burst[1]).toBeLessThan(d.ammo!.magazine);
    }
  });

  test("a bot keeps its SMG, not its sidearm, 30 m out, and swaps back to it from the sidearm by 25 m; beyond its reach it closes in on the sidearm", () => {
    const SWAP_BACK = 0.75; // sim/bots.ts BOT.swapBack
    for (const id of IDS) {
      const sim = rangeSim();
      const bot = addAt(sim, 5.5, 4.5, { isBot: true, primary: id });
      const arms = armoury(bot, sim.state.rules);
      expect(arms.guns.map((g) => g.def)).toEqual([id, "sidearm"]);
      const smg = arms.guns[0]!;
      const pistol = arms.guns[1]!;
      bot.hand = smg.uid;
      expect(weaponChoice(bot, armoury(bot, sim.state.rules), 30, SWAP_BACK)).toBe(-1);
      expect(weaponChoice(bot, armoury(bot, sim.state.rules), gun(id).bot!.fireRange + 5, SWAP_BACK)).toBe(pistol.uid);
      bot.hand = pistol.uid;
      expect(weaponChoice(bot, armoury(bot, sim.state.rules), 25, SWAP_BACK)).toBe(smg.uid);
    }
  });

  test("a bot with an SMG shoots a target 10 m off in bursts of its hints", () => {
    for (const id of ["mac10", "p90"]) {
      const sim = rangeSim({ seed: 11, rules: { godMode: true, botViewHalfWidth: 30, botViewHalfHeight: 12, botsCrouch: false } });
      const bot = addAt(sim, 5.5, 4.5, { team: 1, isBot: true, primary: id, aim: 0 });
      const foe = addAt(sim, 15.5, 4.5, { team: 0, aim: Math.PI });
      const log = runTicks(sim, 4 * 64, () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]));
      const shots = of(log, "shot").filter((e) => e.soldierId === bot.id);
      expect(shots.length).toBeGreaterThan(gun(id).bot!.burst[0]);
      expect(shots.every((e) => e.weapon === id)).toBe(true);
      // Bursts: runs of consecutive rounds, each no longer than the hints' most.
      const runs: number[] = [];
      for (const e of shots) {
        if (e.burst === 0) runs.push(1);
        else runs[runs.length - 1]!++;
      }
      for (const r of runs) expect(r).toBeLessThanOrEqual(gun(id).bot!.burst[1]);
    }
  });
});

describe("the MP5-SD is quiet", () => {
  /** Does a bot `d` m off, facing away, go to look when the player fires one round of `id` at the wall? */
  function heard(id: string, d: number): boolean {
    const sim = rangeSim({ rules: { botsCrouch: false } });
    const s = addAt(sim, 3.5, 4.5, { aim: UP });
    const bot = addAt(sim, 3.5 + d, 4.5, { team: 1, isBot: true, aim: 0 });
    arm(sim, s, id);
    const log = runTicks(sim, 2, (i) => new Map([[s.id, cmd({ aimAngle: UP, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(of(log, "shot")).toHaveLength(1);
    return bot.bot!.mode === "search";
  }

  test("bots hear its shots only close by; any other gun's from three times as far", () => {
    expect(SENSES.hearSilenced).toBeLessThan(SENSES.hearShot / 2);
    expect(heard("mp5sd", SENSES.hearSilenced - 2)).toBe(true);
    expect(heard("mp5sd", SENSES.hearSilenced + 4)).toBe(false);
    for (const id of IDS.filter((x) => x !== "mp5sd")) expect({ id, heard: heard(id, SENSES.hearSilenced + 4) }).toEqual({ id, heard: true });
  });
});

describe("balance: deadly close and on the run, weak far (a still target, twelve shooters, the median)", () => {
  /** Seconds until a still target `d` m off dies (Infinity: not in 4 s): `burst` rounds then 0.3 s rest (0: hold), running sideways or not. */
  function ttk(id: string, d: number, o: { burst?: number; run?: boolean }, k: number): number {
    const sim = rangeSim({ seed: 3, rules: { infiniteAmmo: true } });
    for (let j = 0; j < k; j++) addAt(sim, 1.5, 1.5 + (j % 6));
    const s = addAt(sim, 3.5, o.run ? 2 : 4.5, { aim: 0 });
    const t = addAt(sim, 3.5 + d, 4.5, { team: 1, aim: Math.PI });
    arm(sim, s, id);
    const burst = o.burst ?? 0;
    const lead = o.run ? 32 : 0;
    let fired = 0;
    let rest = 0;
    let mark = 0;
    for (let i = 0; i < 4 * 64 + lead; i++) {
      const aim = Math.atan2(t.y - s.y, t.x - s.x);
      const firing = i >= lead && (burst === 0 || rest <= 0);
      const move = o.run ? (Math.floor(i / 64) % 2 === 0 ? 1 : -1) : 0;
      const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ aimAngle: aim, aimDist: Math.hypot(t.x - s.x, t.y - s.y), moveY: move, buttons: firing ? BUTTON.Fire : 0 })]]));
      fired += of(log, "shot").length;
      if (burst > 0) {
        if (rest > 0) rest--;
        else if (fired - mark >= burst) {
          mark = fired;
          rest = Math.round(0.3 * 64);
        }
      }
      if (!t.alive) return (i + 1 - lead) / 64;
    }
    return Infinity;
  }
  const median = (id: string, d: number, o: { burst?: number; run?: boolean }): number => {
    const xs = Array.from({ length: 12 }, (_, k) => ttk(id, d, o, k)).sort((a, b) => a - b);
    return (xs[5]! + xs[6]!) / 2;
  };

  test("a spray kills within 0.3 s at 4 m", () => {
    for (const id of IDS) expect({ id, fast: median(id, 4, {}) <= 0.3 }).toEqual({ id, fast: true });
  });

  test("running sideways at full speed, each kills a target 8 m off faster than the Carbine does", () => {
    const carbine = median("carbine", 8, { run: true });
    for (const id of IDS) expect({ id, faster: median(id, 8, { run: true }) < carbine }).toEqual({ id, faster: true });
  });

  test("at 30 m the Carbine's bursts kill faster than any SMG's", () => {
    const carbine = median("carbine", 30, { burst: 3 });
    for (const id of IDS) expect({ id, slower: median(id, 30, { burst: 3 }) > carbine }).toEqual({ id, slower: true });
  });
});
