/**
 * Bots act on what a player would know (docs/plan M2 acceptance; the defect register's B1–B5): what a bot SAW and
 * what it only HEARD are different things (sim/bot-memory.ts). It fires — at its foe, blind, suppressing, with a
 * grenade — only at a sight of its own; a sound is a place to go and look at, off by a little, and nobody's.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { blurOf, isSight, type HeardFact } from "../src/sim/bot-memory";
import { inBotView, SENSES, silencedShot } from "../src/sim/bot-senses";
import { BOT } from "../src/sim/bots";
import { BUTTON } from "../src/sim/command";
import { DRONE_SENSE, droneThreat } from "../src/sim/bot-drone";
import { DRONES, ITEMS } from "../src/sim/content";
import { HEAVY } from "../src/sim/content/arsenal/heavy";
import { held } from "../src/sim/items/inventory";
import { makeNoise } from "../src/sim/noise";
import { canSee, canSeePoint } from "../src/sim/perception";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { leadAt } from "./bot-fixtures";
import { ARCADE, droneSim, fly, flyFor, launchKit, pilotAt } from "./drone-fixtures";
import { setBlind } from "./damage-fixtures";
import { addAt, arm, cmd, of, raise, RANGE, runTicks, type Logged } from "./sim-fixtures";
import { ARENA, FIELD, ROOMS } from "./sim-yards";

// Seconds of simulation per test: a machine under load needs longer than the default 5 s.
setDefaultTimeout(60_000);

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const seconds = (n: number): number => n * TICK_DT;

/** The arena (sim-yards.ts): open floor round a block of walls at x 13–18, y 4–8. Human soldiers are spared. */
const arena = (rules: Partial<SimRules> = {}, seed = 5): Sim => new Sim(ARENA, { seed, rules: { godMode: true, botsCrouch: false, ...rules } });
const bot = (sim: Sim, x: number, y: number, o: { aim?: number; primary?: string } = {}): Soldier =>
  addAt(sim, x, y, { team: 1, isBot: true, name: "bot", aim: o.aim ?? 0, ...(o.primary !== undefined ? { primary: o.primary } : {}) });
const shotsBy = (log: readonly Logged[], id: number) => of(log, "shot").filter((e) => e.soldierId === id);
/** A soldier standing still, facing west. */
const still = (s: Soldier) => () => new Map([[s.id, cmd({ aimAngle: Math.PI })]]);

