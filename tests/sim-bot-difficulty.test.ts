/**
 * Bot difficulty (sim/bot-difficulty.ts, content/difficulties.ts): the table
 * and its lookup, and what each field does to a bot — its reaction, its aim
 * (error, settling, tracking, the kick), its bursts at range, its hearing,
 * crouching, grenades, pre-aiming and corner checks — with Normal the bots
 * from before the table (the golden master holds it byte for byte).
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { angleDiff } from "../src/core/math";
import { DEFAULT_DIFFICULTY, difficultyById, difficultyOf } from "../src/sim/bot-difficulty";
import { THROW_STAGE } from "../src/sim/bot-grenades";
import { BOT_STANCE } from "../src/sim/bot-stance";
import { BOT } from "../src/sim/bots";
import { BOT_DIFFICULTIES, CONTENT_REGISTRIES, ITEMS } from "../src/sim/content";
import { EASY, EXPERT, HARD, NORMAL } from "../src/sim/content/difficulties";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { DEFAULT_RULES, type SimRules, type Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { heardAt, lostAt } from "./bot-fixtures";
import { addAt, cmd, runTicks, type Logged } from "./sim-fixtures";
import { ARENA, FIELD } from "./sim-yards";
import { shipped, withTestDefs } from "./test-defs";

// Seconds of simulation per test: a machine under heavy load (other agents building) needs far longer than 5 s.
setDefaultTimeout(60_000);

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const LEVELS = ["easy", "normal", "hard", "expert"] as const;
type Level = (typeof LEVELS)[number];

/** Expert, but it never pulls against the kick (the spray-control test's other side). */
const NO_PULL = { ...EXPERT, id: "test-expert-no-pull", recoilControl: 0 };
withTestDefs(BOT_DIFFICULTIES, NO_PULL);

function sim(difficulty: string, rules: Partial<SimRules> = {}, seed = 3, map = ARENA): Sim {
  return new Sim(map, { seed, rules: { botDifficulty: difficulty, ...rules } });
}

const bot = (s: Sim, x: number, y: number, aim = 0): Soldier => addAt(s, x, y, { team: 1, isBot: true, aim, name: "bot" });
const enemy = (s: Sim, x: number, y: number): Soldier => addAt(s, x, y, { team: 0, aim: Math.PI, name: "enemy" });
const still = (e: Soldier) => () => new Map([[e.id, cmd({ aimAngle: Math.PI })]]);
const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

interface Duel {
  /** Seconds from the enemy showing to its death (6: alive at the end). */
  ttk: number;
  shots: number;
  hits: number;
  /** The shots' events. */
  log: Logged[];
}

/**
 * A bot at (5.5, 2.5) facing east, and an enemy `dist` metres east of it shown after `wait` ticks (the aim's sway
 * is a clock: different waits, different moments), strafing north and south if `moving`, for up to `seconds`.
 */
function duel(level: string, dist: number, o: { moving?: boolean; seed?: number; wait?: number; seconds?: number; godMode?: boolean } = {}): Duel {
  const s = sim(level, { godMode: o.godMode ?? false }, o.seed ?? 1);
  const b = bot(s, 5.5, 2.5);
  runTicks(s, o.wait ?? 0, () => new Map([[b.id, cmd({ aimAngle: 0 })]]));
  const e = enemy(s, 5.5 + dist, 2.5);
  const out: Duel = { ttk: o.seconds ?? 6, shots: 0, hits: 0, log: [] };
  for (let i = 0; i < ticks(o.seconds ?? 6); i++) {
    const dir = Math.floor(i / 40) % 2 === 0 ? 1 : -1;
    const log = runTicks(s, 1, () => new Map([[e.id, cmd({ moveY: o.moving ? dir : 0, aimAngle: Math.PI })]]));
    for (const ev of log) {
      if (ev.type === "shot" && ev.soldierId === b.id) {
        out.shots++;
        out.log.push(ev);
      }
      if (ev.type === "hit" && ev.attackerId === b.id && ev.targetId === e.id) out.hits++;
      if (ev.type === "death" && ev.victimId === e.id) out.ttk = (i + 1) * TICK_DT;
    }
    if (!e.alive) break;
  }
  return out;
}

