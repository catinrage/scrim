/**
 * An HE blast's bang numbs the ears (the user: "when an explosion happens
 * near the character, the sound becomes numb for a short duration, like in
 * real life"): `deafened` by distance — whole within 3 m, fading out by
 * 14 m — whichever way one faces, half through a wall; thrower, teammates
 * and bots alike (sim/projectiles/bang.ts, sim/projectiles/blast.ts HE.bang). It holds, then fades
 * to nothing in a few seconds, and a deafened bot hears less far meanwhile.
 */
import { describe, expect, test } from "bun:test";
import { STATUSES } from "../src/sim/content";
import { bangAt } from "../src/sim/projectiles/bang";
import { HE_BLAST as HE } from "../src/sim/content/projectiles";
import { BUTTON } from "../src/sim/command";
import { deafness, DEAFENED, statusMod } from "../src/sim/damage/status";
import { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, of, runTicks } from "./sim-fixtures";
import { ARENA, PHYS } from "./sim-yards";
import { addGrenade } from "./world-fixtures";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const DEAF = STATUSES.get(DEAFENED);

describe("the HE's bang, by distance", () => {
  test("whole within 3 m, about half at 8.5 m, nothing from 14 m; through a wall, half", () => {
    const bang = HE.bang;
    for (const d of [0, 1, 2, 3]) expect(bangAt(bang, d, false)).toBe(1);
    expect(bangAt(bang, 8.5, false)).toBeCloseTo(0.5, 9);
    expect(bangAt(bang, 12, false)).toBeGreaterThan(0);
    expect(bangAt(bang, 12, false)).toBeLessThan(0.1);
    expect(bangAt(bang, 14, false)).toBe(0);
    for (const d of [1, 3, 6, 10]) expect(bangAt(bang, d, true)).toBeCloseTo(bangAt(bang, d, false) * 0.5, 12);
    // Stronger than the flashbang's up close, and it fades out sooner.
    let last = 2;
    for (let d = 0; d <= 15; d += 0.5) {
      expect(bangAt(bang, d, false)).toBeLessThanOrEqual(last);
      last = bangAt(bang, d, false);
    }
  });
});

