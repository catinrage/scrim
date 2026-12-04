/**
 * The thief's own noise (docs/plan M14 "HUD": "the ring you make … drawn in the world at its true reach"): its
 * outline asked of the hearing rule, each way (client/noise-reach.ts) — a circle in the open, held back by a wall —,
 * the ring it is drawn as (client/systems/own-noise.ts), and which of the local player's sounds ring, in which modes
 * (ui/ui-events.ts: its loud steps and its `noise` events where the mode's HUD asks for it; nothing new elsewhere).
 */
import { describe, expect, test } from "bun:test";
import { reachOutline } from "../src/client/noise-reach";
import { GLOW_KIND, Particles } from "../src/client/particles";
import { OWN_RING, ownRingAlpha, ownRingLife, OwnNoiseRings } from "../src/client/systems/own-noise";
import { mapById } from "../src/maps";
import { BUTTON } from "../src/sim/command";
import { reportSight } from "../src/sim/heist/alarm";
import { HEIST_SIDE } from "../src/sim/heist/types";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { makeNoise } from "../src/sim/noise";
import { HEARING, SOUNDS } from "../src/sim/perception/hearing";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { OWN_STEP_EVERY, UiEvents, type Listener } from "../src/ui/ui-events";
import { addAt, cmd, runTicks } from "./sim-fixtures";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** An open yard, 30 × 23 m, with a plaster wall three tiles long east of its middle (x 14, y 10–12). */
const YARD: MapDef = {
  id: "test-noise-yard",
  name: "Noise yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H............................H",
    "H.A........................B.H",
    "H............................H",
    "H............................H",
    "H............................H",
    "H............................H",
    "H............................H",
    "H............................H",
    "H............................H",
    "H.............W..............H",
    "H.............W..............H",
    "H.............W..............H",
    "H............................H",
    "H............................H",
    "H............................H",
    "H............................H",
    "H............................H",
    "H............................H",
    "H............................H",
    "H............................H",
    "H............................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
  legend: { W: { tile: { solid: "wall", wall: "plaster" } } },
};
const YARD_MAP = parseMap(YARD);
const yardSim = (rules = {}): Sim => new Sim(YARD_MAP, { seed: 2, rules: { botsAi: false, ...rules } });

describe("how far a sound carries, each way", () => {
  test("in the open it is a circle at the sound's reach; rain and wind shorten a footstep's", () => {
    const sim = yardSim();
    const radii = new Float32Array(24);
    // West of the wall, with open ground all round within four metres.
    const reach = reachOutline(sim, { x: 6.5, y: 5.5, reach: 4 }, radii);
    expect(reach).toBeCloseTo(4, 1);
    for (const r of radii) expect(r).toBeCloseTo(4, 1);
    const wet = yardSim({ stepHearing: 0.5 });
    const step = { x: 6.5, y: 5.5, reach: 4, masked: true };
    expect(reachOutline(wet, step, radii)).toBeCloseTo(2, 1);
    // A noise that says its own reach is not the weather's to mask.
    expect(reachOutline(wet, { x: 6.5, y: 5.5, reach: 4 }, radii)).toBeCloseTo(4, 1);
    expect(reachOutline(sim, { x: 6.5, y: 5.5, reach: 0 }, radii)).toBe(0);
  });

  test("a wall holds it back: behind it the outline falls short, never under the rule's least; round it, it is whole", () => {
    const sim = yardSim();
    const radii = new Float32Array(72);
    const sound = { x: 11.5, y: 11.5, reach: 8 };
    reachOutline(sim, sound, radii);
    // East, through a metre of plaster three metres off: cut; west, in the open: whole.
    const east = radii[0]!;
    const west = radii[36]!;
    expect(west).toBeCloseTo(8, 1);
    expect(east).toBeLessThan(8 * 0.7);
    expect(east).toBeGreaterThanOrEqual(8 * HEARING.least - 0.05);
    // Past the wall's ends (north-east and south-east, steeply) it is whole again.
    expect(radii[12]!).toBeCloseTo(8, 0);
    expect(radii[60]!).toBeCloseTo(8, 0);
  });
});