describe("the table", () => {
  test("Easy, Normal, Hard, Expert: a content registry, hashed with the rest", () => {
    expect(shipped(BOT_DIFFICULTIES.all).map((d) => d.id)).toEqual([...LEVELS]);
    expect(shipped(BOT_DIFFICULTIES.all).map((d) => d.name)).toEqual(["Easy", "Normal", "Hard", "Expert"]);
    expect(CONTENT_REGISTRIES).toContain(BOT_DIFFICULTIES);
    for (const d of BOT_DIFFICULTIES.all) expect(Object.isFrozen(d)).toBe(true);
    expect(DEFAULT_RULES.botDifficulty).toBe(DEFAULT_DIFFICULTY);
    expect(DEFAULT_DIFFICULTY).toBe("normal");
  });

  test("Normal is every number the bots had before the table", () => {
    expect(NORMAL).toEqual({
      id: "normal",
      name: "Normal",
      react: [0.25, 0.4],
      reactAgain: [0.25, 0.3],
      turnRate: 6,
      aimErrorStart: 0.14,
      aimErrorReacquire: 0.05,
      aimErrorMin: 0.012,
      aimSettle: 1.6,
      aimSway: 2.3,
      trackLag: 0,
      burst: 1,
      pause: [0.3, 0.7],
      recoilControl: 0,
      fireSpeed: 0.55,
      tapBeyond: 0,
      hearing: 1,
      preAim: false,
      checkCorners: false,
      grenades: [],
      grenadeCooldown: 0,
      strafe: 0.84,
      crouch: true,
      // (Strike's bomb, which came after the table: sim/strike/bot-team.ts.)
      objective: { decide: [0.7, 1.2], rotate: [1, 2], siteSense: 0.5, switchSeen: 4 },
    });
  });

  test("harder is quicker, steadier and hears further, every step of the way", () => {
    const order = [EASY, NORMAL, HARD, EXPERT];
    for (let i = 1; i < order.length; i++) {
      const [a, b] = [order[i - 1]!, order[i]!];
      expect(b.react[0] + b.react[1]).toBeLessThan(a.react[0] + a.react[1]);
      expect(b.aimErrorStart).toBeLessThan(a.aimErrorStart);
      expect(b.aimErrorMin).toBeLessThan(a.aimErrorMin);
      expect(b.aimSettle).toBeGreaterThan(a.aimSettle);
      expect(b.turnRate).toBeGreaterThan(a.turnRate);
      expect(b.hearing).toBeGreaterThan(a.hearing);
      // Strike's bomb: quicker to act on news and to rotate, leaning harder to the site it reaches first.
      expect(b.objective.decide[1]).toBeLessThan(a.objective.decide[1]);
      expect(b.objective.rotate[1]).toBeLessThan(a.objective.rotate[1]);
      expect(b.objective.siteSense).toBeGreaterThan(a.objective.siteSense);
    }
  });

  test("a bot's difficulty: its team's if set, else every bot's; an unknown one is Normal", () => {
    const rules = { botDifficulty: "hard", teamBotDifficulty: ["", "expert"] };
    expect(difficultyOf(rules, { team: 0 })).toBe(HARD);
    expect(difficultyOf(rules, { team: 1 })).toBe(EXPERT);
    expect(difficultyOf({ botDifficulty: "hard", teamBotDifficulty: [] }, { team: 1 })).toBe(HARD);
    expect(difficultyOf({ botDifficulty: "nightmare", teamBotDifficulty: [] }, { team: 0 })).toBe(NORMAL);
    expect(difficultyById("nightmare")).toBe(NORMAL);
    expect(difficultyOf(DEFAULT_RULES, { team: 0 })).toBe(NORMAL);
  });

  test("another team's difficulty leaves a Normal bot exactly as it was", () => {
    const run = (rules: Partial<SimRules>) => {
      const s = new Sim(ARENA, { seed: 9, rules: { godMode: true, ...rules } });
      const b = bot(s, 5.5, 6.5);
      const e = enemy(s, 10.5, 2.5);
      const states: string[] = [];
      for (let i = 0; i < ticks(4); i++) {
        runTicks(s, 1, still(e));
        states.push(JSON.stringify([b.x, b.y, b.aim, b.bot]));
      }
      return states;
    };
    expect(run({ teamBotDifficulty: ["expert"] })).toEqual(run({}));
  });
});