describe("a sound is a place, a little off, and nobody's", () => {
  test("a shot heard out of sight goes into memory as a heard place within its doubt of the muzzle; the farther the ear, the less sure", () => {
    const sim = new Sim(ROOMS, { seed: 3, rules: { godMode: true } });
    // Two bots in the east room, 4 m and 8 m from a shooter behind the wall between the rooms; run a while first, so
    // their hearing has wandered off true.
    const near = bot(sim, 12.5, 2.5);
    const far = bot(sim, 16.5, 3.5);
    const shooter = addAt(sim, 8.5, 2.5, { team: 0, aim: Math.PI });
    const hold = () => new Map([[shooter.id, cmd({ aimAngle: Math.PI })], [near.id, cmd()], [far.id, cmd()]]);
    runTicks(sim, ticks(1.3), hold);
    const log = runTicks(sim, 1, () => new Map([[shooter.id, cmd({ aimAngle: Math.PI, buttons: BUTTON.Fire })], [near.id, cmd()], [far.id, cmd()]]));
    const shot = of(log, "shot")[0]!;
    // (Copies: the memory's own record is rewritten by the next sound.)
    const heard = [near, far].map((b) => ({ ...(leadAt(b) as HeardFact) }));
    for (const [i, b] of [near, far].entries()) {
      const h = heard[i]!;
      const d = Math.hypot(b.x - shot.x, b.y - shot.y);
      expect(isSight(leadAt(b)!)).toBe(false);
      expect(h).toMatchObject({ kind: "shot", at: sim.state.time });
      expect(h.r).toBeCloseTo(blurOf(d), 9);
      expect(Object.keys(h).sort()).toEqual(["at", "kind", "r", "x", "y"]);
      expect(Math.max(Math.abs(h.x - shot.x), Math.abs(h.y - shot.y))).toBeLessThanOrEqual(h.r);
      expect(b.bot).toMatchObject({ mode: "search", targetId: -1 });
      expect(b.bot!.memory.seen).toEqual([]);
    }
    expect(heard[1]!.r).toBeGreaterThan(heard[0]!.r * 1.5);
    // Each ear is off in its own way, and not exactly on the muzzle.
    const off = heard.map((h) => [h.x - shot.x, h.y - shot.y]);
    expect(off[0]).not.toEqual(off[1]);
    expect(Math.hypot(off[1]![0]!, off[1]![1]!)).toBeGreaterThan(0.01);
    // A moment later, another shot from the same spot: heard at nearly the same place (its hearing wanders slowly).
    runTicks(sim, ticks(0.25), hold);
    runTicks(sim, 1, () => new Map([[shooter.id, cmd({ aimAngle: Math.PI, buttons: BUTTON.Fire })], [near.id, cmd()], [far.id, cmd()]]));
    const again = leadAt(far) as HeardFact;
    expect(again.at).toBe(sim.state.time);
    expect(Math.hypot(again.x - heard[1]!.x, again.y - heard[1]!.y)).toBeLessThan(again.r * 0.5);
  });

  test("it goes to look, finds nothing, and gives up: a search times out", () => {
    const sim = arena();
    const b = bot(sim, 5.5, 2.5);
    const foe = addAt(sim, 22.5, 6.5, { team: 0, aim: Math.PI });
    runTicks(sim, 1, still(foe));
    makeNoise(sim, { x: 9.5, y: 10.5, reach: 12, by: foe.id, source: "test-clack" });
    expect(b.bot!.mode).toBe("search");
    const lead = leadAt(b)!;
    let nearest = Infinity;
    let searched = 0;
    for (let i = 0; i < ticks(BOT.searchTime + 3) && b.bot!.mode === "search"; i++) {
      runTicks(sim, 1, still(foe));
      nearest = Math.min(nearest, Math.hypot(b.x - lead.x, b.y - lead.y));
      searched++;
    }
    expect(nearest).toBeLessThan(1);
    expect(b.bot!.mode).toBe("patrol");
    expect(seconds(searched)).toBeLessThanOrEqual(BOT.searchTime + TICK_DT);
  });
});

