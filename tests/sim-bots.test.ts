import { describe, expect, test } from "bun:test";
import { angleDiff } from "../src/core/math";
import { patrolPoints } from "../src/sim/bot-nav";
import { SENSES } from "../src/sim/bot-senses";
import { NORMAL } from "../src/sim/content/difficulties";
import { ITEMS } from "../src/sim/content";
import { BUTTON } from "../src/sim/command";
import { hashValue } from "../src/sim/hash";
import { Sim } from "../src/sim/sim";
import type { BotBrain, SimRules, Soldier } from "../src/sim/state";
import { TICK_DT, type Team } from "../src/sim/types";
import { WEAPONS } from "./weapons-view";
import { isSight } from "../src/sim/bot-memory";
import { leadAt } from "./bot-fixtures";
import { addAt, cmd, of, RANGE, runTicks, type Logged } from "./sim-fixtures";
import { ARENA, ROOMS } from "./sim-yards";
import { setBlind } from "./damage-fixtures";
import { addCloud } from "./world-fixtures";
import { onAim } from "./grid-fixtures";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

function botSim(map = ARENA, rules: Partial<SimRules> = {}, seed = 3): Sim {
  // Human soldiers are spared (god mode) so a bot's target stays up while it is watched.
  return new Sim(map, { seed, rules: { godMode: true, ...rules } });
}

const bot = (sim: Sim, x: number, y: number, o: { team?: Team; aim?: number } = {}): Soldier =>
  addAt(sim, x, y, { team: o.team ?? 1, aim: o.aim ?? 0, isBot: true, name: "bot" });

const brain = (s: Soldier): BotBrain => s.bot!;

/** Run with only these soldiers' commands given (bots think for themselves). */
const run = (sim: Sim, seconds: number, each?: (tick: number) => void, commands?: (i: number) => ReadonlyMap<number, import("../src/sim/command").Command>): Logged[] => {
  const out: Logged[] = [];
  for (let i = 0; i < ticks(seconds); i++) {
    out.push(...runTicks(sim, 1, commands ? () => commands(i) : undefined));
    each?.(sim.state.tick);
  }
  return out;
};

const shotsBy = (log: readonly Logged[], id: number) => of(log, "shot").filter((e) => e.soldierId === id);

describe("patrol", () => {
  test("a lone bot walks the map's waypoints and spawns", () => {
    const sim = botSim();
    const b = bot(sim, 27.5, 6.5);
    const points = patrolPoints(sim.map);
    expect(points.length).toBe(ARENA.waypoints.length + ARENA.spawns.length);
    const visited = new Set<number>();
    let travelled = 0;
    let px = b.x;
    let py = b.y;
    run(sim, 40, () => {
      travelled += Math.hypot(b.x - px, b.y - py);
      px = b.x;
      py = b.y;
      points.forEach((p, i) => {
        if (Math.hypot(p.x - b.x, p.y - b.y) < 1) visited.add(i);
      });
    });
    expect(visited.size).toBeGreaterThanOrEqual(3);
    expect(travelled).toBeGreaterThan(40);
    expect(brain(b).mode).toBe("patrol");
  });
});