describe("in the sim", () => {
  /** The physics yard (a tall wall at x 16, y 4–9), god mode so the close ones live; an HE going off at once at (x, y). */
  function blast(x: number, y: number, owner = -1) {
    const sim = new Sim(PHYS, { seed: 21, rules: { godMode: true } });
    return { sim, go: () => (addGrenade(sim, "he", x, y, { owner, fuse: TICK_DT / 2, resting: true }), runTicks(sim, 1)) };
  }

  test("everyone near is deafened by distance, whichever way they face — the thrower and his team too", () => {
    const { sim, go } = blast(12.5, 6.5);
    const thrower = addAt(sim, 10.5, 6.5, { team: 0, aim: Math.PI });
    const mate = addAt(sim, 12.5, 1.5, { team: 0, aim: 0 });
    const enemy = addAt(sim, 5.5, 6.5, { team: 1, aim: Math.PI });
    const far = addAt(sim, 1.5, 12.5, { team: 1 });
    const log = go();
    // 2 m: whole; 5 m: most; 7 m: about three quarters of the way down; 12.5 m off at an angle: a little or none.
    expect(deafness(thrower)).toBe(1);
    expect(deafness(mate)).toBeCloseTo(bangAt(HE.bang, 5, false), 9);
    expect(deafness(enemy)).toBeCloseTo(bangAt(HE.bang, 7, false), 9);
    expect(deafness(mate)).toBeGreaterThan(deafness(enemy));
    expect(deafness(far)).toBeLessThan(0.1);
    // Each dose says what and where it came from (the audio rings from there), after the blast.
    const doses = of(log, "status").filter((e) => e.status === DEAFENED);
    expect(doses.map((e) => e.targetId)).toEqual([thrower.id, mate.id, enemy.id, ...(deafness(far) > 0 ? [far.id] : [])]);
    for (const e of doses) expect(e).toMatchObject({ source: "he", by: -1, fromX: 12.5, fromY: 6.5 });
    expect(log.findIndex((e) => e.type === "explode")).toBeLessThan(log.findIndex((e) => e.type === "status"));
  });

  test("a wall between the bang and the ears: half", () => {
    const { sim, go } = blast(12.5, 6.5);
    const open = addAt(sim, 5.5, 6.5, { aim: 0 });
    const walled = addAt(sim, 19.5, 6.5, { aim: Math.PI });
    go();
    expect(deafness(open)).toBeCloseTo(bangAt(HE.bang, 7, false), 9);
    expect(deafness(walled)).toBeCloseTo(bangAt(HE.bang, 7, true), 9);
    expect(deafness(walled)).toBeCloseTo(deafness(open) / 2, 9);
  });

  test("it holds, then fades to nothing in about four seconds at arm's length", () => {
    const { sim, go } = blast(12.5, 6.5);
    const s = addAt(sim, 11.5, 6.5);
    go();
    expect(deafness(s)).toBe(1);
    runTicks(sim, ticks(DEAF.hold) - 2);
    expect(deafness(s)).toBe(1);
    runTicks(sim, ticks(1 / DEAF.decay / 2));
    expect(deafness(s)).toBeGreaterThan(0.3);
    expect(deafness(s)).toBeLessThan(0.7);
    runTicks(sim, ticks(1 / DEAF.decay / 2) + 4);
    expect(deafness(s)).toBe(0);
    expect(DEAF.hold + 1 / DEAF.decay).toBeCloseTo(4, 9);
  });

  test("one the blast kills goes down deafened (it fades while he is down)", () => {
    const sim = new Sim(PHYS, { seed: 21 });
    const s = addAt(sim, 11.5, 6.5, { team: 0 });
    s.hp = 5;
    // An enemy's grenade (a teammate's hurts only with friendly fire).
    addGrenade(sim, "he", 12.5, 6.5, { team: 1, fuse: TICK_DT / 2, resting: true });
    const log = runTicks(sim, 1);
    expect(s.alive).toBe(false);
    expect(deafness(s)).toBe(1);
    expect(log.findIndex((e) => e.type === "status" && e.status === DEAFENED)).toBeLessThan(log.findIndex((e) => e.type === "death"));
  });

  test("a deafened bot hears less far: a shot it would hear sends it nowhere until its ears come back", () => {
    // Arena: a block of walls in the middle (x 13–18, y 4–8). The bot east of it, the shooter west: out of sight.
    const sim = new Sim(ARENA, { seed: 8, rules: { botsAi: false, godMode: true } });
    const bot = addAt(sim, 22.5, 6.5, { team: 1, isBot: true, aim: 0 });
    const shooter = addAt(sim, 9.5, 6.5, { team: 0, aim: Math.PI });
    arm(sim, shooter, "carbine");
    const fire = () => runTicks(sim, 2, (i) => new Map([[shooter.id, cmd({ aimAngle: Math.PI, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    // An HE nobody threw, 2 m from the bot (its own blast is no enemy's noise).
    addGrenade(sim, "he", 24.5, 6.5, { fuse: TICK_DT / 2, resting: true });
    runTicks(sim, 1);
    expect(deafness(bot)).toBe(1);
    expect(statusMod(bot, "hearing")).toBe(0);
    const brain = bot.bot!;
    const before = { mode: brain.mode, heard: brain.memory.heard };
    expect(of(fire(), "shot")).toHaveLength(1);
    // 13 m off, well inside the 30 m a shot carries: unheard (nothing in its memory).
    expect({ mode: brain.mode, heard: brain.memory.heard }).toEqual(before);
    expect(before.heard).toBeNull();
    // Its ears back, the next shot is heard: it goes to look where it came from.
    runTicks(sim, ticks(DEAF.hold + 1 / DEAF.decay) + 4);
    expect(deafness(bot)).toBe(0);
    expect(of(fire(), "shot")).toHaveLength(1);
    expect(brain.mode).toBe("search");
    expect(brain.memory.heard).toMatchObject({ kind: "shot" });
    expect(brain.memory.heard!.x).toBeLessThan(12);
  });

  test("deterministic: the same blast twice, the same doses and state", () => {
    const run = () => {
      const { sim, go } = blast(12.5, 6.5, -1);
      for (let i = 0; i < 6; i++) addAt(sim, 3.5 + i * 3, 2.5 + (i % 3) * 3, { team: (i % 2) as 0 | 1 });
      const log = go();
      runTicks(sim, 90);
      return { hash: sim.stateHash(), doses: JSON.stringify(of(log, "status")) };
    };
    expect(run()).toEqual(run());
  });
});
