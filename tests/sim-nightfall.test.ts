/**
 * Nightfall's rules (sim/teams/mode-nightfall.ts, sim/nightfall/): the night's clock, the wake by the dice, the rise of
 * the fallen, what light and dark do to the Hollow, how a night ends, and what the Hollow's body cannot do.
 */
import { describe, expect, test } from "bun:test";
import { spawnArea } from "../src/sim/areas/area";
import { AREAS } from "../src/sim/content";
import { HOLLOW_ACTOR, HOLLOW_CLAWS, NIGHTFALL_OPTIONS } from "../src/sim/content/nightfall";
import { spawnDrop } from "../src/sim/drops";
import { newItem } from "../src/sim/items/inventory";
import { applyDamage } from "../src/sim/damage/damage";
import { statusOf } from "../src/sim/damage/status";
import { darkReachOf, seenInDark } from "../src/sim/dark-sight";
import { nightfallProblems } from "../src/sim/nightfall/invariants";
import { hourAt, moonAt } from "../src/sim/nightfall/night";
import { wakeCount } from "../src/sim/nightfall/turning";
import { NIGHTFALL_PHASE, NIGHTFALL_RESULT, NIGHTFALL_SIDE } from "../src/sim/nightfall/types";
import { BUTTON } from "../src/sim/command";
import { isFrozen, modeById } from "../src/sim/teams/modes";
import { blow } from "./damage-fixtures";
import { LANE, night, nightSim, place, runFor, runTo, STREET } from "./nightfall-fixtures";
import { cmd, hold } from "./sim-fixtures";

const QUICK = { wakeAfter: 2, timeLimit: 30, intermission: 0 } as const;
/** A night in which nobody wakes by the dice (the test's own Hollow do the work). */
const NO_WAKE = { wakeAfter: 1000, timeLimit: 2000, intermission: 0 } as const;

describe("the night passes", () => {
  test("the hour runs from dusk to dawn over the night's length, the moon darkest in the middle, tick by tick", () => {
    const sim = nightSim({ options: { timeLimit: 60 } });
    expect(sim.state.env!.hour).toBe(NIGHTFALL_OPTIONS.duskHour);
    runTo(sim, 30);
    expect(sim.state.env!.hour).toBeCloseTo(0.5, 6);
    expect(sim.state.env!.moonlight).toBeCloseTo(NIGHTFALL_OPTIONS.moonMiddle, 6);
    runTo(sim, 15 + 30);
    expect(sim.state.env!.hour).toBeCloseTo(3, 6);
    // The dark rules follow the hour: at midnight's moon a body unlit is made out only a few metres off.
    expect(sim.state.rules.gloom).toBeGreaterThan(0.75);
    expect(hourAt(night(sim), 1)).toBe(NIGHTFALL_OPTIONS.dawnHour);
    expect(moonAt(night(sim), 0)).toBeCloseTo(NIGHTFALL_OPTIONS.moonEdge, 9);
    expect(moonAt(night(sim), 0.25)).toBeLessThan(moonAt(night(sim), 0.1));
  });

  test("two nights of one seed keep the same hours, and every tick is sound", () => {
    const a = nightSim({ options: QUICK });
    const b = nightSim({ options: QUICK });
    for (let t = 0; t < 400; t++) {
      a.step(new Map());
      b.step(new Map());
      expect(nightfallProblems(a.state)).toEqual([]);
    }
    expect([a.state.env!.hour, a.state.env!.moonlight, a.stateHash()]).toEqual([b.state.env!.hour, b.state.env!.moonlight, b.stateHash()]);
  });
});

