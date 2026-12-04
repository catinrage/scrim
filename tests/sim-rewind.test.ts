/**
 * Lag compensation in the sim (sim/rewind.ts; docs/plan M8.7): a command that says how old its player's picture was
 * (`Command.rewind`) has its round and its blade judged against the others as they stood then.
 *
 * - a body that has run out of the line of fire is hit where its shooter saw it, and hurt where it stands now;
 * - a command without a rewind judges at the present, and the state then holds nothing of all this;
 * - the limits: no further back than `REWIND_MOST`, than the trail holds, or than the body has been where it is (a
 *   jump, a new life); never for a bot;
 * - it replays: a recorded match with rewound shots plays back to the same hashes, and a state loaded mid-match
 *   goes on to the same hash.
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { knownState } from "../src/net/state-plan";
import { BUTTON, holdCommand, REWIND_MOST, sanitizeCommand, type Command } from "../src/sim/command";
import { applyDamage } from "../src/sim/damage/damage";
import { createMatch, type MatchRecipe } from "../src/sim/recipe";
import { respawn } from "../src/sim/respawn";
import { playReplay, ReplayRecorder } from "../src/sim/replay";
import { TRAIL_TICKS } from "../src/sim/rewind";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { blow } from "./damage-fixtures";
import { addAt, cmd, of, rangeSim, runTicks, SLOT, type Logged } from "./sim-fixtures";

const SOUTH = Math.PI / 2;

interface Crossing {
  sim: Sim;
  shooter: Soldier;
  runner: Soldier;
  log: Logged[];
}

/**
 * A shooter on the range aiming east along y = 4.5, and a runner crossing that line southward — 8 m off, or (`knife`)
 * within a blade's reach as it crosses. The runner runs until it is `past` ticks beyond the line; on that tick the
 * shooter fires (or swings), its command `fire`; every one of its commands before carries `before`.
 */
function crossing(past: number, before: Partial<Command>, fire: Partial<Command>, o: { bot?: boolean; knife?: boolean } = {}): Crossing {
  const sim = rangeSim({ rules: { botsAi: false } });
  const shooter = addAt(sim, 10.5, 4.5, { primary: "carbine", aim: 0, isBot: o.bot === true });
  const runner = addAt(sim, o.knife ? 11.8 : 18.5, 2.5, { team: 1, aim: SOUTH });
  const run = cmd({ moveY: 1, aimAngle: SOUTH });
  const still = cmd({ aimAngle: 0, aimDist: 8, ...before });
  const log: Logged[] = [];
  const step = (mine: Command, theirs: Command): void => void log.push(...runTicks(sim, 1, () => new Map([[shooter.id, mine], [runner.id, theirs]])));
  // The runner stands while the shooter's weapon comes up (its knife, when that is what it swings), then runs.
  step({ ...still, slot: o.knife ? SLOT.knife : -1 }, cmd({ aimAngle: SOUTH }));
  for (let i = 0; i < 60; i++) step(still, cmd({ aimAngle: SOUTH }));
  let guard = 0;
  while (runner.y < 4.5) {
    step(still, run);
    if (++guard > 200) throw new Error("the runner never reached the line");
  }
  for (let i = 1; i < past; i++) step(still, run);
  step({ ...still, buttons: BUTTON.Fire, ...fire }, run);
  return { sim, shooter, runner, log };
}

