/**
 * Team sight (sim/team-sight.ts): once a tick each team learns which enemies
 * it sees — any living member with the enemy on its screen, within the
 * weather's visibility, eye to eye (walls and dense smoke hide it, low cover
 * does not), or an enemy wearing a `spotted` status a member dosed — and
 * remembers where and when it last saw each one in its present life. It is
 * deterministic and changes nothing else.
 */
import { describe, expect, test } from "bun:test";
import { applyDamage } from "../src/sim/damage/damage";
import { applyStatus, BLINDED } from "../src/sim/damage/status";
import { hashValue } from "../src/sim/hash";
import { respawn } from "../src/sim/respawn";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { inView, sightingOf, SPOTTED, stepTeamSight, teamSees } from "../src/sim/team-sight";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { addAt, of, RANGE, runTicks } from "./sim-fixtures";
import { addCloud } from "./world-fixtures";
import { ARENA, PHYS } from "./sim-yards";

/** The physics yard (sim-yards.ts): crates at x 6–8, y 3–5 (0.95 m); a tall wall at x 16, y 4–9. */
const yard = (): Sim => new Sim(PHYS, { seed: 11 });
const step = (sim: Sim, ticks = 1) => runTicks(sim, ticks);
/** Move a soldier by hand (a test teleport), standing still. */
const put = (s: Soldier, x: number, y: number): void => {
  s.x = x;
  s.y = y;
  s.vx = 0;
  s.vy = 0;
};