describe("the Hollow wake", () => {
  test("one survivor in eight turns, at least one, never the last", () => {
    const st = night(nightSim());
    expect([1, 2, 3, 8, 9, 15, 16, 17].map((n) => wakeCount(st, n))).toEqual([0, 1, 1, 1, 1, 1, 2, 2]);
  });

  test("at the first minute's end the dice pick who turns: Hollow where it stands, clawed, its light out, staggering up", () => {
    const sim = nightSim({ survivors: 16, options: { wakeAfter: 60 } });
    runTo(sim, 59.9);
    expect(night(sim).phase).toBe(NIGHTFALL_PHASE.Evening);
    expect(sim.state.soldiers.every((s) => s.team === NIGHTFALL_SIDE.Survivors)).toBe(true);
    runTo(sim, 60.1);
    const st = night(sim);
    expect(st.phase).toBe(NIGHTFALL_PHASE.Night);
    const turned = sim.state.soldiers.filter((s) => s.team === NIGHTFALL_SIDE.Hollow);
    expect(turned.length).toBe(2);
    for (const s of turned) {
      expect([s.actor, s.items.map((i) => i.def), s.flashlight, s.hp, s.alive]).toEqual(["hollow", [HOLLOW_CLAWS.id], false, HOLLOW_ACTOR.hp, true]);
      expect(statusOf(s, "rising")?.amount).toBe(1);
    }
    expect(st.turns.map((t) => [t.id, t.how])).toEqual(turned.map((s) => [s.id, "wake"]).sort((x, y) => st.turns.findIndex((t) => t.id === x[0]) - st.turns.findIndex((t) => t.id === y[0])));
    expect([st.survivors, st.hollow]).toEqual([14, 2]);
  });

  test("the same seed picks the same, another seed may pick others", () => {
    const pick = (seed: number): number[] => {
      const sim = nightSim({ seed, survivors: 16, options: { wakeAfter: 1 } });
      runTo(sim, 1.1);
      return night(sim).turns.map((t) => t.id);
    };
    expect(pick(11)).toEqual(pick(11));
    const picks = new Set([11, 12, 13, 14, 15, 16].map((seed) => pick(seed).join()));
    expect(picks.size).toBeGreaterThan(1);
  });

  test("one seed, the evening played otherwise, picks otherwise: the player first in the roster is not the one who always turns", () => {
    // A page's match always has the same seed: the first minute's moves stir the dice.
    const pick = (step: number): number => {
      const sim = nightSim({ survivors: 0, options: { wakeAfter: 1 } });
      const me = place(sim, STREET.x + step * 0.37, STREET.y, { name: "Me", isBot: false });
      for (let i = 0; i < 7; i++) place(sim, LANE.x + i, LANE.y, { name: `b${i}` });
      runTo(sim, 1.1);
      const turned = night(sim).turns.map((t) => t.id);
      expect(turned.length).toBe(1);
      return turned[0] === me.id ? -1 : turned[0]!;
    };
    expect(pick(3)).toBe(pick(3));
    const picks = Array.from({ length: 12 }, (_, i) => pick(i));
    expect(new Set(picks).size).toBeGreaterThan(2);
    expect(picks.filter((p) => p === -1).length).toBeLessThan(6);
  });
});

describe("the fallen rise", () => {
  test("a survivor felled by the Hollow rises Hollow where it fell a few seconds later; who turned whom is kept", () => {
    const sim = nightSim({ survivors: 0, options: { ...NO_WAKE, riseAfter: 4 } });
    const hollow = place(sim, LANE.x, LANE.y, { team: NIGHTFALL_SIDE.Hollow, name: "husk" });
    const ada = place(sim, LANE.x + 6, LANE.y, { name: "Ada" });
    place(sim, LANE.x - 12, LANE.y, { name: "Bram" });
    runTo(sim, 1);
    const where = { x: ada.x, y: ada.y };
    applyDamage(sim, ada.id, blow({ damage: 500, attackerId: hollow.id, source: HOLLOW_CLAWS.id, type: "blade" }));
    expect(ada.alive).toBe(false);
    runFor(sim, 3.9);
    expect([ada.alive, ada.team]).toEqual([false, NIGHTFALL_SIDE.Survivors]);
    const before = sim.state.tick;
    runFor(sim, 0.2);
    expect([ada.alive, ada.team, ada.actor]).toEqual([true, NIGHTFALL_SIDE.Hollow, "hollow"]);
    expect(Math.hypot(ada.x - where.x, ada.y - where.y)).toBeLessThan(0.01);
    expect(sim.state.tick).toBeGreaterThan(before);
    expect(night(sim).turns.at(-1)).toEqual(expect.objectContaining({ id: ada.id, by: hollow.id, how: "risen" }));
    expect(nightfallProblems(sim.state)).toEqual([]);
  });

  test("a Hollow that falls comes back after its wait at the dark edge, away from the survivors", () => {
    const sim = nightSim({ survivors: 0, options: { wakeAfter: 0.5, hollowBack: 9, timeLimit: 120 } });
    const hollow = place(sim, LANE.x, LANE.y, { team: NIGHTFALL_SIDE.Hollow });
    const bram = place(sim, LANE.x + 4, LANE.y, { name: "Bram" });
    runTo(sim, 1);
    applyDamage(sim, hollow.id, blow({ damage: 900, attackerId: bram.id }));
    runFor(sim, 8.9);
    expect(hollow.alive).toBe(false);
    runFor(sim, 0.2);
    expect([hollow.alive, hollow.team]).toEqual([true, NIGHTFALL_SIDE.Hollow]);
    expect(Math.hypot(hollow.x - bram.x, hollow.y - bram.y)).toBeGreaterThan(15);
  });
});

