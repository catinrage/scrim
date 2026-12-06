/**
 * The Tesla Coil (content/buildings/sentry-coil.ts; sim/items/beam.ts a bolt; sim/damage/chain.ts): a bolt for the
 * nearest enemy within its reach — the taser's shock and stun —, the arcs that chain on from it, how far wet ground
 * carries both, what hides nobody from it and what does.
 */
import { describe, expect, test } from "bun:test";
import type { SentryState } from "../src/sim/build/sentry-brain";
import { SENTRY, type EyeSense, type SentryWork } from "../src/sim/build/sentry-types";
import type { BuildingEntity } from "../src/sim/build/types";
import { COIL_BOLT, COIL_CHAIN, TESLA_COIL } from "../src/sim/content/buildings/sentry-coil";
import { STORM_CHAIN } from "../src/sim/content/arcana/elements";
import { STUNNED } from "../src/sim/damage/status";
import type { BeamAction } from "../src/sim/items/types";
import type { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { buildSim, putUp, ticks } from "./build-fixtures";
import { addAt, of, runTicks, type Logged } from "./sim-fixtures";
import { addCloud } from "./world-fixtures";

const WORK = TESLA_COIL.works[0] as SentryWork;
const EYE = WORK.sense as EyeSense;
const BOLT = COIL_BOLT.fire as BeamAction;
const CHARGE = 1 / COIL_BOLT.ammo!.regen! + 60 / BOLT.trigger.rpm;
const AT = { x: 14.5, y: 14.5 } as const;
const brain = (e: BuildingEntity): SentryState => e.work[0] as SentryState;
const boltsOf = (log: readonly Logged[], e: BuildingEntity) => of(log, "beam").filter((b) => b.mountId === e.id);
const stuns = (log: readonly Logged[], id: number) => of(log, "status").filter((s) => s.status === STUNNED && s.targetId === id);

/** A coil of team 0's at (14.5, 14.5), its owner out of its way. */
function scene(rules: Parameters<typeof buildSim>[0] = {}) {
  const sim = buildSim(rules);
  const owner = addAt(sim, 4.5, 21.5, { team: 0 });
  putUp(sim, "generator", owner, AT.x - 4, AT.y);
  const coil = putUp(sim, "tesla-coil", owner, AT.x, AT.y);
  return { sim, owner, coil };
}
const foeAt = (sim: Sim, dx: number, dy = 0) => addAt(sim, AT.x + dx, AT.y + dy, { team: 1 });

describe("the Tesla Coil stands charged", () => {
  test("its record: one charge on a mount, at rest; its chain is the Stormcaller's", () => {
    const { coil } = scene();
    expect(coil.mounts).toHaveLength(1);
    expect(coil.mounts[0]!.item).toMatchObject({ def: "coil-bolt", mag: 1 });
    expect(brain(coil)).toMatchObject({ mode: SENTRY.rest, target: -1 });
    expect(COIL_CHAIN).toEqual(STORM_CHAIN);
    expect(BOLT).toMatchObject({ kind: "beam", damageType: "shock", pulse: TICK_DT, stun: 1.2 });
    expect(CHARGE).toBeCloseTo(2.5, 9);
    expect(BOLT.range).toBeCloseTo(EYE.range * EYE.wet!, 9);
    expect(TESLA_COIL.power?.needs).toBe(true);
  });
});

describe("its bolt", () => {
  test("strikes the nearest enemy within 6 m: the taser's shock and stun, its owner's", () => {
    const { sim, owner, coil } = scene();
    const far = foeAt(sim, 0, 5.2);
    const near = foeAt(sim, 3.5);
    const log = runTicks(sim, ticks(1));
    const [bolt] = boltsOf(log, coil);
    expect(bolt).toMatchObject({ soldierId: owner.id, item: "coil-bolt", targetId: near.id, end: "body", pulse: true, hop: 0 });
    // From its top down to the body's chest.
    expect(bolt!.z0).toBe(WORK.mount.at.z);
    expect(bolt!.z1).toBeLessThan(1.5);
    expect(Math.abs(bolt!.at - ticks(WORK.react))).toBeLessThanOrEqual(2);
    const hit = of(log, "hit").find((h) => h.targetId === near.id)!;
    expect(hit).toMatchObject({ attackerId: owner.id, source: "coil-bolt", damage: BOLT.damage, damageType: "shock" });
    expect(stuns(log, near.id)).toHaveLength(1);
    expect(near.hp).toBe(100 - BOLT.damage);
    // The other stood out of its chain's reach of the first: untouched by this bolt.
    expect(far.hp).toBe(100);
    expect(of(log, "arc")).toHaveLength(0);
  });

  test("reaches nobody further off than its reach on dry ground", () => {
    const { sim, coil } = scene();
    const foe = foeAt(sim, EYE.range + 0.8);
    const log = runTicks(sim, ticks(4));
    expect(boltsOf(log, coil)).toHaveLength(0);
    expect(foe.hp).toBe(100);
    expect(brain(coil)).toMatchObject({ mode: SENTRY.rest, target: -1 });
  });

  test("takes its whole charge: the next gathers in 2.5 s, and whoever was stunned is numb to it", () => {
    const { sim, coil } = scene();
    const foe = foeAt(sim, 3.5);
    foe.hp = 1000;
    const log = runTicks(sim, ticks(6));
    const bolts = boltsOf(log, coil);
    expect(bolts).toHaveLength(3);
    expect(Math.abs(bolts[1]!.at - bolts[0]!.at - ticks(CHARGE))).toBeLessThanOrEqual(1);
    expect(bolts[2]!.at - bolts[1]!.at).toBe(bolts[1]!.at - bolts[0]!.at);
    // Stunned by the first; numb to the second (2.5 s on: 1.2 s of stun, then 2.5 s numb); stunned again by the third.
    expect(stuns(log, foe.id).map((s) => s.at)).toEqual([bolts[0]!.at, bolts[2]!.at]);
    expect(of(log, "hit").filter((h) => h.targetId === foe.id)).toHaveLength(3);
    // It never says it is empty: it only gathers.
    expect(of(log, "building").filter((b) => b.what === "empty" || b.what === "loaded")).toHaveLength(0);
    expect(of(log, "dryfire")).toHaveLength(0);
  });
});

describe("its chain", () => {
  test("arcs on from body to body within 4 m of the last, three times, each 60 % of the one before", () => {
    const { sim, owner, coil } = scene();
    // A file of five, 3 m apart, walking away from it: the first in its reach, the rest only in the chain's.
    const file = [3.5, 6.5, 9.5, 12.5, 15.5].map((dx) => foeAt(sim, dx));
    const log = runTicks(sim, ticks(1));
    expect(boltsOf(log, coil)).toHaveLength(1);
    expect(boltsOf(log, coil)[0]!.targetId).toBe(file[0]!.id);
    const arcs = of(log, "arc");
    expect(arcs.map((a) => [a.fromId, a.targetId, a.jump, a.damage])).toEqual([
      [file[0]!.id, file[1]!.id, 1, 10],
      [file[1]!.id, file[2]!.id, 2, 6],
      [file[2]!.id, file[3]!.id, 3, 4],
    ]);
    for (const a of arcs) expect(a).toMatchObject({ soldierId: owner.id, item: "coil-bolt", hold: COIL_CHAIN.stun, blocked: false });
    expect(file.map((s) => s.hp)).toEqual([84, 90, 94, 96, 100]);
    for (const s of file.slice(0, 4)) expect(stuns(log, s.id)).toHaveLength(1);
    // What it did is the building's: a bot it hurt would shoot back at it.
    for (const h of of(log, "hit")) expect(h).toMatchObject({ attackerId: owner.id, source: "coil-bolt" });
  });

  test("never to one further than 4 m from the last on dry ground, nor through a wall", () => {
    const { sim } = scene();
    const first = foeAt(sim, 3.5);
    const far = foeAt(sim, 3.5 + 5.2);
    const log = runTicks(sim, ticks(1));
    expect(first.hp).toBeLessThan(100);
    expect(of(log, "arc")).toHaveLength(0);
    expect(far.hp).toBe(100);
    // The yard's wall (x 24, y 3–10): one each side of it, 2 m apart.
    const walled = buildSim();
    const owner = addAt(walled, 4.5, 21.5, { team: 0 });
    putUp(walled, "generator", owner, 15.5, 6.5);
    putUp(walled, "tesla-coil", owner, 19.5, 6.5);
    const seen = addAt(walled, 23.3, 6.5, { team: 1 });
    const hidden = addAt(walled, 25.7, 6.5, { team: 1 });
    const log2 = runTicks(walled, ticks(1));
    expect(seen.hp).toBeLessThan(100);
    expect(of(log2, "arc")).toHaveLength(0);
    expect(hidden.hp).toBe(100);
  });
});

describe("wet ground carries it further", () => {
  test("its bolt: an enemy 9 m off is out of its reach dry, and in it in the rain", () => {
    for (const [rain, struck] of [[0, false], [1, true]] as const) {
      const { sim, coil } = scene({ rules: { rain } });
      const foe = foeAt(sim, 9);
      const log = runTicks(sim, ticks(1.5));
      expect({ rain, bolts: boltsOf(log, coil).length > 0, hurt: foe.hp < 100 }).toEqual({ rain, bolts: struck, hurt: struck });
    }
  });

  test("its reach is what the ground between them carries: half wet, half way", () => {
    const { sim, coil } = scene({ rules: { rain: 0.5 } });
    // Dry 6 m, wet through 10.5 m: half wet, 8.25 m to the body's edge.
    const out = foeAt(sim, 9.2);
    const inside = foeAt(sim, 0, 8.2);
    const log = runTicks(sim, ticks(1.5));
    expect(boltsOf(log, coil).map((b) => b.targetId)).toEqual([inside.id]);
    expect(out.hp).toBe(100);
  });

  test("its arcs: two bodies 6 m apart are chained in the rain, and not on dry ground", () => {
    for (const [rain, arcs] of [[0, 0], [1, 1]] as const) {
      const { sim } = scene({ rules: { rain } });
      foeAt(sim, 3.5);
      const second = foeAt(sim, 3.5 + 6.4);
      const log = runTicks(sim, ticks(1));
      expect({ rain, arcs: of(log, "arc").length }).toEqual({ rain, arcs });
      expect(of(log, "arc").every((a) => a.wet === 1)).toBe(true);
      expect(second.hp < 100).toBe(arcs > 0);
    }
  });

  test("no rain falls under a roof: a coil and an enemy under one are on dry ground", () => {
    const sim = buildSim({ rules: { rain: 1 } });
    const owner = addAt(sim, 30.5, 21.5, { team: 0 });
    // The yard's roofed strip (x 4–11, y 16–19).
    putUp(sim, "generator", owner, 5.5, 14.5);
    const coil = putUp(sim, "tesla-coil", owner, 5.5, 17.5);
    const foe = addAt(sim, 5.5 + 4.5, 17.5, { team: 1 });
    const out = addAt(sim, 5.5 + 3, 17.5 - 6.5, { team: 1 });
    const log = runTicks(sim, ticks(1.5));
    // Within 6 m under the roof: struck. 7 m off across ground that is dry at its own end: not.
    expect(boltsOf(log, coil).map((b) => b.targetId)).toEqual([foe.id]);
    expect(out.hp).toBe(100);
  });
});

describe("what hides from it", () => {
  test("neither smoke nor the dark: it has no eyes to blind", () => {
    const { sim, coil } = scene({ rules: { gloom: 1 } });
    const foe = foeAt(sim, 4);
    // A cloud swollen between them, by a dark night.
    addCloud(sim, { x: AT.x + 2, y: AT.y, age: 5 });
    const log = runTicks(sim, ticks(1.5));
    expect(boltsOf(log, coil).length).toBeGreaterThan(0);
    expect(foe.hp).toBeLessThan(100);
  });

  test("a wall does; its own side and its owner are never struck", () => {
    const sim = buildSim();
    const owner = addAt(sim, 18.5, 5.5, { team: 0 });
    putUp(sim, "generator", owner, 17.5, 6.5);
    const coil = putUp(sim, "tesla-coil", owner, 21.5, 6.5);
    const friend = addAt(sim, 20.5, 8.5, { team: 0 });
    // An enemy 4 m off, behind the yard's wall (x 24).
    const foe = addAt(sim, 25.5, 6.5, { team: 1 });
    const log = runTicks(sim, ticks(3));
    expect(boltsOf(log, coil)).toHaveLength(0);
    expect([owner.hp, friend.hp, foe.hp]).toEqual([100, 100, 100]);
    expect(brain(coil).target).toBe(-1);
  });
});

describe("bots take it for a threat", () => {
  test("a bot its bolt stuns holds it against the coil, and shoots it once it is on its feet", () => {
    const { sim, coil } = scene();
    const b = addAt(sim, AT.x + 4.5, AT.y, { team: 1, isBot: true, primary: "carbine", aim: Math.PI });
    b.hp = 5000;
    const log = runTicks(sim, ticks(6));
    expect(of(log, "hit").some((h) => h.targetId === b.id && h.source === "coil-bolt")).toBe(true);
    expect(of(log, "buildingHit").filter((h) => h.entityId === coil.id && h.attackerId === b.id).length).toBeGreaterThan(0);
    expect(coil.hp).toBeLessThan(TESLA_COIL.hp);
  });
});