describe("reaction and aim", () => {
  test("the first shot comes after a reaction drawn from the difficulty's span, quicker the harder", () => {
    const means: number[] = [];
    for (const level of LEVELS) {
      const d = difficultyById(level);
      const firsts: number[] = [];
      for (let seed = 1; seed <= 6; seed++) {
        const s = sim(level, { godMode: true }, seed);
        const b = bot(s, 5.5, 2.5);
        const e = enemy(s, 13.5, 2.5);
        // It sees the enemy on the first tick and draws its reaction then (one tick of it spent).
        runTicks(s, 1, still(e));
        const drawn = b.bot!.reactTimer + TICK_DT;
        expect(drawn).toBeGreaterThanOrEqual(d.react[0] - 1e-9);
        expect(drawn).toBeLessThanOrEqual(d.react[1] + 1e-9);
        const log = runTicks(s, ticks(1.5), still(e));
        const first = log.find((ev) => ev.type === "shot" && ev.soldierId === b.id);
        expect(first).toBeDefined();
        const seconds = (first!.at - 1) * TICK_DT;
        expect(seconds).toBeGreaterThanOrEqual(drawn - 1e-9);
        firsts.push(seconds);
      }
      means.push(mean(firsts));
    }
    for (let i = 1; i < means.length; i++) expect(means[i]!).toBeLessThan(means[i - 1]!);
  });

  test("the aim error starts at the difficulty's, settles at its rate and stops at its floor", () => {
    for (const level of LEVELS) {
      const d = difficultyById(level);
      const s = sim(level, { godMode: true, botsFire: false });
      const b = bot(s, 5.5, 2.5);
      const e = enemy(s, 13.5, 2.5);
      runTicks(s, 1, still(e));
      expect(b.bot!.aimError).toBeCloseTo(d.aimErrorStart * Math.exp(-d.aimSettle * TICK_DT), 9);
      runTicks(s, ticks(1) - 1, still(e));
      expect(b.bot!.aimError).toBeCloseTo(Math.max(d.aimErrorMin, d.aimErrorStart * Math.exp(-d.aimSettle)), 6);
      runTicks(s, ticks(5), still(e));
      expect(b.bot!.aimError).toBeCloseTo(d.aimErrorMin, 9);
    }
  });

  test("a duel at 8 m: the harder, the sooner the enemy is down (the median of 16 moments)", () => {
    const t = LEVELS.map((level) => median(Array.from({ length: 16 }, (_, k) => duel(level, 8, { seed: k + 1, wait: (k + 1) * 9 }).ttk)));
    console.log(`time to kill at 8 m (median): ${LEVELS.map((l, i) => `${l} ${t[i]!.toFixed(2)} s`).join(", ")}`);
    for (let i = 1; i < t.length; i++) expect(t[i]!).toBeLessThan(t[i - 1]!);
    // Easy gives a new player seconds; Expert takes about half a second.
    expect(t[0]!).toBeGreaterThan(2);
    expect(t[3]!).toBeLessThan(0.7);
  });

  test("tracking: Easy's aim trails a strafing target; Normal's keeps up", () => {
    // How far the aim is ahead of (+) or behind (−) the target, along the way it moves (rad), on average.
    const lead = (level: Level) => {
      const offs: number[] = [];
      for (let k = 1; k <= 6; k++) {
        const s = sim(level, { godMode: true, botsFire: false }, k);
        const b = bot(s, 5.5, 2.5);
        const e = enemy(s, 11.5, 6.5);
        runTicks(s, ticks(1.2), still(e));
        for (let i = 0; i < ticks(4); i++) {
          const dir = Math.floor(i / 40) % 2 === 0 ? 1 : -1;
          runTicks(s, 1, () => new Map([[e.id, cmd({ moveY: dir, aimAngle: Math.PI })]]));
          if (Math.abs(e.vy) < 3) continue;
          // Seen from the bot, moving down the screen (+y) turns the target's bearing clockwise (+).
          const bearing = Math.atan2(e.y - b.y, e.x - b.x);
          offs.push(angleDiff(bearing, b.aim) * Math.sign(e.vy));
        }
      }
      return mean(offs);
    };
    expect(lead("easy")).toBeLessThan(-0.03);
    expect(Math.abs(lead("normal"))).toBeLessThan(0.015);
  });

  test("spray control: pulling against the kick keeps a long burst on the target", () => {
    // How far the shots' centres (after the kick) land from the target (at 13.5, 2.5, still), late in bursts.
    const drift = (level: string) => {
      const offs: number[] = [];
      for (let k = 1; k <= 6; k++) {
        const r = duel(level, 8, { seed: k, wait: k * 9, seconds: 3, godMode: true });
        for (const ev of r.log) if (ev.type === "shot" && ev.burst >= 3) offs.push(Math.abs(angleDiff(ev.angle, Math.atan2(2.5 - ev.y, 13.5 - ev.x))));
      }
      expect(offs.length).toBeGreaterThan(5);
      return mean(offs);
    };
    expect(drift("expert")).toBeLessThan(drift(NO_PULL.id) * 0.6);
  });

  test("trigger discipline: past its share of the gun's range Expert taps single rounds; Normal still sprays", () => {
    const carbine = ITEMS.get("carbine").bot!;
    const dist = 16;
    expect(dist).toBeGreaterThan(carbine.range * EXPERT.tapBeyond);
    // Rounds fired within 0.15 s of the one before: a burst.
    const follow = (level: Level) => {
      let n = 0;
      for (let k = 1; k <= 4; k++) {
        const shots = duel(level, dist, { seed: k, wait: k * 9, seconds: 4, godMode: true }).log.map((ev) => ev.at);
        for (let i = 1; i < shots.length; i++) if ((shots[i]! - shots[i - 1]!) * TICK_DT < 0.15) n++;
      }
      return n;
    };
    expect(follow("expert")).toBe(0);
    expect(follow("normal")).toBeGreaterThan(5);
  });
});