describe("who a team sees", () => {
  test("a teammate's eyes spot an enemy for the whole team, the player's own too far to", () => {
    const sim = yard();
    const me = addAt(sim, 2.5, 11.5, { team: 0 });
    const mate = addAt(sim, 12.5, 2.5, { team: 0, name: "mate" });
    const enemy = addAt(sim, 19.5, 2.5, { team: 1, aim: Math.PI });
    const log = step(sim);
    expect(inView(sim.state, me, enemy)).toBe(false);
    expect(teamSees(sim.state, 0, enemy.id)).toBe(true);
    const seen = sightingOf(sim.state, 0, enemy.id)!;
    expect(seen).toMatchObject({ team: 0, id: enemy.id, seen: true, x: 19.5, y: 2.5, at: sim.state.time, by: mate.id, life: 0 });
    // Seeing is mutual eye to eye: the enemy sees the mate back.
    expect(teamSees(sim.state, 1, mate.id)).toBe(true);
    expect(teamSees(sim.state, 1, me.id)).toBe(false);
    expect(of(log, "sighting")).toEqual([
      expect.objectContaining({ team: 0, soldierId: enemy.id, seen: true, by: mate.id, x: 19.5, y: 2.5 }),
      expect.objectContaining({ team: 1, soldierId: mate.id, seen: true, by: enemy.id }),
    ]);
    // Nothing new next tick: no event while it goes on seeing.
    expect(of(step(sim), "sighting")).toEqual([]);
    expect(teamSees(sim.state, 0, enemy.id)).toBe(true);
  });

  test("a wall between hides it; low cover does not (eye to eye over the crates)", () => {
    const sim = yard();
    const mate = addAt(sim, 12.5, 6.5, { team: 0 });
    const walled = addAt(sim, 19.5, 6.5, { team: 1, aim: Math.PI });
    const low = addAt(sim, 4.5, 4.5, { team: 0 });
    const over = addAt(sim, 10.5, 4.5, { team: 1, aim: Math.PI });
    step(sim);
    // On screen, but the tall wall (x 16) is in the way.
    expect(inView(sim.state, mate, walled)).toBe(true);
    expect(teamSees(sim.state, 0, walled.id)).toBe(false);
    expect(sightingOf(sim.state, 0, walled.id)).toBeUndefined();
    // Over the 0.95 m crates at x 6–8, eye to eye.
    expect(teamSees(sim.state, 0, over.id)).toBe(true);
    expect(teamSees(sim.state, 1, low.id)).toBe(true);
  });

  test("dense smoke between hides it; once the cloud is gone it is seen", () => {
    const sim = yard();
    addAt(sim, 12.5, 2.5, { team: 0 });
    const enemy = addAt(sim, 20.5, 2.5, { team: 1, aim: Math.PI });
    const cloud = addCloud(sim, { x: 16.5, y: 2.5, age: 5, duration: 16.25, radius: 3.5 });
    step(sim);
    expect(teamSees(sim.state, 0, enemy.id)).toBe(false);
    sim.world.remove(cloud, "removed");
    step(sim);
    expect(teamSees(sim.state, 0, enemy.id)).toBe(true);
  });

  test("only what is on a member's screen: each side by its own view (leaned along its aim)", () => {
    const sim = new Sim(RANGE, { seed: 3 });
    // A aims east far off (its view leans 5 m that way); B, 16 m east, aims east too: A has B on screen, B not A.
    const a = addAt(sim, 3.5, 4.5, { team: 0 });
    const b = addAt(sim, 19.5, 4.5, { team: 1 });
    const far = addAt(sim, 30.5, 4.5, { team: 1 });
    runTicks(sim, 1, () => new Map([[a.id, { moveX: 0, moveY: 0, aimAngle: 0, aimDist: 30, buttons: 0, slot: -1 }], [b.id, { moveX: 0, moveY: 0, aimAngle: 0, aimDist: 30, buttons: 0, slot: -1 }]]));
    expect(teamSees(sim.state, 0, b.id)).toBe(true);
    expect(teamSees(sim.state, 1, a.id)).toBe(false);
    // 27 m off: in the open, in line of sight, but off everyone's screen.
    expect(teamSees(sim.state, 0, far.id)).toBe(false);
  });

  test("the weather's visibility and a whiteout: a blinded member spots nothing", () => {
    const sim = yard();
    const mate = addAt(sim, 12.5, 2.5, { team: 0 });
    const enemy = addAt(sim, 19.5, 2.5, { team: 1, aim: Math.PI });
    sim.dispatch({ type: "setRules", rules: { visibility: 6 } });
    step(sim);
    expect(teamSees(sim.state, 0, enemy.id)).toBe(false);
    sim.dispatch({ type: "setRules", rules: { visibility: 1000 } });
    applyStatus(sim, mate, BLINDED, 0.6, { source: "flash", by: -1, hold: 1 });
    step(sim);
    expect(teamSees(sim.state, 0, enemy.id)).toBe(false);
    // The enemy was not blinded: it sees the mate.
    expect(teamSees(sim.state, 1, mate.id)).toBe(true);
  });

  test("the dead neither see nor are seen", () => {
    const sim = yard();
    const mate = addAt(sim, 12.5, 2.5, { team: 0 });
    const enemy = addAt(sim, 19.5, 2.5, { team: 1, aim: Math.PI });
    mate.alive = false;
    step(sim);
    expect(teamSees(sim.state, 0, enemy.id)).toBe(false);
    mate.alive = true;
    enemy.alive = false;
    step(sim);
    expect(teamSees(sim.state, 0, enemy.id)).toBe(false);
  });

  test("a spotted status a member dosed shows the bearer to that team (through a wall) while it lasts", () => {
    const sim = yard();
    const mate = addAt(sim, 12.5, 6.5, { team: 0 });
    const enemy = addAt(sim, 19.5, 6.5, { team: 1, aim: Math.PI });
    applyStatus(sim, enemy, SPOTTED, 1, { source: "drone", by: mate.id, hold: 0.5 });
    step(sim);
    expect(sightingOf(sim.state, 0, enemy.id)).toMatchObject({ seen: true, by: mate.id, x: 19.5, y: 6.5 });
    // A dose credited to its own team (or to nobody) spots nothing for anyone.
    const other = addAt(sim, 20.5, 8.5, { team: 1 });
    applyStatus(sim, other, SPOTTED, 1, { source: "flare", by: enemy.id, hold: 0.5 });
    step(sim, Math.ceil(0.5 / TICK_DT) + 2);
    expect(teamSees(sim.state, 0, enemy.id)).toBe(false);
    expect(sightingOf(sim.state, 0, other.id)).toBeUndefined();
  });
});

