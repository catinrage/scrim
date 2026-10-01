/**
 * The perception service (sim/perception/; docs/plan M2.1): the one rule for who sees what — `canSee`, `canSeePoint`,
 * `seenBy` — with every part the bots, the teams' sight and the fog of war asked for separately (the screen, the
 * weather, a whiteout, the dark and `lit`, the line between two soldiers' eyes, smoke, heat, roofs), and the look
 * that keeps a tick's answers so each soldier's eyes are made once and each pair's line is traced once.
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { visibleEnemy } from "../src/sim/bot-senses";
import { wornIn } from "../src/sim/items/toggle";
import { parseMap } from "../src/sim/map-parser";
import { canSee, canSeePoint, closeLook, eyeOf, openLook, seenBy } from "../src/sim/perception";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { SPOTTED } from "../src/sim/team-sight";
import { hostile } from "../src/sim/teams/teams";
import { setBlind } from "./damage-fixtures";
import { addAt, RANGE, runTicks } from "./sim-fixtures";
import { PHYS } from "./sim-yards";
import { addCloud } from "./world-fixtures";

/** The physics yard (sim-yards.ts): crates at x 6–8, y 3–5 (0.95 m); a tall wall at x 16, y 4–9; a roof over x 1–9, y 9–11. */
const yard = (rules: Partial<SimRules> = {}): Sim => new Sim(PHYS, { seed: 11, rules });
const EYES = 1;

/** Two enemies 7 m apart in the open, facing each other. */
function facing(sim: Sim): { a: Soldier; b: Soldier } {
  return { a: addAt(sim, 12.5, 2.5, { team: 0 }), b: addAt(sim, 19.5, 2.5, { team: 1, aim: Math.PI }) };
}

describe("canSee: soldier sees soldier", () => {
  test("in the open, eye to eye, it is mutual; the dead neither see nor are seen", () => {
    const sim = yard();
    const { a, b } = facing(sim);
    expect([canSee(sim, a, b), canSee(sim, b, a)]).toEqual([true, true]);
    b.alive = false;
    expect([canSee(sim, a, b), canSee(sim, b, a)]).toEqual([false, false]);
  });

  test("a wall between hides it; low cover does not", () => {
    const sim = yard();
    const mate = addAt(sim, 12.5, 6.5, { team: 0 });
    const walled = addAt(sim, 19.5, 6.5, { team: 1, aim: Math.PI });
    const low = addAt(sim, 4.5, 4.5, { team: 0 });
    const over = addAt(sim, 10.5, 4.5, { team: 1, aim: Math.PI });
    expect(canSee(sim, mate, walled)).toBe(false);
    expect([canSee(sim, low, over), canSee(sim, over, low)]).toEqual([true, true]);
  });

  test("only what is on its screen: the view round it, leaned along its aim", () => {
    const sim = new Sim(RANGE, { seed: 3 });
    const a = addAt(sim, 3.5, 4.5, { team: 0 });
    const b = addAt(sim, 19.5, 4.5, { team: 1 });
    // 16 m east: off a's screen (13.3 m to its side, 1.2 m of lean) until it aims far that way.
    a.aimDist = 4;
    expect(canSee(sim, a, b)).toBe(false);
    a.aimDist = 30;
    expect(canSee(sim, a, b)).toBe(true);
    // b aims east too: a is behind its screen.
    b.aimDist = 30;
    expect(canSee(sim, b, a)).toBe(false);
  });

  test("the weather's visibility and a whiteout: neither side of a mist sees the other; the blinded one sees nothing", () => {
    // (Each weather its own sim: rules are given when a sim is made.)
    const mist = yard({ visibility: 6 });
    const inMist = facing(mist);
    expect([canSee(mist, inMist.a, inMist.b), canSee(mist, inMist.b, inMist.a)]).toEqual([false, false]);
    const sim = yard();
    const { a, b } = facing(sim);
    setBlind(a, 0.6, 1);
    expect([canSee(sim, a, b), canSee(sim, b, a)]).toEqual([false, true]);
    // Partly blinded, its screen is smaller: 7 m off is still on most of it, and outside a fifth of it.
    setBlind(a, 0.2, 1);
    expect(canSee(sim, a, b)).toBe(true);
    setBlind(a, 0.45, 1);
    expect(canSee(sim, a, b)).toBe(false);
  });

  test("dense smoke between hides each from the other; eyes that see heat look through it, and are not seen back", () => {
    const sim = yard();
    const a = addAt(sim, 12.5, 2.5, { team: 0 });
    const b = addAt(sim, 20.5, 2.5, { team: 1, aim: Math.PI });
    addCloud(sim, { x: 16.5, y: 2.5, age: 5, duration: 16.25, radius: 3.5 });
    expect([canSee(sim, a, b), canSee(sim, b, a)]).toEqual([false, false]);
    sim.give(a.id, "thermal");
    wornIn(a, EYES)!.on = true;
    expect([canSee(sim, a, b), canSee(sim, b, a)]).toEqual([true, false]);
  });

  test("the dark: past the dark-sight range only a lit soldier is seen — or by eyes that see in the dark", () => {
    const sim = yard({ gloom: 1 });
    const { a, b } = facing(sim);
    runTicks(sim, 1);
    expect(b.lit).toBe(false);
    expect(canSee(sim, a, b)).toBe(false);
    b.flashlight = true;
    runTicks(sim, 1);
    expect([b.lit, canSee(sim, a, b)]).toEqual([true, true]);
    // Its beam lights whom it points at (a, 7 m in front of it): turned away, a is in the dark to it again.
    expect([a.lit, canSee(sim, b, a)]).toEqual([true, true]);
    b.aim = 0;
    runTicks(sim, 1, () => new Map([[b.id, { moveX: 0, moveY: 0, aimAngle: 0, aimDist: 4, buttons: 0, slot: -1 }]]));
    expect([a.lit, b.lit, canSee(sim, b, a), canSee(sim, a, b)]).toEqual([false, true, false, true]);
    sim.give(b.id, "night-vision");
    wornIn(b, EYES)!.on = true;
    expect(canSee(sim, b, a)).toBe(true);
  });
});

