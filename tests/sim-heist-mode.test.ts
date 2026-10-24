/**
 * The heist (docs/plan M14; sim/teams/mode-heist.ts and sim/heist/): thieves
 * against guards at night on its test map — the mode's teams, rules, loadouts
 * and posts; a heist played from the gate to the safe and back by scripted
 * commands (won); a thief tased and cuffed by a scripted guard (lost); the
 * alarm's clock and the phases; the score and its stars; and two runs of one
 * seed hashing the same, tick for tick.
 */
import { describe, expect, test } from "bun:test";
import { mapForMode } from "../src/maps";
import { DEPOT, DEPOT_SPOTS, POSTS } from "../src/maps/depot";
import { HEIST_SPOTS, HEIST_TEST } from "../src/maps/heist-test";
import { AREA } from "../src/sim/areas/area";
import { BUTTON, type Command } from "../src/sim/command";
import { applyDamage } from "../src/sim/damage/damage";
import { isHeld, statusOf } from "../src/sim/damage/status";
import { ALARM, reportSight, reportSuspicion } from "../src/sim/heist/alarm";
import { CUFFS } from "../src/sim/heist/cuffs";
import { carriedBy, LOOT } from "../src/sim/heist/loot";
import { SAFE } from "../src/sim/heist/safe";
import { brainOf } from "../src/sim/brains";
import { LEAVE, starsOf } from "../src/sim/heist/score";
import { alarmLeft, heistOf, heistTime } from "../src/sim/heist/state";
import { HEIST_OBJECTIVE, HEIST_PHASE, HEIST_RESULT, HEIST_SIDE, type HeistState } from "../src/sim/heist/types";
import { parseMap } from "../src/sim/map-parser";
import { createMatch } from "../src/sim/recipe";
import { Sim, type SimOptions } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { HEIST, HEIST_NIGHT, HEIST_OPTIONS } from "../src/sim/teams/mode-heist";
import { modes } from "../src/sim/teams/modes";
import { REL } from "../src/sim/teams/teams";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { onAim } from "./grid-fixtures";

const MAP = parseMap(HEIST_TEST);
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

interface Heist {
  sim: Sim;
  thief: Soldier;
  yard: Soldier;
  hall: Soldier;
  st: HeistState;
}

/**
 * A heist on the test map: one thief (the player's place) and a guard at each post — who stand there (`guardsAi` 0:
 * the mode's own rules are asked here, by scripted commands; the guards' brain is tests/sim-guards-*.test.ts) unless
 * the options say otherwise.
 */
function heist(opts: SimOptions = {}): Heist {
  const sim = new Sim(MAP, { seed: 11, mode: "heist", ...opts, modeOptions: { guardsAi: 0, ...opts.modeOptions } });
  const thief = sim.addSoldier({ name: "Thief", team: HEIST_SIDE.Thieves });
  const yard = sim.addSoldier({ name: "Mason", team: HEIST_SIDE.Guards, isBot: true });
  const hall = sim.addSoldier({ name: "Ortiz", team: HEIST_SIDE.Guards, isBot: true });
  return { sim, thief, yard, hall, st: heistOf(sim.state)! };
}

/** Put a soldier somewhere at rest (a test's hand: where the script would have walked it). */
function put(s: Soldier, at: { x: number; y: number }, aim = s.aim): void {
  s.x = at.x;
  s.y = at.y;
  s.vx = 0;
  s.vy = 0;
  s.aim = aim;
}

const heistLog = (log: readonly Logged[]) => of(log, "heist").map((e) => e.what);

type Point = { readonly x: number; readonly y: number };

/**
 * Walk `s` in straight legs through `points`, at a run or (`walking`) a walk, facing the way it goes — until it is
 * there, or the heist is over (play is held then); everyone else gets no command. The events of the walk.
 */