describe("engaging", () => {
  test("reacts to a visible enemy after 250–400 ms, then fires", () => {
    const reactions = new Set<number>();
    for (let seed = 1; seed <= 8; seed++) {
      const sim = botSim(ARENA, {}, seed);
      const b = bot(sim, 5.5, 2.5, { aim: 0 });
      addAt(sim, 15.5, 2.5, { team: 0, aim: Math.PI });
      // It sees the enemy on the first tick and draws its reaction time then (one tick of it is spent).
      const log = run(sim, TICK_DT);
      expect(brain(b).mode).toBe("engage");
      const drawn = brain(b).reactTimer + TICK_DT;
      expect(drawn).toBeGreaterThanOrEqual(NORMAL.react[0]);
      expect(drawn).toBeLessThanOrEqual(NORMAL.react[1]);
      const first = shotsBy([...log, ...run(sim, 1)], b.id)[0]!;
      expect(first).toBeDefined();
      // Never quicker than the reaction it drew (not even by a tick), and at most a tick slower.
      const seconds = (first.at - 1) * TICK_DT;
      expect(seconds).toBeGreaterThanOrEqual(drawn - 1e-9);
      expect(seconds).toBeLessThan(drawn + TICK_DT + 1e-9);
      reactions.add(first.at);
    }
    expect(NORMAL.react).toEqual([0.25, 0.4]);
    expect(reactions.size).toBeGreaterThan(1);
  });

  test("an enemy seen again soon after it hid is still shot no sooner than 250 ms after it reappears", () => {
    const quickest: number[] = [];
    for (let seed = 1; seed <= 8; seed++) {
      const sim = botSim(ARENA, {}, seed);
      const b = bot(sim, 5.5, 6.5, { aim: 0 });
      const e = addAt(sim, 10.5, 6.5, { team: 0, aim: Math.PI });
      run(sim, 1.5);
      expect(brain(b).mode).toBe("engage");
      // The enemy slips behind the block of walls, then steps back out half a second later.
      e.x = 20.5;
      run(sim, 0.5);
      expect(brain(b).mode).toBe("search");
      e.x = 10.5;
      const log = run(sim, 1);
      const seen = sim.state.tick - ticks(1) + 1;
      const first = shotsBy(log, b.id)[0]!;
      expect(first).toBeDefined();
      quickest.push((first.at - seen) * TICK_DT);
    }
    for (const t of quickest) expect(t).toBeGreaterThanOrEqual(NORMAL.react[0] - 1e-9);
    // A quick re-sight still draws from the quick end of the range.
    expect(Math.max(...quickest)).toBeLessThan(NORMAL.react[1]);
  });

  test("turns toward a target at a limited rate", () => {
    const sim = botSim();
    const b = bot(sim, 10.5, 2.5, { aim: Math.PI });
    addAt(sim, 12.5, 2.5, { team: 0 });
    let prev = b.aim;
    let most = 0;
    run(sim, 1, () => {
      most = Math.max(most, Math.abs(angleDiff(prev, b.aim)));
      prev = b.aim;
    });
    expect(most).toBeLessThanOrEqual(NORMAL.turnRate * TICK_DT + 1e-9);
    expect(most).toBeGreaterThan(0);
    expect(Math.abs(angleDiff(b.aim, Math.atan2(2.5 - b.y, 12.5 - b.x)))).toBeLessThan(0.25);
    expect(brain(b).mode).toBe("engage");
  });

  test("aim error shrinks while the target stays in sight", () => {
    const sim = botSim();
    const b = bot(sim, 5.5, 2.5);
    addAt(sim, 15.5, 2.5, { team: 0 });
    run(sim, 0.1);
    const early = brain(b).aimError;
    run(sim, 1.5);
    const late = brain(b).aimError;
    expect(early).toBeGreaterThan(NORMAL.aimErrorMin * 3);
    expect(late).toBeLessThan(early / 3);
    expect(late).toBeGreaterThanOrEqual(NORMAL.aimErrorMin);
  });

  test("fires in bursts, stands still to shoot and strafes between bursts", () => {
    const sim = botSim();
    const b = bot(sim, 4.5, 6.5);
    addAt(sim, 11.5, 6.5, { team: 0 });
    const speedAtShot: number[] = [];
    const ys: number[] = [];
    const log = run(sim, 6, (tick) => {
      ys.push(b.y);
      if (sim.log.some((e) => e.type === "shot" && e.soldierId === b.id)) speedAtShot.push(Math.hypot(b.vx, b.vy));
      void tick;
    });
    const shots = shotsBy(log, b.id).map((e) => e.at);
    expect(shots.length).toBeGreaterThan(6);
    const bursts: number[][] = [[shots[0]!]];
    for (let i = 1; i < shots.length; i++) {
      if ((shots[i]! - shots[i - 1]!) * TICK_DT < 0.2) bursts[bursts.length - 1]!.push(shots[i]!);
      else bursts.push([shots[i]!]);
    }
    expect(bursts.length).toBeGreaterThanOrEqual(3);
    for (const burst of bursts) expect(burst.length).toBeLessThanOrEqual(ITEMS.get("carbine").bot!.burst[1]);
    for (let i = 1; i < bursts.length; i++) expect((bursts[i]![0]! - bursts[i - 1]!.at(-1)!) * TICK_DT).toBeGreaterThanOrEqual(NORMAL.pause[0] - TICK_DT);
    const run_ = WEAPONS.carbine.runSpeed;
    for (const v of speedAtShot) expect(v).toBeLessThanOrEqual(run_ * 0.55 + 1e-6);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.5);
  });

  test("hold fire: tracks the enemy but never shoots", () => {
    const sim = botSim(ARENA, { botsFire: false });
    const b = bot(sim, 5.5, 2.5);
    const e = addAt(sim, 15.5, 2.5, { team: 0 });
    const log = run(sim, 3);
    expect(shotsBy(log, b.id)).toHaveLength(0);
    expect(brain(b).mode).toBe("engage");
    expect(Math.abs(angleDiff(b.aim, Math.atan2(e.y - b.y, e.x - b.x)))).toBeLessThan(0.2);
  });

  test("with the AI off bots stand still and never shoot", () => {
    const sim = botSim(ARENA, { botsAi: false });
    const b = bot(sim, 5.5, 2.5);
    addAt(sim, 15.5, 2.5, { team: 0 });
    const log = run(sim, 3);
    expect(shotsBy(log, b.id)).toHaveLength(0);
    expect([b.x, b.y]).toEqual([5.5, 2.5]);
  });

  test("never targets a teammate", () => {
    const sim = botSim();
    const a = bot(sim, 5.5, 2.5, { aim: 0 });
    const c = bot(sim, 12.5, 2.5, { aim: Math.PI });
    const log = run(sim, 2);
    expect(shotsBy(log, a.id)).toHaveLength(0);
    expect(shotsBy(log, c.id)).toHaveLength(0);
  });
});