describe("a round judged as its shooter saw the others", () => {
  test("the body ran out of the line ten ticks ago: without a rewind the round passes behind it; with one it is hit — and hurt where it stands now", () => {
    const missed = crossing(10, {}, {});
    expect(of(missed.log, "shot")).toHaveLength(1);
    expect(of(missed.log, "hit")).toHaveLength(0);
    expect(missed.runner.hp).toBe(100);
    // (0.73 m past the line: more than its body is wide.)
    expect(missed.runner.y - 4.5).toBeGreaterThan(missed.runner.radius + 0.3);
    // Nothing of lag compensation is in a state nobody asked it of.
    expect(missed.sim.state.trailsFrom).toBeUndefined();
    expect(missed.sim.state.soldiers.some((s) => "trail" in s)).toBe(false);

    const struck = crossing(10, { rewind: 10 }, { rewind: 10 });
    const hits = of(struck.log, "hit");
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ targetId: struck.runner.id, attackerId: struck.shooter.id });
    expect(struck.runner.hp).toBeLessThan(100);
    // The runner is where it would be anyway (nothing moved it), and the blow is on its body, not on the line behind it.
    expect([struck.runner.x, struck.runner.y]).toEqual([missed.runner.x, missed.runner.y]);
    expect(Math.hypot(hits[0]!.x - struck.runner.x, hits[0]!.y - struck.runner.y)).toBeLessThan(struck.runner.radius + 0.05);
    // The round's own line is the one that was fired: it ends where the body stood.
    const bullet = of(struck.log, "bullet")[0]!;
    expect(bullet.end).toBe("body");
    expect(Math.abs(bullet.y1 - 4.5)).toBeLessThan(0.2);
    expect(bullet.x1).toBeLessThan(struck.runner.x);
    // The trails are the state's: kept from the first command that asked, a ring a soldier.
    expect(struck.sim.state.trailsFrom).toBe(1);
    expect(struck.runner.trail!.poses).toHaveLength(TRAIL_TICKS * 4);
    // And the server's alone: the state as a client may know it holds none of them.
    const known = knownState(struck.sim.state);
    expect(known.soldiers.map((s) => s.trail)).toEqual([undefined, undefined]);
    expect(known.trailsFrom).toBe(0);
  });

  test("no further back than the cap: a picture older than that is judged at the cap", () => {
    // 200 ms, in ticks and parts of one.
    expect(REWIND_MOST).toBe(12.8);
    expect(sanitizeCommand(cmd({ rewind: 400 })).rewind).toBe(12.8);
    expect(sanitizeCommand(cmd({ rewind: Number.POSITIVE_INFINITY })).rewind).toBe(12.8);
    expect(sanitizeCommand(cmd({ rewind: 9.625 })).rewind).toBe(9.625);
    for (const none of [0, 0.4, -3, Number.NaN, Number.NEGATIVE_INFINITY]) expect("rewind" in sanitizeCommand(cmd({ rewind: none }))).toBe(false);
    expect("rewind" in sanitizeCommand(cmd())).toBe(false);
    // Held over a tick that brings no command, the picture is as old as it was.
    expect(holdCommand(sanitizeCommand(cmd({ rewind: 7, buttons: BUTTON.Fire }))).rewind).toBe(7);
    // The body left the line twenty ticks ago: a client that claims a picture that old (or older) does not hit it …
    for (const claim of [20, 400]) {
      const far = crossing(20, { rewind: claim }, { rewind: claim });
      expect(of(far.log, "hit")).toHaveLength(0);
    }
    // … and one that left it twelve ticks ago is hit by any claim of twelve or more (between two ticks, where it stood between them).
    for (const claim of [12, 12.5, 400]) {
      const near = crossing(12, { rewind: claim }, { rewind: claim });
      expect(of(near.log, "hit")).toHaveLength(1);
    }
  });

  test("no further back than the trail holds: a first rewinding command has no past to go to", () => {
    const first = crossing(10, {}, { rewind: 10 });
    expect(of(first.log, "shot")).toHaveLength(1);
    expect(of(first.log, "hit")).toHaveLength(0);
    // The trails begin with it.
    expect(first.sim.state.trailsFrom).toBe(first.sim.state.tick);
    expect(first.runner.trail!.from).toBe(first.sim.state.tick);
  });

  test("never a bot's: a command given to a bot rewinds nothing, and starts no trail", () => {
    const bot = crossing(10, { rewind: 10 }, { rewind: 10 }, { bot: true });
    expect(of(bot.log, "shot")).toHaveLength(1);
    expect(of(bot.log, "hit")).toHaveLength(0);
    expect(bot.sim.state.trailsFrom).toBeUndefined();
  });

  test("not across a jump or a new life: a body is never put back where it no longer is", () => {
    const sim = rangeSim({ rules: { botsAi: false } });
    const shooter = addAt(sim, 10.5, 4.5, { primary: "carbine", aim: 0 });
    const other = addAt(sim, 18.5, 4.5, { team: 1 });
    const wait = (n: number, buttons = 0): Logged[] => runTicks(sim, n, () => new Map([[shooter.id, cmd({ aimAngle: 0, aimDist: 8, rewind: 10, buttons })], [other.id, cmd()]]));
    wait(60);
    // It stood in the line of fire until now; moved by fiat far down the range (a teleport), it is not there to be hit.
    other.x = 40.5;
    other.y = 2.5;
    wait(2);
    expect(other.trail!.from).toBe(sim.state.tick - 1);
    expect(of(wait(1, BUTTON.Fire), "hit")).toHaveLength(0);
    // Back in the line, it is hit there again once its trail has that place.
    other.x = 18.5;
    other.y = 4.5;
    wait(30);
    expect(of(wait(1, BUTTON.Fire), "hit")).toHaveLength(1);
    // Down: the dead keep no trail of their own …
    sim.dispatch({ type: "setRules", rules: { respawnDelay: 30 } });
    applyDamage(sim, other.id, blow({ damage: 500 }));
    wait(3);
    expect(other.alive).toBe(false);
    expect(other.trail!.from).toBe(sim.state.tick + 1);
    // … and the next life's begins as it stands up, at its spawn: the body that stood in the line is not hit there.
    respawn(sim, other);
    wait(1);
    expect([other.alive, other.trail!.from]).toEqual([true, sim.state.tick]);
    expect(Math.abs(other.y - 4.5)).toBeGreaterThan(1);
    expect(of(wait(1, BUTTON.Fire), "hit")).toHaveLength(0);
  });

  test("a blade too: the body stepped out of reach a few ticks ago, and the swing still finds it", () => {
    const missed = crossing(12, {}, {}, { knife: true });
    expect(of(missed.log, "melee").length).toBeGreaterThan(0);
    expect(missed.runner.hp).toBe(100);
    const struck = crossing(12, { rewind: 12 }, { rewind: 12 }, { knife: true });
    expect(of(struck.log, "melee").length).toBeGreaterThan(0);
    expect(struck.runner.hp).toBeLessThan(100);
    const hit = of(struck.log, "hit")[0]!;
    expect(Math.hypot(hit.x - struck.runner.x, hit.y - struck.runner.y)).toBeLessThan(struck.runner.radius + 0.05);
  });
});