describe("the ring a noise is drawn as", () => {
  test("it runs out, flares as it arrives, rests and fades; then it is gone", () => {
    const reach = 9;
    const out = reach / OWN_RING.speed;
    expect(ownRingAlpha(-0.1, reach)).toBe(0);
    expect(ownRingAlpha(out * 0.5, reach)).toBeCloseTo(OWN_RING.out, 9);
    expect(ownRingAlpha(out + 1e-6, reach)).toBeCloseTo(OWN_RING.arrive, 3);
    expect(ownRingAlpha(out + OWN_RING.rest, reach)).toBeCloseTo(OWN_RING.held, 6);
    expect(ownRingAlpha(ownRingLife(reach), reach)).toBe(0);
    // Brightest as it arrives: the eye keeps the reach.
    expect(OWN_RING.arrive).toBeGreaterThan(OWN_RING.held);
    expect(OWN_RING.held).toBeGreaterThan(OWN_RING.out);
    // Short-lived: a runner's rings do not pile up.
    expect(ownRingLife(SOUNDS.step.reach)).toBeLessThan(1);
  });

  test("a ring is its outline in thin streaks on the floor, left open where a wall's shadow begins; it is let go when it has faded", () => {
    const sim = yardSim();
    const rings = new OwnNoiseRings();
    const glow = new Particles(64);
    expect(rings.take(sim, [{ x: 11.5, y: 11.5, reach: 8 }])).toBe(1);
    expect(rings.count).toBe(1);
    // Half way out: a circle (nothing reached yet stops it): a streak a direction.
    rings.update(2 / OWN_RING.speed);
    rings.draw(glow);
    let batch = glow.batch();
    expect(batch.count).toBe(OWN_RING.rays);
    expect(batch.data[11]).toBe(GLOW_KIND.Streak);
    expect(batch.data[2]).toBeCloseTo(OWN_RING.z, 6);
    // At its reach: the wall's shadow has an edge each side — no streak across the two steps in the reach.
    rings.update(8 / OWN_RING.speed);
    rings.draw(glow);
    batch = glow.batch();
    expect(batch.count).toBeLessThan(OWN_RING.rays);
    expect(batch.count).toBeGreaterThanOrEqual(OWN_RING.rays - 6);
    // Faded: gone, and nothing more is drawn.
    rings.update(ownRingLife(8));
    expect(rings.count).toBe(0);
    rings.draw(glow);
    expect(glow.batch().count).toBe(0);
    // A sound nobody could hear makes no ring; a restart takes them all.
    expect(rings.take(sim, [{ x: 11.5, y: 11.5, reach: 0 }])).toBe(0);
    rings.take(sim, [{ x: 5.5, y: 5.5, reach: 4 }, { x: 6.5, y: 5.5, reach: 4 }]);
    rings.clear();
    expect(rings.count).toBe(0);
  });

  test("no more than a few at once: the oldest goes first", () => {
    const sim = yardSim();
    const rings = new OwnNoiseRings();
    for (let i = 0; i < OWN_RING.most + 3; i++) rings.take(sim, [{ x: 5.5 + i * 0.1, y: 5.5, reach: 3 }]);
    expect(rings.count).toBe(OWN_RING.most);
  });
});