describe("where and when it was last seen", () => {
  test("losing sight keeps the last place and time and says so; the time since grows tick by tick", () => {
    const sim = yard();
    addAt(sim, 12.5, 2.5, { team: 0 });
    const enemy = addAt(sim, 19.5, 2.5, { team: 1, aim: Math.PI });
    step(sim, 3);
    const when = sim.state.time;
    put(enemy, 19.5, 6.5);
    const log = step(sim);
    const r = sightingOf(sim.state, 0, enemy.id)!;
    expect(r).toMatchObject({ seen: false, x: 19.5, y: 2.5, at: when });
    // Mutual: each side lost the other.
    expect(of(log, "sighting").filter((e) => e.team === 0)).toEqual([expect.objectContaining({ team: 0, soldierId: enemy.id, seen: false, x: 19.5, y: 2.5 })]);
    step(sim, 63);
    expect(sim.state.time - sightingOf(sim.state, 0, enemy.id)!.at).toBeCloseTo(1, 9);
    // Seen again: where it is now.
    put(enemy, 20.5, 1.5);
    step(sim);
    expect(sightingOf(sim.state, 0, enemy.id)).toMatchObject({ seen: true, x: 20.5, y: 1.5, at: sim.state.time });
  });

  test("dying ends the sighting (kept, unseen); a respawn is a new body the team has not seen", () => {
    const sim = yard();
    addAt(sim, 12.5, 2.5, { team: 0 });
    const enemy = addAt(sim, 19.5, 2.5, { team: 1, aim: Math.PI });
    step(sim);
    applyDamage(sim, enemy.id, blow({ damage: 500 }));
    const died = step(sim);
    expect(enemy.alive).toBe(false);
    expect(sightingOf(sim.state, 0, enemy.id)).toMatchObject({ seen: false, life: 0 });
    expect(of(died, "sighting").filter((e) => e.soldierId === enemy.id)).toEqual([expect.objectContaining({ team: 0, seen: false })]);
    // Back at its spawn (B, behind the wall from the mate): the old record is gone, and it is not seen there.
    respawn(sim, enemy);
    step(sim);
    expect(enemy.alive).toBe(true);
    expect(sightingOf(sim.state, 0, enemy.id)).toBeUndefined();
    // Seen in its new life: a fresh record.
    put(enemy, 19.5, 2.5);
    step(sim);
    expect(sightingOf(sim.state, 0, enemy.id)).toMatchObject({ seen: true, life: 1 });
  });

  test("a soldier who leaves is forgotten; a reset forgets everything", () => {
    const sim = yard();
    const mate = addAt(sim, 12.5, 2.5, { team: 0 });
    const enemy = addAt(sim, 19.5, 2.5, { team: 1, aim: Math.PI });
    step(sim);
    expect(sim.state.sightings).toHaveLength(2);
    sim.removeSoldier(enemy.id);
    step(sim);
    // What team 1 knew of the mate stays (unseen now: nobody of it is left to look).
    expect(sim.state.sightings).toEqual([expect.objectContaining({ team: 1, id: mate.id, seen: false })]);
    addAt(sim, 19.5, 2.5, { team: 1, aim: Math.PI });
    step(sim);
    expect(sim.state.sightings.length).toBeGreaterThan(0);
    sim.reset();
    expect(sim.state.sightings).toEqual([]);
  });

  test("records stay sorted by team, then id", () => {
    const sim = yard();
    for (let i = 0; i < 4; i++) addAt(sim, 11.5 + i, 1.5, { team: 0 });
    for (let i = 0; i < 4; i++) addAt(sim, 18.5 - i, 2.5, { team: 1, aim: Math.PI });
    step(sim);
    const keys = sim.state.sightings.map((r) => [r.team, r.id]);
    expect(keys).toEqual([...keys].sort((p, q) => p[0]! - q[0]! || p[1]! - q[1]!));
    // One record per team and enemy: each side sees all four of the other.
    expect(keys).toHaveLength(8);
  });
});

describe("deterministic, and it changes nothing else", () => {
  /** Eight bots fighting in the arena, AI on, for `seconds`: their sightings, the events, and the hash every second. */
  function arena(seconds: number) {
    const sim = new Sim(ARENA, { seed: 0x5e7 });
    for (let i = 0; i < 4; i++) {
      sim.addSoldier({ name: `a${i}`, team: 0, isBot: true });
      sim.addSoldier({ name: `b${i}`, team: 1, isBot: true });
    }
    const hashes: number[] = [];
    const events: string[] = [];
    for (let t = 1; t <= seconds * 64; t++) {
      sim.step(new Map());
      for (const e of sim.log) if (e.type === "sighting") events.push(JSON.stringify(e));
      if (t % 64 === 0) hashes.push(sim.stateHash());
    }
    return { sim, hashes, events };
  }

  test("the same fight twice: the same sightings, events and hashes; the state stays plain data", () => {
    const a = arena(12);
    const b = arena(12);
    expect(a.events.length).toBeGreaterThan(4);
    expect(a.events).toEqual(b.events);
    expect(a.hashes).toEqual(b.hashes);
    expect(a.sim.state.sightings).toEqual(b.sim.state.sightings);
    expect(hashValue(JSON.parse(JSON.stringify(a.sim.state)))).toBe(a.sim.stateHash());
  });

  test("a tick of team sight draws no randomness and writes nothing but the sightings", () => {
    const { sim } = arena(3);
    const before = JSON.parse(JSON.stringify(sim.state));
    stepTeamSight(sim);
    const after = JSON.parse(JSON.stringify(sim.state));
    delete before.sightings;
    delete after.sightings;
    expect(after).toEqual(before);
  });
});