describe("what bots cannot see", () => {
  test("walls: an enemy in a sealed room next door is never engaged", () => {
    const sim = botSim(ROOMS);
    const b = bot(sim, 18.5, 2.5, { aim: Math.PI });
    addAt(sim, 2.5, 2.5, { team: 0 });
    const modes = new Set<string>();
    const log = run(sim, 4, () => modes.add(brain(b).mode));
    expect(shotsBy(log, b.id)).toHaveLength(0);
    expect(modes.has("engage")).toBe(false);
  });

  test("smoke: a dense cloud between them hides the enemy", () => {
    const sim = botSim();
    const b = bot(sim, 5.5, 2.5);
    addAt(sim, 15.5, 2.5, { team: 0 });
    addCloud(sim, { x: 10.5, y: 2.5, age: 5, duration: 16, radius: 3.5 });
    const modes = new Set<string>();
    const log = run(sim, 1.5, () => modes.add(brain(b).mode));
    expect(shotsBy(log, b.id)).toHaveLength(0);
    expect(modes.has("engage")).toBe(false);
  });

  test("flashed: a blinded bot does not see the enemy in front of it", () => {
    const sim = botSim();
    const b = bot(sim, 5.5, 2.5);
    addAt(sim, 15.5, 2.5, { team: 0 });
    setBlind(b, 1, 3);
    const log = run(sim, 1.5);
    expect(shotsBy(log, b.id)).toHaveLength(0);
    expect(brain(b).mode).not.toBe("engage");
  });
});