describe("canSeePoint: soldier sees a point at its height", () => {
  test("the floor just behind low cover is in its shadow; a point over it is seen; a wall hides both", () => {
    const sim = yard();
    const s = addAt(sim, 4.5, 4.5, { team: 0 });
    expect(canSeePoint(sim, s, 9.2, 4.5, 0)).toBe(false);
    expect(canSeePoint(sim, s, 9.2, 4.5, 1.2)).toBe(true);
    const w = addAt(sim, 12.5, 6.5, { team: 0 });
    expect([canSeePoint(sim, w, 19.5, 6.5, 0), canSeePoint(sim, w, 19.5, 6.5, 1.6)]).toEqual([false, false]);
    expect(canSeePoint(sim, w, 14.5, 6.5, 0)).toBe(true);
  });

  test("off its screen, past the weather's visibility, or blinded, it sees no point", () => {
    const sim = yard();
    const s = addAt(sim, 12.5, 2.5, { team: 0 });
    expect(canSeePoint(sim, s, 12.5, 11.5)).toBe(false);
    expect(canSeePoint(sim, s, 19.5, 2.5)).toBe(true);
    const mist = yard({ visibility: 6 });
    expect(canSeePoint(mist, addAt(mist, 12.5, 2.5, { team: 0 }), 19.5, 2.5)).toBe(false);
    setBlind(s, 0.6, 1);
    expect(canSeePoint(sim, s, 14.5, 2.5)).toBe(false);
  });

  test("a point in the sky is seen past roofs: from the open, not from under one; as far as it truly is", () => {
    const sim = yard();
    const open = addAt(sim, 12.5, 10.5, { team: 0 });
    const roofed = addAt(sim, 5.5, 10.5, { team: 0 });
    // 8 m up, 3 m off: over the open one's head, and over the strip's roof for the one under it.
    expect(canSeePoint(sim, open, 15.5, 10.5, 8)).toBe(true);
    expect(canSeePoint(sim, roofed, 8.5, 10.5, 8)).toBe(false);
    // The weather counts the height: 3 m along the floor is inside 7 m of mist, 8 m up it is not.
    const mist = yard({ visibility: 7 });
    const inMist = addAt(mist, 12.5, 10.5, { team: 0 });
    expect([canSeePoint(mist, inMist, 15.5, 10.5, 0), canSeePoint(mist, inMist, 15.5, 10.5, 8)]).toEqual([true, false]);
  });
});

describe("seenBy: a team sees a soldier", () => {
  test("after the tick's team sight: by a member's eyes, not by one that cannot see it", () => {
    const sim = yard();
    addAt(sim, 2.5, 11.5, { team: 0 });
    addAt(sim, 12.5, 2.5, { team: 0, name: "mate" });
    const enemy = addAt(sim, 19.5, 2.5, { team: 1, aim: Math.PI });
    const walled = addAt(sim, 19.5, 6.5, { team: 1, aim: Math.PI });
    expect(seenBy(sim.state, 0, enemy.id)).toBe(false);
    runTicks(sim, 1);
    expect([seenBy(sim.state, 0, enemy.id), seenBy(sim.state, 0, walled.id)]).toEqual([true, false]);
  });
});