function walk(sim: Sim, s: Soldier, points: readonly Point[], walking = false): Logged[] {
  const out: Logged[] = [];
  const over = (): boolean => heistOf(sim.state)?.result !== HEIST_RESULT.Playing;
  for (const p of points) {
    for (let i = 0; Math.hypot(p.x - s.x, p.y - s.y) > 0.12 && !over(); i++) {
      if (i > ticks(20)) throw new Error(`stuck on the way to ${p.x}, ${p.y} at ${s.x.toFixed(2)}, ${s.y.toFixed(2)}`);
      const dx = p.x - s.x;
      const dy = p.y - s.y;
      const d = Math.hypot(dx, dy);
      // Ease in over the last half metre, so it stops on the point.
      const k = Math.min(1, d / 0.5);
      const c: Command = cmd({ moveX: (dx / d) * k, moveY: (dy / d) * k, aimAngle: Math.atan2(dy, dx), buttons: walking ? BUTTON.Walk : 0 });
      out.push(...runTicks(sim, 1, () => new Map([[s.id, c]])));
    }
  }
  // At the way out with the loot secured: he stands there until the thieves are away (sim/heist/score.ts LEAVE).
  if ((heistOf(sim.state)?.secured ?? 0) > 0) for (let i = 0; i < ticks(LEAVE + 0.5) && !over(); i++) out.push(...runTicks(sim, 1, () => new Map([[s.id, cmd()]])));
  return out;
}

const holdUse = (sim: Sim, s: Soldier, seconds: number, aim = s.aim): Logged[] => runTicks(sim, ticks(seconds), () => new Map([[s.id, cmd({ aimAngle: aim, buttons: BUTTON.Use })]]));
const idle = (sim: Sim, seconds: number): Logged[] => runTicks(sim, ticks(seconds));

/** The side door's route in: round the south of the office, through the south room and the hall, to the safe. */
const WAY_IN: readonly Point[] = [
  { x: 14.5, y: 15.5 },
  { x: 27.5, y: 15.5 },
  HEIST_SPOTS.sideDoor,
  { x: 27.5, y: 11.5 },
  { x: 25.8, y: 8.6 },
  { x: 25.8, y: 7.5 },
  HEIST_SPOTS.safeDoor,
  { x: 30.5, y: 7.5 },
  HEIST_SPOTS.atSafe,
];
/** The same way back, and across the yard to the middle of the way out. */
const WAY_OUT: readonly Point[] = [...WAY_IN].reverse().slice(1).concat([{ x: 8.5, y: 11.5 }, HEIST_SPOTS.wayOut]);

/** The whole job by script: in by the side door, the safe's lock worked, the loot taken, out by the gate. */
function job(h: Heist): Logged[] {
  const { sim, thief } = h;
  const log = walk(sim, thief, WAY_IN);
  log.push(...holdUse(sim, thief, 8.1, 0));
  log.push(...runTicks(sim, 1, () => new Map([[thief.id, cmd()]])));
  log.push(...runTicks(sim, 2, (i) => new Map([[thief.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]])));
  log.push(...walk(sim, thief, WAY_OUT));
  return log;
}