describe("it is the sim's, and it replays", () => {
  const MATCH: MatchRecipe = { mode: "tdm", map: DUST_YARD, bots: [2, 3], seed: 11, options: { players: [{ name: "P", team: 0 }], rules: { botsAi: true } } };
  /** A player who runs about and fires in bursts at the nearest enemy, its picture ten ticks old (eleven now and then: a link's jitter). */
  const play = (sim: Sim, me: number, t: number): Command => {
    const mine = sim.soldier(me)!;
    let aim = t * 0.04;
    let near = Number.POSITIVE_INFINITY;
    for (const o of sim.state.soldiers) {
      const d = Math.hypot(o.x - mine.x, o.y - mine.y);
      if (!o.alive || o.team === mine.team || d >= near) continue;
      near = d;
      aim = Math.atan2(o.y - mine.y, o.x - mine.x);
    }
    return cmd({ moveX: Math.cos(t * 0.02), moveY: Math.sin(t * 0.031), aimAngle: aim, aimDist: 9, buttons: t % 24 < 14 ? BUTTON.Fire : 0, rewind: t % 50 < 3 ? 11 : 10 });
  };
  const STEPS = 64 * 12;

  test("a recorded match with rewound shots plays back to the same hashes", () => {
    const { sim, players } = createMatch(MATCH);
    const recorder = new ReplayRecorder(sim, { ...MATCH, map: DUST_YARD.id });
    let hits = 0;
    sim.events.on("hit", (e) => {
      if (e.attackerId === players[0]) hits++;
    });
    for (let t = 1; t <= STEPS; t++) {
      const commands = new Map([[players[0]!, play(sim, players[0]!, t)]]);
      sim.step(commands);
      recorder.record(commands);
    }
    expect(sim.state.trailsFrom).toBe(1);
    expect(hits).toBeGreaterThan(0);
    const replay = JSON.parse(JSON.stringify(recorder.replay())) as ReturnType<ReplayRecorder["replay"]>;
    expect(replay.commands.some(([, , c]) => c?.rewind === 11)).toBe(true);
    const played = playReplay(replay, () => DUST_YARD);
    expect(played.ok).toBe(true);
    expect(played.final).toBe(sim.stateHash());
  }, 60_000);

  test("a state loaded mid-match goes on to the same hash: the trails are in the snapshot", () => {
    const { sim, players } = createMatch(MATCH);
    const other = new Sim(sim.map.data, { seed: 1 });
    for (let t = 1; t <= STEPS; t++) {
      const command = play(sim, players[0]!, t);
      sim.step(new Map([[players[0]!, command]]));
      // (Through JSON, as a snapshot travels.)
      if (t === 200) other.loadState(JSON.parse(JSON.stringify(sim.snapshot())) as ReturnType<Sim["snapshot"]>);
      if (t > 200) {
        other.step(new Map([[players[0]!, command]]));
        if (t % 64 === 0) expect(other.stateHash()).toBe(sim.stateHash());
      }
    }
    expect(other.stateHash()).toBe(sim.stateHash());
    expect(other.state.soldiers.every((s) => !s.alive || s.trail !== undefined)).toBe(true);
  }, 60_000);

  test("Sim.reset clears state.trailsFrom so the new match has no stale lag-compensation state", () => {
    const { sim, players } = createMatch(MATCH);
    const fresh = createMatch(MATCH).sim;
    const before = fresh.stateHash();
    for (let t = 1; t <= 10; t++) sim.step(new Map([[players[0]!, cmd({ aimAngle: 0, rewind: 6 })]]));
    expect(sim.state.trailsFrom).toBe(1);
    sim.reset();
    expect(sim.state.tick).toBe(0);
    expect(sim.state.trailsFrom).toBeUndefined();
    expect("trailsFrom" in sim.state).toBe(false);
    expect(sim.stateHash()).toBe(before);
    // Stepping without rewind does not start recording trails again.
    sim.step(new Map([[players[0]!, cmd({ aimAngle: 0 })]]));
    expect(sim.state.trailsFrom).toBeUndefined();
    expect(sim.state.soldiers.some((s) => "trail" in s)).toBe(false);
  });
});