describe("light and dark", () => {
  test("a survivor's beam slows a Hollow; out of it, unhurt in the dark, it mends", () => {
    const sim = nightSim({ survivors: 0, options: { wakeAfter: 0, timeLimit: 300 } });
    const hollow = place(sim, LANE.x, LANE.y, { team: NIGHTFALL_SIDE.Hollow, aim: Math.PI });
    const ada = place(sim, LANE.x + 8, LANE.y, { aim: Math.PI, name: "Ada", isBot: false });
    runTo(sim, 40);
    // Light on: F, aimed at the Hollow.
    hold(sim, ada.id, cmd({ aimAngle: Math.PI, buttons: BUTTON.Flashlight }), 0.05);
    hold(sim, ada.id, cmd({ aimAngle: Math.PI }), 0.2);
    expect(ada.flashlight).toBe(true);
    expect(statusOf(hollow, "glare")?.amount).toBe(1);
    // Hurt it, then the light away: in the dark, after a calm while, it mends.
    applyDamage(sim, hollow.id, blow({ damage: 60, attackerId: ada.id }));
    const hurt = hollow.hp;
    hold(sim, ada.id, cmd({ aimAngle: 0 }), 4);
    expect(statusOf(hollow, "glare")).toBeUndefined();
    hold(sim, ada.id, cmd({ aimAngle: 0 }), 3);
    expect(hollow.hp).toBeGreaterThan(hurt);
  });

  test("glare slows a Hollow's run; a flare's light sears it, credited to whoever struck it", () => {
    const sim = nightSim({ survivors: 0, options: { wakeAfter: 0, timeLimit: 300 } });
    const hollow = place(sim, LANE.x, LANE.y, { team: NIGHTFALL_SIDE.Hollow, isBot: false });
    const ada = place(sim, LANE.x - 5, LANE.y - 6, { name: "Ada", isBot: false });
    runTo(sim, 40);
    const speedOver = (): number => {
      const x0 = hollow.x;
      hold(sim, hollow.id, cmd({ moveX: 1, aimAngle: 0 }), 0.5);
      return hollow.x - x0;
    };
    const free = speedOver();
    hold(sim, hollow.id, cmd({ moveX: -1, aimAngle: Math.PI }), 0.5);
    // Into a flare's light (the item's own area, struck at its feet).
    sim.dispatch({ type: "give", id: ada.id, item: "flare" });
    const before = hollow.hp;
    spawnArea(sim, AREAS.get("flare"), { x: hollow.x, y: hollow.y, owner: ada.id, team: 0, item: "flare", source: -1 });
    runFor(sim, 1);
    expect(statusOf(hollow, "searing")?.by).toBe(ada.id);
    expect(hollow.hp).toBeLessThan(before);
    expect(speedOver()).toBeLessThan(free * 0.7);
  });

  test("the Hollow make out a body the dark hides at 13 m; a soldier's eyes at the night's range", () => {
    const sim = nightSim({ survivors: 0, options: { wakeAfter: 1000, timeLimit: 60 } });
    const hollow = place(sim, STREET.x, STREET.y, { team: NIGHTFALL_SIDE.Hollow });
    // (Players: a bot carries its light on at night, thinking or not.)
    const ada = place(sim, STREET.x + 10, STREET.y, { name: "Ada", isBot: false });
    const bram = place(sim, STREET.x + 1, STREET.y + 1, { name: "Bram", isBot: false });
    runTo(sim, 30);
    const rules = sim.state.rules;
    expect(darkReachOf(rules, hollow)).toBe(13);
    expect(darkReachOf(rules, bram)).toBeLessThan(7);
    expect(ada.lit).toBe(false);
    expect(seenInDark(rules, hollow, ada, ada.x - hollow.x, ada.y - hollow.y)).toBe(true);
    expect(seenInDark(rules, bram, ada, ada.x - bram.x, ada.y - bram.y)).toBe(false);
  });
});