/** A 12 × 40 open hall: room to hear across. */
const HALL = parseMap({
  id: "test-hall",
  name: "Hall",
  map: ["HHHHHHHHHHHH", "H.A......B.H", ...Array.from({ length: 37 }, () => "H..........H"), "HHHHHHHHHHHH"],
});

describe("awareness", () => {
  test("hearing: a shot 20 m off sends a Normal bot to look, not an Easy one; 32 m off, a Hard one and not a Normal one", () => {
    const hears = (level: Level, dist: number) => {
      const s = sim(level, { godMode: true }, 3, HALL);
      // Facing away up the hall, the shooter far behind it (off its screen), firing away from it.
      const b = bot(s, 5.5, 3.5, -Math.PI / 2);
      const e = enemy(s, 5.5, 3.5 + dist);
      runTicks(s, 2, () => new Map([[b.id, cmd({ aimAngle: -Math.PI / 2 })], [e.id, cmd({ aimAngle: Math.PI / 2, buttons: 1 })]]));
      runTicks(s, 1, () => new Map([[e.id, cmd({ aimAngle: Math.PI / 2 })]]));
      return b.bot!.mode === "search";
    };
    expect(hears("normal", 20)).toBe(true);
    expect(hears("easy", 20)).toBe(false);
    expect(hears("hard", 32)).toBe(true);
    expect(hears("normal", 32)).toBe(false);
  });

  test("pre-aim: going to look where it lost an enemy behind a wall, Hard aims at the spot as it goes round; Normal looks where it walks — and after a mere sound, so does Hard", () => {
    const offAim = (level: Level, lost = true) => {
      const s = sim(level, { godMode: true });
      const b = bot(s, 9.5, 6.5, 0);
      const e = enemy(s, 2.5, 11.5);
      // It saw him there a moment ago — or only heard something there.
      if (lost) lostAt(s, b, e.id, 21.5, 6.5);
      else heardAt(s, b, 21.5, 6.5);
      const offs: number[] = [];
      for (let i = 0; i < ticks(2); i++) {
        runTicks(s, 1);
        if (b.bot!.mode !== "search") break;
        offs.push(Math.abs(angleDiff(b.aim, Math.atan2(6.5 - b.y, 21.5 - b.x))));
      }
      expect(offs.length).toBeGreaterThan(ticks(1));
      return mean(offs.slice(ticks(0.5)));
    };
    expect(offAim("hard")).toBeLessThan(0.15);
    expect(offAim("normal")).toBeGreaterThan(0.4);
    // A sound is a place to walk to, not a spot to hold its aim on (docs/plan M2.3).
    expect(offAim("hard", false)).toBeGreaterThan(0.4);
  });

  test("corner checks: patrolling, Expert looks round the next bend of its path; Normal looks where it walks", () => {
    const lookAhead = (level: Level) => {
      const s = sim(level, {}, 4);
      const b = bot(s, 3.5, 6.5);
      const offs: number[] = [];
      for (let i = 0; i < ticks(12); i++) {
        runTicks(s, 1);
        const next = b.bot!.path[b.bot!.pathIndex + 1];
        if (b.bot!.mode === "patrol" && next) offs.push(Math.abs(angleDiff(b.aim, Math.atan2(next.y - b.y, next.x - b.x))));
      }
      expect(offs.length).toBeGreaterThan(ticks(2));
      return mean(offs);
    };
    expect(lookAhead("expert")).toBeLessThan(0.2);
    expect(lookAhead("expert")).toBeLessThan(lookAhead("normal") * 0.5);
  });
});