describe("the look: a tick's answers kept", () => {
  /** How many tiles' heights the map is asked for while `fn` runs: what a line traced costs. */
  function heightsAsked(sim: Sim, fn: () => void): number {
    const map = sim.map;
    const real = map.heightAt;
    let n = 0;
    map.heightAt = (tx: number, ty: number): number => {
      n++;
      return real.call(map, tx, ty);
    };
    try {
      fn();
    } finally {
      map.heightAt = real;
    }
    return n;
  }

  test("the line between two soldiers is traced once a look, whichever of them asks; outside a look, every time", () => {
    const sim = yard();
    const { a, b } = facing(sim);
    const cold = heightsAsked(sim, () => canSee(sim, a, b));
    expect(cold).toBeGreaterThan(0);
    expect(heightsAsked(sim, () => canSee(sim, b, a))).toBe(cold);
    openLook(sim);
    try {
      expect(heightsAsked(sim, () => expect(canSee(sim, a, b)).toBe(true))).toBe(cold);
      expect(heightsAsked(sim, () => expect(canSee(sim, b, a)).toBe(true))).toBe(0);
      expect(heightsAsked(sim, () => expect(canSee(sim, a, b)).toBe(true))).toBe(0);
    } finally {
      closeLook(sim);
    }
    expect(heightsAsked(sim, () => canSee(sim, a, b))).toBe(cold);
  });

  test("a soldier's eyes are made once a look (its screen's lean is not worked out per candidate); a new look sees afresh", () => {
    const sim = yard();
    const { a } = facing(sim);
    openLook(sim);
    try {
      const eye = eyeOf(sim, a);
      expect(eyeOf(sim, a)).toBe(eye);
      expect([eye.x, eye.y, eye.scale]).toEqual([a.x + 0.3 * a.aimDist, a.y, 1]);
    } finally {
      closeLook(sim);
    }
    // Outside a look nothing is kept: a change is seen at once.
    a.aimDist = 10;
    expect(eyeOf(sim, a).x).toBeCloseTo(a.x + 3, 12);
    expect(eyeOf(sim, a)).not.toBe(eyeOf(sim, a));
  });

  test("looks nest, and a closed look keeps nothing: the next one judges the state as it is then", () => {
    const sim = yard();
    const { a, b } = facing(sim);
    openLook(sim);
    openLook(sim);
    expect(canSee(sim, a, b)).toBe(true);
    closeLook(sim);
    // Still open (the outer one): the answer is the look's.
    b.x = 2.5;
    b.y = 11.5;
    expect(canSee(sim, a, b)).toBe(false);
    closeLook(sim);
    closeLook(sim);
    b.x = 19.5;
    b.y = 2.5;
    expect(canSee(sim, a, b)).toBe(true);
  });
});

describe("one rule: the bots and the teams see what the service sees", () => {
  test("in a bot fight on Dust Yard, every bot's target is one it can see, and a team sees exactly whom a member sees (or a device spotted)", () => {
    const sim = new Sim(parseMap(DUST_YARD), { seed: 0x5ee, rules: { botsAi: true } });
    for (let i = 0; i < 4; i++) {
      sim.addSoldier({ name: `a${i}`, team: 0, isBot: true });
      sim.addSoldier({ name: `b${i}`, team: 1, isBot: true });
    }
    const st = sim.state;
    let targets = 0;
    let sightings = 0;
    const none = new Map();
    for (let t = 0; t < 64 * 25; t++) {
      sim.step(none);
      if (t % 8 !== 0) continue;
      for (const s of st.soldiers) {
        if (!s.alive) continue;
        const target = visibleEnemy(sim, s);
        if (target) {
          targets++;
          expect({ tick: st.tick, bot: s.id, target: target.id, sees: canSee(sim, s, target) }).toEqual({ tick: st.tick, bot: s.id, target: target.id, sees: true });
        }
        for (const o of st.soldiers) {
          if (!o.alive || !hostile(st, s, o)) continue;
          const byEye = st.soldiers.some((m) => m.alive && m.team === s.team && canSee(sim, m, o));
          const byDevice = o.status.some((x) => x.id === SPOTTED && x.amount > 0);
          const team = seenBy(st, s.team, o.id);
          if (team) sightings++;
          if (!byDevice) expect({ tick: st.tick, team: s.team, enemy: o.id, team_sees: team }).toEqual({ tick: st.tick, team: s.team, enemy: o.id, team_sees: byEye });
        }
      }
    }
    expect(targets).toBeGreaterThan(50);
    expect(sightings).toBeGreaterThan(200);
  });
});