describe("the heist mode", () => {
  test("is a mode of the game: thieves against guards, at night, one life each, the guards with a brain of their own", () => {
    expect(modes().heist).toBe(HEIST as never);
    expect(HEIST.teams).toEqual(["thieves", "guards"]);
    expect(HEIST.options).toEqual(HEIST_OPTIONS);
    // The guards think unless a match says otherwise, with the guard brain (sim/brains.ts); a thief is nobody's bot.
    expect(HEIST_OPTIONS).toEqual({ alarmTime: 60, guardsAi: 1, policeTime: 90, shuffle: 0 });
    const { sim, thief, yard, hall, st } = heist();
    expect([brainOf(sim, yard).id, brainOf(sim, hall).id, brainOf(sim, thief).id]).toEqual(["guard", "guard", "soldier"]);
    expect(sim.state.teams.map((t) => t.def)).toEqual(["thieves", "guards"]);
    expect(sim.state.relations).toEqual([REL.Ally, REL.Enemy, REL.Enemy, REL.Ally]);
    // Night with a sliver of moon — the mode's own environment, and the rules that follow from it: past six metres
    // only what is lit is seen. One smoke is one smoke; no protection.
    expect(HEIST.env).toEqual(HEIST_NIGHT);
    expect(sim.state.env).toMatchObject({ hour: 1, moonlight: 0.15 });
    expect(sim.rules).toMatchObject({ dark: 1, botFlashlights: true, infiniteAmmo: false, spawnProtection: 0 });
    expect(sim.rules.gloom).toBeCloseTo(0.85, 12);
    expect(st).toMatchObject({ phase: HEIST_PHASE.Stealth, alarmUntil: -1, alarmTime: 60, objective: HEIST_OBJECTIVE.Safe, result: "", loot: 0, alarms: 0, seen: 0, stars: 0, caught: [], winner: -1, guardsAi: 0 });
    // What each carries: no weapon for the thief — his sap (a takedown from behind, in hand), a smoke, three noise
    // makers, his lockpick and the flashlight on his shoulder. A guard his taser, keys, cuffs and duty flashlight (a stronger lamp).
    expect(thief.items.map((it) => [it.def, it.count])).toEqual([["sap", 1], ["smoke", 1], ["noise-maker", 3], ["lockpick", 1], ["flashlight", 1]]);
    expect(thief.hand).toBe(thief.items[0]!.uid);
    // (The cuffs in the kit pouch, key 7 — a category before the equipment's: tests/sandbox-cuffs.test.ts.)
    expect(yard.items.map((it) => it.def)).toEqual(["taser", "cuffs", "keys", "duty-flashlight"]);
    expect(yard.hand).toBe(yard.items[0]!.uid);
    // Where they start: the thief on the driveway inside the gate, the guards at the map's posts, facing as posted.
    expect([thief.x, thief.y]).toEqual([HEIST_SPOTS.start.x, HEIST_SPOTS.start.y]);
    expect([yard.x, yard.y, yard.aim]).toEqual([HEIST_SPOTS.yardPost.x, HEIST_SPOTS.yardPost.y, Math.PI]);
    expect([hall.x, hall.y, hall.aim]).toEqual([HEIST_SPOTS.hallPost.x, HEIST_SPOTS.hallPost.y, Math.PI]);
    // One more guard than posts stands at his team's spawn point.
    const spare = sim.addSoldier({ name: "Reyes", team: HEIST_SIDE.Guards, isBot: true });
    expect([spare.x, spare.y]).toEqual([21.5, 12.5]);
    // The way out is marked where the map put it, the safe shut in its room.
    const [zone] = sim.world.all(AREA);
    expect(zone).toMatchObject({ def: "extraction", x: HEIST_SPOTS.wayOut.x, y: HEIST_SPOTS.wayOut.y, radius: HEIST_SPOTS.wayOut.radius });
    expect(st.zones).toEqual([zone!.id]);
    expect(sim.world.all(SAFE)[0]).toMatchObject({ x: HEIST_SPOTS.safe.x, y: HEIST_SPOTS.safe.y, open: false });
  });

  test("a match of it opens on its own map — its level, the Depot — with a guard at each post, in its own night — unless its host says otherwise", () => {
    expect([HEIST.map, HEIST.bots]).toEqual(["depot", [0, 5]]);
    expect(mapForMode("heist")).toBe(DEPOT);
    const { sim, players } = createMatch({ mode: "heist", map: mapForMode("heist"), options: { players: [{ name: "Player", team: HEIST_SIDE.Thieves }] } });
    expect(sim.state.soldiers.map((s) => [s.team, s.isBot, s.x, s.y])).toEqual([
      [HEIST_SIDE.Thieves, false, DEPOT_SPOTS.start.x, DEPOT_SPOTS.start.y],
      ...POSTS.map((p) => [HEIST_SIDE.Guards, true, p.at.x, p.at.y]),
    ]);
    expect(players).toEqual([sim.state.soldiers[0]!.id]);
    expect(sim.state.env).toMatchObject({ hour: 1, moonlight: 0.15 });
    expect(sim.rules).toMatchObject({ dark: 1, botFlashlights: true, infiniteAmmo: false, spawnProtection: 0 });
    // A host's own hour and moon go over the mode's: a heist as the night falls, under a half moon.
    const dusk = createMatch({ mode: "heist", map: mapForMode("heist"), options: { hour: 20, moonlight: 0.5 } }).sim;
    expect(dusk.state.env).toMatchObject({ hour: 20, moonlight: 0.5 });
    expect(dusk.rules.gloom).toBeLessThan(0.5);
  });

  test("the option takes the guards' AI away: they stand at their posts, their flashlights on; with it they walk their routes", () => {
    const still = heist();
    expect(still.st.guardsAi).toBe(0);
    idle(still.sim, 6);
    expect([still.yard.x, still.yard.y, still.yard.aim]).toEqual([HEIST_SPOTS.yardPost.x, HEIST_SPOTS.yardPost.y, onAim(Math.PI)]);
    expect([still.yard.flashlight, still.hall.flashlight]).toEqual([true, true]);
    expect(still.thief.flashlight).toBe(false);
    // A command given to one drives him all the same (the tests' and a server's hand).
    runTicks(still.sim, ticks(1), () => new Map([[still.yard.id, cmd({ moveX: -1, aimAngle: Math.PI })]]));
    expect(still.yard.x).toBeLessThan(HEIST_SPOTS.yardPost.x - 2);
    const thinking = heist({ modeOptions: { guardsAi: 1 } });
    expect(thinking.st.guardsAi).toBe(1);
    idle(thinking.sim, 6);
    const posts = [HEIST_SPOTS.yardPost, HEIST_SPOTS.hallPost];
    expect([thinking.yard, thinking.hall].map((g, i) => Math.hypot(g.x - posts[i]!.x, g.y - posts[i]!.y) > 0.5)).toEqual([true, true]);
  });

  test("a job done by script — in by the side door, the lock, the loot, out by the gate — is won, clean: three stars", () => {
    const h = heist();
    const { sim, thief, st } = h;
    const log = job(h);
    expect(heistLog(log)).toEqual(["safe", "loot", "secured", "won"]);
    // The bag secured as he stepped into the way out — gone, and its worth counted —; LEAVE s standing there, away.
    const secured = of(log, "heist").find((e) => e.what === "secured")!;
    const won = of(log, "heist").find((e) => e.what === "won")!;
    expect(secured).toMatchObject({ by: thief.id, value: 20000, note: "loot-bag" });
    expect(won.at - secured.at).toBeGreaterThanOrEqual(ticks(LEAVE));
    expect(won).toMatchObject({ by: thief.id, entityId: st.zones[0], value: 3, phase: HEIST_PHASE.Stealth });
    expect(st).toMatchObject({ result: HEIST_RESULT.Won, winner: thief.id, loot: 1, money: 20000, secured: 1, alarms: 0, seen: 0, stars: 3, phase: HEIST_PHASE.Stealth });
    expect(st.endedAt).toBe(sim.state.time);
    expect(heistTime(sim.state.time + 5, st)).toBe(st.endedAt - st.startedAt);
    expect(heistTime(sim.state.time, st)).toBeGreaterThan(20);
    // He ran under the load: heard further than a step, again and again on the way out.
    expect(of(log, "noise").filter((e) => e.source === "loot-bag").length).toBeGreaterThan(4);
    // It is over: play is held — nobody moves, whatever is pressed.
    const at = [thief.x, thief.y];
    runTicks(sim, ticks(1), () => new Map([[thief.id, cmd({ moveX: 1 })]]));
    expect([thief.x, thief.y]).toEqual(at);
    expect(heistLog(runTicks(sim, ticks(2)))).toEqual([]);
  });

  test("the loot must be on his back and he in play: the way out alone, or the loot elsewhere, wins nothing", () => {
    const { sim, thief, st } = heist();
    // He starts in the way out, empty-handed: nothing.
    idle(sim, 1);
    expect(st.result).toBe("");
    expect(st.objective).toBe(HEIST_OBJECTIVE.Safe);
    // The lock worked, the bag taken — and put down outside the office: still nothing, though he stands in the way out.
    put(thief, HEIST_SPOTS.atSafe, 0);
    holdUse(sim, thief, 8.1, 0);
    expect(st.objective).toBe(HEIST_OBJECTIVE.Loot);
    runTicks(sim, 3, (i) => new Map([[thief.id, cmd({ buttons: i === 1 ? BUTTON.Use : 0 })]]));
    expect(carriedBy(sim, thief.id)).not.toBeNull();
    expect([st.loot, st.objective]).toEqual([1, HEIST_OBJECTIVE.Out]);
    put(thief, HEIST_SPOTS.frontDoor, Math.PI);
    runTicks(sim, 2, (i) => new Map([[thief.id, cmd({ aimAngle: Math.PI, buttons: i === 0 ? BUTTON.Drop : 0 })]]));
    expect(carriedBy(sim, thief.id)).toBeNull();
    put(thief, HEIST_SPOTS.wayOut);
    idle(sim, 1);
    expect(st.result).toBe("");
    // The score still counts the bag as lifted; it is to be taken up again.
    expect([st.loot, st.objective]).toEqual([1, HEIST_OBJECTIVE.Loot]);
  });

  test("a thief tased and cuffed by a guard is caught: out of play, his loot on the floor — the last one, and it is lost", () => {
    const { sim, thief, yard, st } = heist();
    put(thief, HEIST_SPOTS.atSafe, 0);
    holdUse(sim, thief, 8.1, 0);
    runTicks(sim, 3, (i) => new Map([[thief.id, cmd({ buttons: i === 1 ? BUTTON.Use : 0 })]]));
    expect(carriedBy(sim, thief.id)).not.toBeNull();
    // The guard is driven by script: four metres off, he fires his taser, runs in, and holds E over the thief.
    put(thief, { x: 12.5, y: 18.5 }, 0);
    put(yard, { x: 16.5, y: 18.5 }, Math.PI);
    idle(sim, 0.1);
    const shot = runTicks(sim, ticks(0.4), (i) => new Map([[yard.id, cmd({ aimAngle: Math.PI, aimDist: 4, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(of(shot, "tase").map((e) => [e.targetId, e.hold])).toEqual([[thief.id, 3]]);
    expect(isHeld(thief)).toBe(true);
    walk(sim, yard, [{ x: 13.6, y: 18.5 }]);
    const cuff = holdUse(sim, yard, 2.1, Math.PI);
    expect(heistLog(cuff)).toEqual(["cuffing", "caught", "lootDropped", "lost"]);
    expect(st).toMatchObject({ result: HEIST_RESULT.Lost, caught: [thief.id], winner: -1, stars: 0, loot: 1 });
    const lost = of(cuff, "heist").find((e) => e.what === "lost")!;
    expect(lost).toMatchObject({ by: yard.id, target: thief.id, entityId: sim.world.all(CUFFS)[0]!.id });
    expect(statusOf(thief, "cuffed")?.amount).toBe(1);
    const [bag] = sim.world.all(LOOT);
    expect(bag).toMatchObject({ carrier: -1, x: thief.x, y: thief.y });
    // Nobody comes back: it stays lost.
    idle(sim, 5);
    expect(thief.alive && isHeld(thief)).toBe(true);
    expect(st.result).toBe(HEIST_RESULT.Lost);
  });

  test("two thieves: one caught, the heist goes on; the other getting out with the loot wins it", () => {
    const { sim, thief, yard, st } = heist();
    const second = sim.addSoldier({ name: "Wren", team: HEIST_SIDE.Thieves });
    put(second, { x: 12.5, y: 18.5 }, 0);
    put(yard, { x: 13.6, y: 18.5 }, Math.PI);
    idle(sim, 0.1);
    runTicks(sim, ticks(0.3), (i) => new Map([[yard.id, cmd({ aimAngle: Math.PI, aimDist: 1.1, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(isHeld(second)).toBe(true);
    const cuff = holdUse(sim, yard, 2.1, Math.PI);
    expect(heistLog(cuff)).toEqual(["cuffing", "caught"]);
    expect(st).toMatchObject({ result: "", caught: [second.id] });
    put(thief, HEIST_SPOTS.atSafe, 0);
    holdUse(sim, thief, 8.1, 0);
    runTicks(sim, 3, (i) => new Map([[thief.id, cmd({ buttons: i === 1 ? BUTTON.Use : 0 })]]));
    put(thief, { x: 8.5, y: 11.5 }, Math.PI);
    const out = walk(sim, thief, [HEIST_SPOTS.wayOut]);
    expect(heistLog(out).at(-1)).toBe("won");
    expect(st).toMatchObject({ result: HEIST_RESULT.Won, winner: thief.id, caught: [second.id] });
  });

  test("nobody comes back: a thief killed stays down, and with none left the heist is lost", () => {
    const { sim, thief, st } = heist();
    applyDamage(sim, thief.id, blow({ damage: 500 }));
    const log = idle(sim, 0.1);
    expect(heistLog(log)).toEqual(["lost"]);
    expect(of(log, "heist")[0]).toMatchObject({ by: -1, target: -1 });
    idle(sim, 8);
    expect(thief.alive).toBe(false);
    expect(st).toMatchObject({ result: HEIST_RESULT.Lost, caught: [], stars: 0 });
  });
});

describe("the alarm", () => {
  test("a clear sight raises it: the phase, its clock of a minute, the count — and where the thief was seen", () => {
    const { sim, thief, yard, st } = heist();
    idle(sim, 1);
    expect(reportSight(sim, yard.id, thief.id)).toBe(true);
    expect(st).toMatchObject({ phase: HEIST_PHASE.Alarm, alarms: 1, seen: 1, seenX: thief.x, seenY: thief.y, seenId: thief.id, seenBy: yard.id, seenAt: sim.state.time });
    expect(st.alarmUntil).toBe(sim.state.time + 60);
    expect(alarmLeft(sim.state.time, st)).toBe(60);
    expect(sim.log.filter((e) => e.type === "heist").map((e) => (e.type === "heist" ? [e.what, e.phase, e.note, e.by, e.target] : []))).toEqual([
      ["sighted", HEIST_PHASE.Stealth, "", yard.id, thief.id],
      ["phase", HEIST_PHASE.Alarm, HEIST_PHASE.Stealth, yard.id, thief.id],
      // The first alarm calls the police (sim/heist/police.ts).
      ["police", HEIST_PHASE.Alarm, "called", -1, -1],
    ]);
  });

  test("a guard who keeps a thief in view reports every tick and counts once; the clock only runs down once he loses him", () => {
    const { sim, thief, hall, st } = heist();
    const log: Logged[] = [];
    for (let i = 0; i < ticks(5); i++) {
      reportSight(sim, hall.id, thief.id);
      log.push(...runTicks(sim, 1));
    }
    expect([st.alarms, st.seen]).toEqual([1, 1]);
    expect(alarmLeft(sim.state.time, st)).toBeCloseTo(60 - TICK_DT, 9);
    expect(heistLog(log)).toEqual([]);
    // Lost for longer than the gap, then seen again: a new sight, the same alarm, its clock from the top.
    idle(sim, ALARM.sightGap + 0.5);
    expect(alarmLeft(sim.state.time, st)).toBeCloseTo(60 - TICK_DT - ALARM.sightGap - 0.5, 6);
    expect(reportSight(sim, hall.id, thief.id)).toBe(true);
    expect([st.alarms, st.seen, alarmLeft(sim.state.time, st)]).toEqual([1, 2, 60]);
    // Within the gap it is the same sight going on.
    idle(sim, 1);
    expect(reportSight(sim, hall.id, thief.id)).toBe(false);
    expect(st.seen).toBe(2);
  });

  test("its clock run out, the guards stay wary: caution — and the next clear sight raises a second alarm", () => {
    const { sim, thief, yard, st } = heist({ modeOptions: { alarmTime: 5 } });
    expect(st.alarmTime).toBe(5);
    reportSight(sim, yard.id, thief.id);
    expect(heistLog(idle(sim, 4.9))).toEqual([]);
    expect(st.phase).toBe(HEIST_PHASE.Alarm);
    const out = idle(sim, 0.2);
    expect(of(out, "heist").map((e) => [e.what, e.phase, e.note, e.by])).toEqual([["phase", HEIST_PHASE.Caution, HEIST_PHASE.Alarm, -1]]);
    expect(st).toMatchObject({ phase: HEIST_PHASE.Caution, alarmUntil: -1, alarms: 1 });
    expect(alarmLeft(sim.state.time, st)).toBe(0);
    // Caution lasts: nothing brings stealth back.
    idle(sim, 30);
    expect(st.phase).toBe(HEIST_PHASE.Caution);
    reportSight(sim, yard.id, thief.id);
    expect(st).toMatchObject({ phase: HEIST_PHASE.Alarm, alarms: 2, seen: 2 });
  });

  test("something suspicious raises nothing: it is kept — the last eight — and said", () => {
    const { sim, yard, st } = heist();
    expect(reportSuspicion(sim, yard.id, 12.5, 9.5, "noise")).toBe(true);
    expect(st.suspicions).toEqual([{ x: 12.5, y: 9.5, at: sim.state.time, by: yard.id, why: "noise" }]);
    expect(st.phase).toBe(HEIST_PHASE.Stealth);
    const said = sim.log.at(-1)!;
    expect(said.type === "heist" && [said.what, said.note, said.by, said.x, said.y]).toEqual(["suspicious", "noise", yard.id, 12.5, 9.5]);
    for (let i = 0; i < 10; i++) reportSuspicion(sim, yard.id, i, 2, "glimpse");
    expect(st.suspicions.length).toBe(ALARM.suspicions);
    expect(st.suspicions.map((s) => s.x)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    expect([st.alarms, st.seen]).toEqual([0, 0]);
  });

  test("only a living guard's report of a thief in play counts", () => {
    const { sim, thief, yard, hall, st } = heist();
    // A thief does not raise the alarm on a guard, nor a guard on a guard, nor anyone on nobody.
    expect(reportSight(sim, thief.id, yard.id)).toBe(false);
    expect(reportSight(sim, yard.id, hall.id)).toBe(false);
    expect(reportSight(sim, yard.id, 999)).toBe(false);
    expect(reportSight(sim, 999, thief.id)).toBe(false);
    expect(reportSuspicion(sim, thief.id, 3, 3, "noise")).toBe(false);
    expect(reportSuspicion(sim, yard.id, Number.NaN, 3, "noise")).toBe(false);
    // A dead guard reports nothing.
    applyDamage(sim, hall.id, blow({ damage: 500 }));
    expect(reportSight(sim, hall.id, thief.id)).toBe(false);
    expect(st).toMatchObject({ phase: HEIST_PHASE.Stealth, alarms: 0, seen: 0, suspicions: [] });
    // Once it is over nothing is reported.
    applyDamage(sim, thief.id, blow({ damage: 500 }));
    idle(sim, 0.1);
    expect(st.result).toBe(HEIST_RESULT.Lost);
    expect(reportSight(sim, yard.id, thief.id)).toBe(false);
    expect(reportSuspicion(sim, yard.id, 3, 3, "noise")).toBe(false);
    // In another mode there is no heist to report to.
    const sandbox = new Sim(MAP, { seed: 1 });
    const a = sandbox.addSoldier({ name: "a", team: 0 });
    const b = sandbox.addSoldier({ name: "b", team: 1 });
    expect(heistOf(sandbox.state)).toBeNull();
    expect(reportSight(sandbox, b.id, a.id)).toBe(false);
  });
});

describe("the score", () => {
  test("three stars for a clean job, two with one alarm, one with more, none for a heist lost", () => {
    expect(starsOf({ result: HEIST_RESULT.Won, alarms: 0 })).toBe(3);
    expect(starsOf({ result: HEIST_RESULT.Won, alarms: 1 })).toBe(2);
    expect(starsOf({ result: HEIST_RESULT.Won, alarms: 4 })).toBe(1);
    expect(starsOf({ result: HEIST_RESULT.Lost, alarms: 0 })).toBe(0);
    expect(starsOf({ result: HEIST_RESULT.Playing, alarms: 0 })).toBe(0);
  });

  test("a job done under one alarm: the time, the loot, the alarm and the sights are counted; two stars", () => {
    const h = heist();
    const { sim, thief, hall, st } = h;
    walk(sim, thief, WAY_IN);
    reportSight(sim, hall.id, thief.id);
    idle(sim, ALARM.sightGap + 1);
    reportSight(sim, hall.id, thief.id);
    holdUse(sim, thief, 8.1, 0);
    runTicks(sim, 3, (i) => new Map([[thief.id, cmd({ buttons: i === 1 ? BUTTON.Use : 0 })]]));
    const out = walk(sim, thief, WAY_OUT);
    expect(of(out, "heist").at(-1)).toMatchObject({ what: "won", value: 2, phase: HEIST_PHASE.Alarm });
    expect(st).toMatchObject({ result: HEIST_RESULT.Won, loot: 1, alarms: 1, seen: 2, stars: 2 });
    expect(st.endedAt - st.startedAt).toBeCloseTo(sim.state.time, 9);
  });
});

describe("a heist replays exactly", () => {
  test("two runs of one seed — the whole job, a sighting and a suspicion on the way — hash the same, tick for tick", () => {
    const run = (): number[] => {
      const h = heist();
      const hashes: number[] = [];
      // Every tick's hash: the sim's steps are wrapped while the script plays.
      const step = h.sim.step.bind(h.sim);
      h.sim.step = (commands) => {
        step(commands);
        hashes.push(h.sim.stateHash());
      };
      walk(h.sim, h.thief, WAY_IN.slice(0, 4));
      reportSight(h.sim, h.hall.id, h.thief.id);
      reportSuspicion(h.sim, h.yard.id, 20.5, 9.5, "noise");
      walk(h.sim, h.thief, WAY_IN.slice(4));
      holdUse(h.sim, h.thief, 8.1, 0);
      runTicks(h.sim, 3, (i) => new Map([[h.thief.id, cmd({ buttons: i === 1 ? BUTTON.Use : 0 })]]));
      walk(h.sim, h.thief, WAY_OUT);
      expect(h.st).toMatchObject({ result: HEIST_RESULT.Won, alarms: 1, seen: 1, stars: 2 });
      return hashes;
    };
    const a = run();
    const b = run();
    expect(a.length).toBeGreaterThan(1500);
    expect(new Set(a).size).toBe(a.length);
    expect(b).toEqual(a);
  });

  test("a restart starts it afresh: the state, the way out marked again, the safe shut, everyone where they began", () => {
    const h = heist();
    const fresh = JSON.stringify(h.st);
    const hash = h.sim.stateHash();
    job(h);
    expect(h.st.result).toBe(HEIST_RESULT.Won);
    h.sim.reset();
    const st = heistOf(h.sim.state)!;
    expect(JSON.stringify(st)).toBe(fresh);
    expect(h.sim.stateHash()).toBe(hash);
    expect(h.sim.world.all(AREA).map((a) => a.id)).toEqual(st.zones);
    expect(h.sim.world.all(SAFE)[0]!.open).toBe(false);
    expect(h.sim.world.all(LOOT)).toEqual([]);
  });
});