describe("B1: an enemy that was only heard is never fired at", () => {
  test("a machine gunner suppresses where it last SAW its foe; a sound elsewhere neither moves its fire nor renews it", () => {
    for (const d of HEAVY) {
      const sim = arena({ botViewHalfWidth: 30, botViewHalfHeight: 12 });
      const b = bot(sim, 3.5, 6.5, { primary: d.id });
      const foe = addAt(sim, 10.5, 6.5, { team: 0, name: "target", aim: Math.PI });
      const engaged = shotsBy(runTicks(sim, ticks(2), still(foe)), b.id);
      expect({ id: d.id, engaged: engaged.length > 0 }).toEqual({ id: d.id, engaged: true });
      // The foe is gone behind the block in the middle; a third of a second later something clatters 5 m to the south.
      foe.x = 22.5;
      const t0 = sim.state.tick;
      const after = runTicks(sim, ticks(0.3), still(foe));
      makeNoise(sim, { x: 8.5, y: 11.5, reach: 20, by: foe.id, source: "test-clack" });
      after.push(...runTicks(sim, ticks(4), still(foe)));
      const shots = shotsBy(after, b.id);
      const window = d.bot!.suppress!;
      expect({ id: d.id, suppressing: shots.length > 3 }).toEqual({ id: d.id, suppressing: true });
      // Every round goes east, where the foe was seen — none toward the sound (south-east, 0.79 rad) —
      for (const e of shots) expect({ id: d.id, at: e.at, toSeen: Math.abs(e.angle) < 0.25 }).toEqual({ id: d.id, at: e.at, toSeen: true });
      // — and no longer than the hint says after it last saw him: the sound gave it no new window.
      expect({ id: d.id, stops: seconds(shots.at(-1)!.at - t0) <= window + 0.1 }).toEqual({ id: d.id, stops: true });
      // It heard it, all the same: that is where it goes to look next.
      expect(leadAt(b)).toMatchObject({ kind: "noise" });
    }
  });

  test("heard behind a wall and never seen: not one round, whatever it carries", () => {
    const guns = [...HEAVY.map((d) => d.id), "carbine", "scattergun", "longshot"];
    for (const gun of guns) {
      const sim = new Sim(ROOMS, { seed: 4, rules: { godMode: true } });
      const b = bot(sim, 14.5, 2.5, { primary: gun });
      const foe = addAt(sim, 6.5, 2.5, { team: 0, aim: Math.PI });
      const log = runTicks(sim, ticks(6), (i) => new Map([[foe.id, cmd({ aimAngle: Math.PI, moveY: i % 128 < 64 ? 1 : -1, buttons: i % 24 === 0 ? BUTTON.Fire : 0 })]]));
      expect(shotsBy(log, foe.id).length).toBeGreaterThan(8);
      expect({ gun, heard: b.bot!.memory.heard !== null, seen: b.bot!.memory.seen.length }).toEqual({ gun, heard: true, seen: 0 });
      expect({ gun, shots: shotsBy(log, b.id).length }).toEqual({ gun, shots: 0 });
    }
  });

  test("flashed on its way to a sound, it does not spray at the sound: a blind spray is for a foe it was fighting", () => {
    let sprayedAtFoe = 0;
    for (let seed = 1; seed <= 12; seed++) {
      // Going after a sound, never having seen anyone:
      const sim = arena({}, seed);
      const b = bot(sim, 5.5, 6.5);
      const foe = addAt(sim, 22.5, 6.5, { team: 0, aim: Math.PI });
      runTicks(sim, 1, still(foe));
      makeNoise(sim, { x: 9.5, y: 10.5, reach: 12, by: foe.id, source: "test-clack" });
      runTicks(sim, ticks(0.3), still(foe));
      expect(b.bot!.mode).toBe("search");
      setBlind(b, 1, 1.5);
      const log = runTicks(sim, ticks(1.5), still(foe));
      expect({ seed, shots: shotsBy(log, b.id).length }).toEqual({ seed, shots: 0 });
      // Fighting one it sees, it may still spray where it saw him (the flashbang's own tests hold the rest).
      const fight = arena({}, seed);
      const c = bot(fight, 5.5, 2.5);
      const seen = addAt(fight, 12.5, 2.5, { team: 0, aim: Math.PI });
      runTicks(fight, ticks(1), still(seen));
      setBlind(c, 1, 1.5);
      if (shotsBy(runTicks(fight, ticks(1.5), still(seen)), c.id).length > 0) sprayedAtFoe++;
    }
    expect(sprayedAtFoe).toBeGreaterThan(0);
  });

  test("a grenade goes only where it lost an enemy it saw: going after a sound, a Hard bot throws none — and still goes to look", () => {
    for (const level of ["hard", "expert"]) {
      const sim = new Sim(FIELD, { seed: 5, rules: { godMode: true, botDifficulty: level } });
      const b = bot(sim, 20.5, 20.5);
      const foe = addAt(sim, 50.5, 30.5, { team: 0, aim: Math.PI });
      expect(b.items.some((it) => it.def === "he" && it.count > 0)).toBe(true);
      runTicks(sim, 1, still(foe));
      makeNoise(sim, { x: 31.5, y: 20.5, reach: 15, by: foe.id, source: "test-clack" });
      const x0 = b.x;
      const log = runTicks(sim, ticks(4), still(foe));
      expect({ level, throws: of(log, "throw").filter((e) => e.soldierId === b.id).length }).toEqual({ level, throws: 0 });
      expect(b.x).toBeGreaterThan(x0 + 4);
    }
  });
});