describe("hearing and searching", () => {
  test("gunfire out of sight is heard: the bot searches where it came from", () => {
    const sim = botSim(ROOMS);
    const b = bot(sim, 12.5, 2.5, { aim: 0 });
    const h = addAt(sim, 8.5, 2.5, { team: 0, aim: Math.PI });
    const modes: string[] = [];
    run(
      sim,
      0.5,
      () => modes.push(brain(b).mode),
      (i) => new Map([[h.id, cmd({ aimAngle: Math.PI, buttons: i === 0 ? BUTTON.Fire : 0 })]]),
    );
    expect(modes).toContain("search");
    // What it goes to look at is a sound: a place near where the shot came from (4 m off: within half a metre), nobody's.
    const lead = leadAt(b)!;
    expect(isSight(lead)).toBe(false);
    expect(lead).toMatchObject({ kind: "shot" });
    expect(Math.hypot(lead.x - 8.5, lead.y - 2.5)).toBeLessThan(1);
    expect(brain(b)).toMatchObject({ targetId: -1 });
  });

  test("running footsteps are heard; walking ones are not", () => {
    for (const walk of [false, true]) {
      // Either side of the rooms' wall, close by: a metre of wall leaves half a step's 9 m.
      const sim = botSim(ROOMS);
      const b = bot(sim, 11.5, 2.5, { aim: 0 });
      const h = addAt(sim, 9.5, 2.5, { team: 0 });
      const modes = new Set<string>();
      const log = run(
        sim,
        1.2,
        () => modes.add(brain(b).mode),
        () => new Map([[h.id, cmd({ moveX: -1, buttons: walk ? BUTTON.Walk : 0 })]]),
      );
      expect(of(log, "step").filter((e) => e.soldierId === h.id).length).toBeGreaterThan(0);
      expect(modes.has("search")).toBe(!walk);
    }
  });

  test("a bot that hears a fight goes to look, finds the enemy and engages", () => {
    const sim = botSim();
    const b = bot(sim, 22.5, 6.5, { aim: 0 });
    const h = addAt(sim, 10.5, 6.5, { team: 0, aim: Math.PI });
    const d0 = Math.hypot(b.x - h.x, b.y - h.y);
    const modes = new Set<string>();
    run(
      sim,
      6,
      () => modes.add(brain(b).mode),
      (i) => new Map([[h.id, cmd({ aimAngle: Math.PI, buttons: i === 0 ? BUTTON.Fire : 0 })]]),
    );
    expect(modes.has("search")).toBe(true);
    expect(modes.has("engage")).toBe(true);
    expect(Math.hypot(b.x - h.x, b.y - h.y)).toBeLessThan(d0);
  });

  test("a hit from beyond earshot turns it toward the shooter: it knows which way, not where", () => {
    const sim = botSim(RANGE);
    const b = bot(sim, 45.5, 4.5, { aim: 0 });
    b.armour = 100;
    const h = addAt(sim, 2.5, 4.5, { team: 0, primary: "longshot" });
    h.scope = 1;
    const log = run(sim, 0.1, undefined, (i) => new Map([[h.id, cmd({ aimAngle: 0, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(of(log, "hit").filter((e) => e.targetId === b.id)).toHaveLength(1);
    expect(brain(b).mode).toBe("search");
    // A guess back along the blow (SENSES.hitGuess m), on the shooter's side of it — 35 m short of the shooter.
    const lead = leadAt(b)!;
    expect(lead).toMatchObject({ kind: "hit", r: SENSES.hitGuess });
    expect(lead.x).toBeLessThan(b.x - SENSES.hitGuess + 1);
    expect(lead.x).toBeGreaterThan(b.x - SENSES.hitGuess - 1);
    expect(Math.abs(lead.y - b.y)).toBeLessThan(0.5);
  });
});

describe("life and death", () => {
  test("a bot dies, drops its weapon and respawns after its delay with a fresh mind", () => {
    const sim = botSim();
    const b = bot(sim, 5.5, 2.5);
    const h = addAt(sim, 15.5, 2.5, { team: 0, aim: Math.PI });
    run(sim, 0.5);
    b.hp = 1;
    const log = run(sim, 0.2, undefined, (i) => new Map([[h.id, cmd({ aimAngle: Math.atan2(b.y - h.y, b.x - h.x), buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(b.alive).toBe(false);
    const died = of(log, "death").find((e) => e.victimId === b.id)!;
    expect(of(log, "drop").some((e) => e.soldierId === b.id)).toBe(true);
    // Step until it is back; its mind is fresh on that very tick (it thinks again from the next one).
    let back: Logged | undefined;
    for (let i = 0; i < ticks(sim.rules.botRespawnDelay + 0.5) && !back; i++) back = runTicks(sim, 1).find((e) => e.type === "spawn");
    expect(back).toMatchObject({ soldierId: b.id });
    expect((back!.at - died.at) * TICK_DT).toBeCloseTo(sim.rules.botRespawnDelay, 1);
    expect(b.alive).toBe(true);
    expect(brain(b)).toMatchObject({ mode: "patrol", targetId: -1, path: [] });
  });

  test("commands given to a bot drive it instead of its AI", () => {
    const sim = botSim();
    const b = bot(sim, 5.5, 2.5);
    addAt(sim, 15.5, 2.5, { team: 0 });
    const x0 = b.x;
    const log = run(sim, 0.5, undefined, () => new Map([[b.id, cmd({ moveX: -1, aimAngle: Math.PI })]]));
    expect(b.x).toBeLessThan(x0 - 1);
    expect(b.aim).toBe(onAim(Math.PI));
    expect(shotsBy(log, b.id)).toHaveLength(0);
  });
});

describe("determinism", () => {
  test("the same seed gives the same bots, tick for tick", () => {
    const make = () => {
      const sim = botSim(ARENA, { godMode: false });
      for (const team of [0, 1] as const) for (let i = 0; i < 2; i++) sim.addSoldier({ name: `b${team}${i}`, team, isBot: true });
      return sim;
    };
    const a = make();
    const b = make();
    for (let i = 0; i < ticks(20); i++) {
      a.step(new Map());
      b.step(new Map());
      if (i % 32 === 0) expect(a.stateHash()).toBe(b.stateHash());
    }
    expect(a.stateHash()).toBe(b.stateHash());
    expect(hashValue(JSON.parse(JSON.stringify(a.state)))).toBe(a.stateHash());
  });
});