describe("moving in a fight", () => {
  test("crouching: fighting far, a Normal bot crouches to shoot steadier; an Easy one never does", () => {
    const crouched = (level: Level) => {
      const s = sim(level, { godMode: true });
      const b = bot(s, 3.5, 2.5);
      // Past BOT_STANCE.far, and still on its screen (13.3 m to the side of a 16:9 view).
      const e = enemy(s, 3.5 + BOT_STANCE.far + 1.5, 2.5);
      let most = 0;
      for (let i = 0; i < ticks(4); i++) {
        runTicks(s, 1, still(e));
        most = Math.max(most, b.crouch);
      }
      return most;
    };
    expect(crouched("normal")).toBeGreaterThan(0.5);
    expect(crouched("easy")).toBe(0);
  });
});

describe("grenades", () => {
  /** A bot fights an enemy 9 m off for a second, then the enemy slips behind the block of walls. */
  function lost(level: Level, rules: Partial<SimRules> = {}) {
    const s = sim(level, { godMode: true, ...rules }, 5);
    const b = bot(s, 3.5, 2.5);
    const e = enemy(s, 12.5, 2.5);
    const log = runTicks(s, 64, still(e));
    e.x = 21.5;
    e.y = 6.5;
    log.push(...runTicks(s, ticks(6), still(e)));
    const throws = log.filter((ev) => ev.type === "throw" && ev.soldierId === b.id);
    const blasts = log.filter((ev) => ev.type === "explode" && ev.ownerId === b.id);
    return { s, b, log, throws, blasts };
  }

  test("Hard and Expert throw an HE where they lost the enemy, and hold back until it has gone off", () => {
    for (const level of ["hard", "expert"] as const) {
      const { b, log, throws, blasts } = lost(level);
      expect(throws.length).toBe(1);
      expect(throws[0]!.type === "throw" && throws[0]!.kind).toBe("he");
      expect(blasts.length).toBe(1);
      const blast = blasts[0]!;
      if (blast.type !== "explode") throw new Error("not a blast");
      expect(Math.hypot(blast.x - 12.5, blast.y - 2.5)).toBeLessThan(1.5);
      // Not a step toward the spot until the blast.
      const moves = log.filter((ev) => ev.type === "step" && ev.soldierId === b.id && ev.at > throws[0]!.at && ev.at < blast.at);
      expect(moves).toHaveLength(0);
      expect(b.hp).toBe(100);
      // Then it goes on looking, and the next throw waits for its cooldown.
      expect(b.bot!.throwStage).toBe(THROW_STAGE.None);
      expect(b.bot!.grenadeTimer).toBeGreaterThan(difficultyById(level).grenadeCooldown - 7);
    }
  });

  test("the throw is part of the search, not time off it: after the blast it still walks to the far spot and looks", () => {
    // The enemy lost 17 m off (a grenade's reach is 18): the throw and the wait take about three seconds of a search
    // that gives up after BOT.searchTime.
    const s = sim("hard", { godMode: true }, 5, FIELD);
    const b = bot(s, 10.5, 20.5);
    const e = enemy(s, 19.5, 20.5);
    runTicks(s, 64, still(e));
    // Last seen 17 m east; where he is now is far off its screen, even from there.
    lostAt(s, b, e.id, 27.5, 20.5);
    e.x = 55.5;
    e.y = 36.5;
    let nearest = Infinity;
    let threw = false;
    let there = 0;
    for (let i = 0; i < ticks(BOT.searchTime + 5) && b.bot!.mode === "search"; i++) {
      const log = runTicks(s, 1, still(e));
      threw ||= log.some((ev) => ev.type === "throw" && ev.soldierId === b.id);
      const d = Math.hypot(b.x - 27.5, b.y - 20.5);
      nearest = Math.min(nearest, d);
      if (d < 1 && b.bot!.mode === "search") there++;
    }
    expect(threw).toBe(true);
    expect(nearest).toBeLessThan(1);
    // And looks round it as long as after any search (the wait for the blast did not eat into that).
    expect(there).toBeGreaterThanOrEqual(ticks(BOT.lookAround) - 4);
  });

  test("Easy and Normal never throw one", () => {
    for (const level of ["easy", "normal"] as const) expect(lost(level).throws).toHaveLength(0);
  });

  test("with friendly fire on, not onto a teammate", () => {
    const s = sim("expert", { godMode: true, friendlyFire: true }, 5);
    const b = bot(s, 3.5, 2.5);
    addAt(s, 11.5, 3.5, { team: 1, isBot: false, aim: 0, name: "mate" });
    const e = enemy(s, 12.5, 2.5);
    runTicks(s, 64, still(e));
    e.x = 21.5;
    e.y = 6.5;
    const log = runTicks(s, ticks(3), still(e));
    expect(log.filter((ev) => ev.type === "throw" && ev.soldierId === b.id)).toHaveLength(0);
  });
});