describe("B2: a hit tells a bot which way, not where", () => {
  /** A bot facing east on the long range, hit once in the back by a rifle `dist` m west of it (`gun`: what fires). */
  function hitFrom(dist: number, gun: string, o: { silenced?: boolean } = {}) {
    const sim = new Sim(RANGE, { seed: 7, rules: { godMode: true } });
    const b = bot(sim, 46.5, 4.5);
    b.hp = 10_000;
    const shooter = addAt(sim, 46.5 - dist, 4.5, { team: 0, primary: gun });
    // Through its scope, if it has one: the round goes where it is aimed.
    if (ITEMS.get(gun).alt?.kind === "zoom") shooter.scope = 1;
    if (o.silenced !== undefined) expect(silencedShot({ weapon: gun, mode: held(shooter)!.mode })).toBe(o.silenced);
    const log = runTicks(sim, 4, (i) => new Map([[shooter.id, cmd({ aimAngle: 0, aimDist: dist, buttons: i === 0 ? BUTTON.Fire : 0 })], [b.id, cmd()]]));
    expect({ gun, dist, hits: of(log, "hit").filter((e) => e.targetId === b.id).length }).toEqual({ gun, dist, hits: 1 });
    return { sim, b, shooter, lead: leadAt(b) as HeardFact };
  }

  test("a hit from 40 m — past earshot of the shot — does not reveal the shooter's position: only a direction to look back along", () => {
    const { b, shooter, lead } = hitFrom(40, "longshot");
    expect(SENSES.hearShot).toBeLessThan(40);
    expect(b.bot).toMatchObject({ mode: "search", targetId: -1 });
    expect(b.bot!.memory.seen).toEqual([]);
    // What it has is a blow felt: a guess SENSES.hitGuess m back along it, as unsure as that is far.
    expect(lead).toMatchObject({ kind: "hit", r: SENSES.hitGuess });
    expect(Math.hypot(lead.x - b.x, lead.y - b.y)).toBeLessThan(SENSES.hitGuess + 0.5);
    expect(Math.hypot(lead.x - shooter.x, lead.y - shooter.y)).toBeGreaterThan(30);
    // The right way all the same: toward the shooter, not away.
    expect(lead.x).toBeLessThan(b.x - 5);
  });

  test("when the shot itself was heard, the hit adds nothing: the bot goes by the sound of the shot", () => {
    const { b, shooter, lead } = hitFrom(20, "longshot");
    expect(lead.kind).toBe("shot");
    // (As unsure as a sound from the muzzle, half a metre nearer than the shooter, is.)
    expect(Math.abs(lead.r - blurOf(Math.hypot(b.x - shooter.x, b.y - shooter.y)))).toBeLessThan(0.1);
    expect(Math.hypot(lead.x - shooter.x, lead.y - shooter.y)).toBeLessThan(lead.r * 1.5 + 1);
  });

  test("a suppressed shot is heard only close by: hit from 20 m by one, the bot again knows only which way", () => {
    const { b, shooter, lead } = hitFrom(20, "mp5sd", { silenced: true });
    expect(SENSES.hearSilenced).toBeLessThan(20);
    expect(lead).toMatchObject({ kind: "hit", r: SENSES.hitGuess });
    expect(Math.hypot(lead.x - shooter.x, lead.y - shooter.y)).toBeGreaterThan(10);
    expect(lead.x).toBeLessThan(b.x - 5);
  });

  test("a beam on it: within earshot of its hum the bot goes by the hum all along; out of it, by the blows' direction — never both in turn", () => {
    /** The kinds of what leads a bot held under a laser from `dist` m for a second (a pulse of damage every 4 ticks, a hum every 8). */
    const under = (dist: number): string[] => {
      const sim = new Sim(RANGE, { seed: 7, rules: { godMode: true } });
      const b = bot(sim, 46.5, 4.5);
      b.hp = 100_000;
      const shooter = addAt(sim, 46.5 - dist, 4.5, { team: 0 });
      arm(sim, shooter, "laser-rifle");
      const kinds: string[] = [];
      for (let i = 0; i < ticks(1); i++) {
        const log = runTicks(sim, 1, () => new Map([[shooter.id, cmd({ aimAngle: 0, aimDist: dist, buttons: BUTTON.Fire })], [b.id, cmd()]]));
        if (kinds.length > 0 || of(log, "hit").some((e) => e.targetId === b.id)) kinds.push((leadAt(b) as HeardFact).kind);
      }
      expect(kinds.length).toBeGreaterThan(ticks(0.5));
      return kinds;
    };
    expect(ITEMS.get("laser-rifle").fire).toMatchObject({ kind: "beam", heard: 20 });
    // 12 m off: after the first hum (at most 8 ticks in), the hum leads on every tick — the blows between two hums do not take over.
    const near = under(12);
    expect(new Set(near.slice(8))).toEqual(new Set(["beam"]));
    // 30 m off, out of earshot of the hum: only which way the blows come from.
    expect(new Set(under(30))).toEqual(new Set(["hit"]));
  });

  test("hit again and again from far off, it works its way toward the shooter a guess at a time, and fires at nothing it does not see", () => {
    const sim = new Sim(RANGE, { seed: 7, rules: { godMode: true } });
    const b = bot(sim, 46.5, 4.5);
    b.hp = 100_000;
    const shooter = addAt(sim, 3.5, 4.5, { team: 0, primary: "longshot" });
    shooter.scope = 1;
    const log: Logged[] = [];
    let nearest = Infinity;
    for (let i = 0; i < ticks(6); i++) {
      const aim = Math.atan2(b.y - shooter.y, b.x - shooter.x);
      log.push(...runTicks(sim, 1, () => new Map([[shooter.id, cmd({ aimAngle: aim, aimDist: 40, buttons: i % 100 === 0 ? BUTTON.Fire : 0 })]])));
      const lead = leadAt(b);
      // While the shooter is past earshot, nothing the bot knows is near him.
      if (lead && Math.hypot(b.x - shooter.x, b.y - shooter.y) > SENSES.hearShot + 1) nearest = Math.min(nearest, Math.hypot(lead.x - shooter.x, lead.y - shooter.y));
      if (!inBotView(b, sim.rules, shooter.x, shooter.y)) expect({ tick: sim.state.tick, shots: shotsBy(sim.log.map((e) => ({ ...e, at: sim.state.tick })), b.id).length }).toEqual({ tick: sim.state.tick, shots: 0 });
    }
    expect(of(log, "hit").filter((e) => e.targetId === b.id).length).toBeGreaterThan(1);
    expect(nearest).toBeGreaterThan(SENSES.hearShot - SENSES.hitGuess - 2);
    // It came on, toward the fire.
    expect(b.x).toBeLessThan(46.5 - SENSES.hitGuess);
  });
});