describe("which of the local player's sounds ring", () => {
  function listener(_sim: Sim, me: Soldier, ownNoise: boolean | undefined): Listener {
    return { localId: me.id, soundPings: true, ear: () => ({ x: me.x, y: me.y }), canSee: () => true, canSeeSoldier: () => true, ...(ownNoise === undefined ? {} : { ownNoise }) };
  }
  const run = (sim: Sim, me: Soldier, seconds: number, buttons = 0): void => void runTicks(sim, ticks(seconds), () => new Map([[me.id, cmd({ moveX: 1, buttons })]]));

  test("in a mode that draws it: a ring a stride while he runs, at a step's reach, the weather's to mask; walking and creeping, none", () => {
    const sim = yardSim();
    const me = addAt(sim, 3.5, 2.5, { name: "Thief" });
    const ui = new UiEvents(sim, listener(sim, me, true));
    let steps = 0;
    sim.events.on("step", (e) => void (steps += e.loud && e.soldierId === me.id ? 1 : 0));
    run(sim, me, 2);
    expect(steps).toBeGreaterThan(3);
    expect(ui.newOwn.length).toBe(Math.ceil(steps / OWN_STEP_EVERY));
    expect(ui.counts.own).toBe(ui.newOwn.length);
    for (const s of ui.newOwn) expect(s).toMatchObject({ reach: SOUNDS.step.reach, masked: true });
    // His own steps are never pings (the radar's, the plain rings').
    expect(ui.pings).toEqual([]);
    ui.newOwn.length = 0;
    run(sim, me, 2, BUTTON.Walk);
    run(sim, me, 2, BUTTON.Crouch);
    expect(ui.newOwn).toEqual([]);
  });

  test("his own noise — a door, a thrown thing — is a ring the hearing rule shapes there; in other modes it is the plain ring it was, and his steps ring nothing", () => {
    const sim = yardSim();
    const me = addAt(sim, 3.5, 2.5, { name: "Thief" });
    const own = new UiEvents(sim, listener(sim, me, true));
    const plain = new UiEvents(sim, listener(sim, me, undefined));
    makeNoise(sim, { x: 6.5, y: 2.5, reach: 12, by: me.id, source: "noise-maker", sourceId: 41 });
    expect(own.newOwn).toEqual([{ x: 6.5, y: 2.5, reach: 12 }]);
    expect(own.newPings).toEqual([]);
    expect(plain.newOwn).toEqual([]);
    expect(plain.newPings.map((p) => [p.kind, p.reach])).toEqual([["noise", 12]]);
    // The same thing again at once rings again only when it is wider (a lock giving, then the door).
    makeNoise(sim, { x: 6.5, y: 2.5, reach: 8, by: me.id, source: "noise-maker", sourceId: 41 });
    expect(own.newOwn.length).toBe(1);
    makeNoise(sim, { x: 6.5, y: 2.5, reach: 15, by: me.id, source: "noise-maker", sourceId: 41 });
    expect(own.newOwn.map((s) => s.reach)).toEqual([12, 15]);
    // Someone else's noise is the plain ring in both.
    own.newPings.length = 0;
    makeNoise(sim, { x: 6.5, y: 2.5, reach: 12, by: -1, source: "wooden-door", sourceId: 50 });
    expect(own.newPings.map((p) => p.kind)).toEqual(["noise"]);
    expect(own.newOwn.length).toBe(2);
    // Running, in a mode that does not draw it: nothing.
    run(sim, me, 1.5);
    expect(plain.newOwn).toEqual([]);
    expect(plain.pings.filter((p) => p.kind === "step")).toEqual([]);
    // With sound pings off (the match's rule) nothing rings at all.
    const off = new UiEvents(sim, { ...listener(sim, me, true), soundPings: false });
    run(sim, me, 1.5);
    makeNoise(sim, { x: 6.5, y: 2.5, reach: 12, by: me.id, source: "noise-maker", sourceId: 41 });
    expect(off.newOwn).toEqual([]);
  });

  test("a raised alarm changes nothing of it", () => {
    const sim = new Sim(parseMap(mapById("test-heist")), { seed: 4, mode: "heist", modeOptions: { guardsAi: 0 } });
    const thief = sim.addSoldier({ name: "Thief", team: HEIST_SIDE.Thieves });
    const yard = sim.addSoldier({ name: "Mason", team: HEIST_SIDE.Guards, isBot: true });
    runTicks(sim, 1);
    reportSight(sim, yard.id, thief.id);
    const ui = new UiEvents(sim, listener(sim, thief, true));
    makeNoise(sim, { x: thief.x, y: thief.y, reach: 7, by: thief.id, source: "safe", sourceId: 9 });
    expect(ui.newOwn.length).toBe(1);
  });
});