describe("the Hollow's body", () => {
  test("F does nothing for a Hollow, and it takes no gun up", () => {
    const sim = nightSim({ survivors: 0, options: { wakeAfter: 0 } });
    const hollow = place(sim, LANE.x, LANE.y, { team: NIGHTFALL_SIDE.Hollow, isBot: false });
    place(sim, LANE.x + 10, LANE.y, { name: "Ada" });
    runTo(sim, 1);
    hold(sim, hollow.id, cmd({ buttons: BUTTON.Flashlight }), 0.05);
    expect(hollow.flashlight).toBe(false);
    spawnDrop(sim, hollow, newItem(sim.state, "nova"), 0, { speed: 0, up: 0 }, { x: hollow.x, y: hollow.y, z: 0 });
    runFor(sim, 1);
    hold(sim, hollow.id, cmd({ buttons: BUTTON.Use }), 0.05);
    runFor(sim, 1);
    expect(hollow.items.map((i) => i.def)).toEqual([HOLLOW_CLAWS.id]);
  });

  test("one who joins once the Hollow are awake is Hollow, at the dark edge; a server seats it with them", () => {
    const sim = nightSim({ survivors: 4, options: QUICK });
    const mode = modeById("nightfall");
    expect(mode.seat?.(sim, night(sim), -1)).toBe(NIGHTFALL_SIDE.Survivors);
    runTo(sim, 3);
    expect(mode.seat?.(sim, night(sim), NIGHTFALL_SIDE.Survivors)).toBe(NIGHTFALL_SIDE.Hollow);
    const late = sim.addSoldier({ name: "Late", team: NIGHTFALL_SIDE.Survivors, isBot: true });
    expect([late.team, late.actor, late.items.map((i) => i.def)]).toEqual([NIGHTFALL_SIDE.Hollow, "hollow", [HOLLOW_CLAWS.id]]);
    expect(night(sim).turns.at(-1)).toEqual(expect.objectContaining({ id: late.id, how: "joined" }));
    runFor(sim, 0.1);
    expect(nightfallProblems(sim.state)).toEqual([]);
  });
});

describe("how a night ends", () => {
  test("dawn with one survivor alive wins for the survivors: play is held, the end is said", () => {
    const sim = nightSim({ survivors: 0, options: { ...NO_WAKE, timeLimit: 6 } });
    const ada = place(sim, LANE.x, LANE.y, { name: "Ada" });
    const bram = place(sim, LANE.x + 3, LANE.y, { name: "Bram" });
    place(sim, 6.5, 6.5, { team: NIGHTFALL_SIDE.Hollow, name: "husk" });
    runTo(sim, 3);
    applyDamage(sim, bram.id, blow({ damage: 500 }));
    const ends: string[] = [];
    sim.events.on("mode", (e) => ends.push(`${e.what}:${e.winner}`));
    sim.events.on("nightfall", (e) => ends.push(`${e.what}:${e.value}`));
    runTo(sim, 6.1);
    const st = night(sim);
    expect([st.result, st.winner, st.phase, st.dawnSurvivors]).toEqual([NIGHTFALL_RESULT.Dawn, NIGHTFALL_SIDE.Survivors, NIGHTFALL_PHASE.Over, [ada.id]]);
    expect(ends).toEqual(["dawn:1", "end:0"]);
    expect(isFrozen(sim)).toBe(true);
    expect(sim.state.env!.hour).toBeCloseTo(NIGHTFALL_OPTIONS.dawnHour, 6);
  });

  test("the last survivor's fall wins for the Hollow at once", () => {
    const sim = nightSim({ survivors: 0, options: QUICK });
    const ada = place(sim, LANE.x, LANE.y, { name: "Ada" });
    const husk = place(sim, LANE.x + 2, LANE.y, { team: NIGHTFALL_SIDE.Hollow, name: "husk" });
    runTo(sim, 3);
    applyDamage(sim, ada.id, blow({ damage: 500, attackerId: husk.id, type: "blade" }));
    runFor(sim, 0.05);
    const st = night(sim);
    expect([st.result, st.winner, st.phase]).toEqual([NIGHTFALL_RESULT.Fallen, NIGHTFALL_SIDE.Hollow, NIGHTFALL_PHASE.Over]);
    expect(nightfallProblems(sim.state)).toEqual([]);
  });

  test("after the pause the next night begins: everyone a survivor again, at dusk", () => {
    const sim = nightSim({ survivors: 4, options: { ...QUICK, timeLimit: 5, intermission: 2 } });
    runTo(sim, 5.1);
    expect(night(sim).phase).toBe(NIGHTFALL_PHASE.Over);
    runFor(sim, 2.1);
    const st = night(sim);
    expect([st.night, st.phase, st.turns, st.result]).toEqual([2, NIGHTFALL_PHASE.Evening, [], NIGHTFALL_RESULT.Playing]);
    expect(sim.state.soldiers.map((s) => [s.team, s.actor, s.alive])).toEqual(sim.state.soldiers.map(() => [NIGHTFALL_SIDE.Survivors, "soldier", true]));
    expect(sim.state.env!.hour).toBeGreaterThanOrEqual(NIGHTFALL_OPTIONS.duskHour);
    expect(sim.state.env!.hour).toBeLessThan(NIGHTFALL_OPTIONS.duskHour + 0.5);
  });
});