describe("B3: the launcher choice ignores unseen enemies", () => {
  /** A bot in the east room with a carbine in hand and a grenade launcher on its back; `foes` stand still. */
  function withLauncher(place: (sim: Sim) => Soldier[]) {
    const sim = new Sim(ROOMS, { seed: 5, rules: { godMode: true, botsCrouch: false } });
    const b = bot(sim, 18.5, 2.5, { aim: Math.PI, primary: "carbine" });
    arm(sim, b, "m32");
    raise(b, "carbine");
    const foes = place(sim);
    const log = runTicks(sim, ticks(3), () => new Map(foes.map((f) => [f.id, cmd({ aimAngle: 0 })])));
    return { sim, b, foes, launches: of(log, "launch").filter((e) => e.soldierId === b.id), rifle: shotsBy(log, b.id).filter((e) => e.weapon === "carbine") };
  }

  test("one foe in sight and another within the blast but behind a wall: no group — it keeps its rifle", () => {
    const splash = ITEMS.get("m32").bot!.splash!;
    expect(splash.group).toBe(2);
    // The second stands 2 m from the first, in the sealed room next door: nobody on the bot's side has seen him.
    const { sim, b, foes, launches, rifle } = withLauncher((sim) => [addAt(sim, 11.5, 2.5, { team: 0 }), addAt(sim, 9.5, 2.5, { team: 0 })]);
    expect(Math.hypot(foes[0]!.x - foes[1]!.x, foes[0]!.y - foes[1]!.y)).toBeLessThan(splash.radius);
    expect([canSee(sim, b, foes[0]!), canSee(sim, b, foes[1]!)]).toEqual([true, false]);
    expect(launches).toHaveLength(0);
    expect(rifle.length).toBeGreaterThan(0);
    expect(held(b)?.def).toBe("carbine");
  });

  test("the same two both in its sight are a group: it takes the launcher up", () => {
    const { sim, b, foes, launches } = withLauncher((sim) => [addAt(sim, 11.5, 2.5, { team: 0 }), addAt(sim, 12.2, 3.9, { team: 0 })]);
    expect([canSee(sim, b, foes[0]!), canSee(sim, b, foes[1]!)]).toEqual([true, true]);
    expect(launches.length).toBeGreaterThan(0);
    expect(launches[0]!.item).toBe("m32");
  });
});

describe("B5: a drone is shot at only when seen", () => {
  /** A hostile drone hovering over (50.5, 10.5), its pilot 30 m off to the west, and a bot `south` m south of it. */
  function under(south: number, o: { roofed?: boolean } = {}) {
    const sim = droneSim({ rules: { godMode: true, botsAi: true } });
    const pilot = pilotAt(sim, 20.5, 10.5, 0);
    const e = launchKit(sim, pilot);
    flyFor(sim, pilot, fly(pilot, 0, 0), 4);
    Object.assign(e, o.roofed ? { x: ARCADE.x0 + 3.5, y: ARCADE.y0 - south } : { x: 50.5, y: 10.5 }, { vx: 0, vy: 0 });
    flyFor(sim, pilot, fly(pilot, 0, 0), 0.1);
    const b = o.roofed ? bot(sim, ARCADE.x0 + 3.5, ARCADE.y0 + 2.5, { aim: -Math.PI / 2 }) : bot(sim, 50.5, 10.5 + south, { aim: -Math.PI / 2 });
    return { sim, pilot, e, b };
  }
  const QUAD = DRONES.get("quad");

  /** Run up to `secs` while the drone lives; rounds fired without it in sight, and with. */
  function watch(t: ReturnType<typeof under>, secs: number) {
    const { sim, pilot, e, b } = t;
    let unseen = 0;
    let seen = 0;
    let sawIt = false;
    let sawLast = false;
    for (let i = 0; i < ticks(secs); i++) {
      // Once it is destroyed, the bot may fairly engage its pilot: those shots are not aimed at this drone.
      if (e.hp <= 0) break;
      // What the bot sees as it thinks: the state before the step.
      const sees = canSeePoint(sim, b, e.x, e.y, e.z);
      sawIt ||= sees;
      const fired = shotsBy(runTicks(sim, 1, () => new Map([[pilot.id, fly(pilot, 0, 0)]])), b.id).length;
      // (A round may leave the tick after the thought that pulled the trigger.)
      if (sees || sawLast) seen += fired;
      else unseen += fired;
      sawLast = sees;
    }
    return { unseen, seen, sawIt };
  }

  test("a drone it hears but cannot see — in earshot, off its screen — draws no fire; it goes to look, and shoots once it sees it", () => {
    const t = under(14);
    const { sim, e, b } = t;
    // In earshot (20 m through the air), off its screen whichever way it leans (7.5 m each way, 5 m of lean at most).
    expect(Math.hypot(14, e.z - 1.6)).toBeLessThan(DRONE_SENSE.hearing);
    expect(canSeePoint(sim, b, e.x, e.y, e.z)).toBe(false);
    expect(droneThreat(sim, b)).toBeNull();
    // Until its buzz reaches the bot (told every DRONE_SENSE.every ticks): nothing fired.
    let waited = 0;
    while (b.bot!.memory.heard === null && waited++ < DRONE_SENSE.every) expect(watch(t, TICK_DT).unseen).toBe(0);
    // It heard it: a sound in its memory, a place to walk to — nobody's, and nothing to shoot at.
    expect(b.bot!.mode).toBe("search");
    expect(leadAt(b)).toMatchObject({ kind: "drone" });
    expect(b.bot!.memory.seen).toEqual([]);
    // It walks under it, sees it, and only then shoots — and hits it.
    const then = watch(t, 10);
    expect(then.unseen).toBe(0);
    expect(then.sawIt).toBe(true);
    expect(then.seen).toBeGreaterThan(0);
    expect(e.hp).toBeLessThan(QUAD.hp);
  });

  test("under a roof the drone overhead is no target, and never fired at unseen; from the open, in its sight, it is shot at at once", () => {
    const roofed = under(3, { roofed: true });
    expect(canSeePoint(roofed.sim, roofed.b, roofed.e.x, roofed.e.y, roofed.e.z)).toBe(false);
    expect(droneThreat(roofed.sim, roofed.b)).toBeNull();
    // (It may walk out from under the roof and see it: every round it fires is at a drone in its sight.)
    expect(watch(roofed, 4).unseen).toBe(0);
    const open = under(6);
    expect(droneThreat(open.sim, open.b)).toBe(open.e);
    const fight = watch(open, 3);
    expect([fight.unseen, fight.seen > 0]).toEqual([0, true]);
  });
});

/** The guns a test of "whatever it carries" names exist (a renamed item would make the loop above test nothing). */
test("the guns named above are items", () => {
  for (const id of ["carbine", "scattergun", "longshot", "mp5sd"]) expect(ITEMS.find(id)?.id).toBe(id);
});
