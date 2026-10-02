/**
 * A guard suspicious without a sight (sim/guards/; docs/plan M14): a noise it heard — through the hearing service:
 * cut by walls and shut doors —, a lamp of its beat gone dark, a door it believed shut found open. It reports it, goes
 * and looks (and puts the lamp back, shuts the door), gives up after a while and returns to its route. It never acts
 * on what it could not perceive, and never tases what it only heard.
 *
 * A lamp gone dark is no lure: the guards whose beats it lit are warier and keep their routes; after a while one of
 * them — the nearest that walks a route and is free — goes to the switch. A pulled fuse buys about half a minute.
 */
import { describe, expect, test } from "bun:test";
import { DEPOT as DEPOT_LEVEL, DEPOT_SPOTS as LEVEL_SPOTS } from "../src/maps/depot";
import { BUTTON } from "../src/sim/command";
import { MATERIALS } from "../src/sim/content";
import { NOISE_MAKER_RATTLE } from "../src/sim/content/noise";
import { FUSE_BOX } from "../src/sim/content/switches";
import { isShut, openDoor } from "../src/sim/doors/door";
import { ALERT } from "../src/sim/guards/alert";
import { darkened } from "../src/sim/guards/lamps";
import { guardDef } from "../src/sim/guards/mind";
import { TASK } from "../src/sim/guards/types";
import { heistOf } from "../src/sim/heist/state";
import { HEIST_PHASE, HEIST_SIDE } from "../src/sim/heist/types";
import { lampLit, lampsOn } from "../src/sim/lamps/lamps";
import { SWITCH, switchOn, throwSwitch } from "../src/sim/lamps/switch";
import type { SwitchEntity } from "../src/sim/lamps/types";
import { parseMap } from "../src/sim/map-parser";
import { makeNoise } from "../src/sim/noise";
import { createMatch } from "../src/sim/recipe";
import { modeById } from "../src/sim/teams/modes";
import { DEPOT_SPOTS, depot, dist, play, put, toward, type Depot } from "./guard-fixtures";
import { cmd, of } from "./sim-fixtures";
import { withTestMode } from "./test-kinds";
import { addGrenade } from "./world-fixtures";

/** The level itself (src/maps/depot), for what was asked of the guards on it. */
const LEVEL = parseMap(DEPOT_LEVEL);

/** A heist without a sky of its own: its night is the rules a test gives it (with one, the hour says whether torches are carried). */
const BARE = withTestMode({ ...modeById("heist"), id: "test-heist-bare", name: "Heist (bare)", env: undefined });
const NIGHT = { dark: 1, gloom: 0.85, botFlashlights: false } as const;

describe("a noise pulls a guard to where it was", () => {
  test("a noise maker: the guard goes to where it landed, looks round, gives up and goes back — and never tases", () => {
    const { sim, thief, st, guard } = depot();
    const g = guard(DEPOT_SPOTS.watchPost);
    // The thief is nowhere near: behind the hall, in the dark.
    put(thief, { x: 3.5, y: 20.5 });
    play(sim, 1);
    const landed = { x: 27.5, y: 5.5 };
    addGrenade(sim, "noise-maker", landed.x, landed.y, { owner: thief.id, team: thief.team, resting: true, item: "noise-maker" });
    const heard = play(sim, 1, () => g.alert >= ALERT.Suspicious);
    expect(of(heard, "noise")).toMatchObject([{ x: landed.x, y: landed.y, reach: NOISE_MAKER_RATTLE.reach, by: thief.id }]);
    // Suspicious of a noise — a place, within the doubt of a sound that far off; never who made it.
    const said = of(heard, "alert")[0]!;
    expect(said).toMatchObject({ soldierId: g.id, level: 1, was: 0, why: "noise", target: -1 });
    expect(Math.hypot(said.x - landed.x, said.y - landed.y)).toBeLessThan(1.2);
    expect(of(heard, "heist").map((e) => [e.what, e.note])).toEqual([["suspicious", "noise"]]);
    // It walks there (never at a run) …
    let nearest = Number.POSITIVE_INFINITY;
    const rest = play(sim, 40, () => {
      nearest = Math.min(nearest, dist(g, landed));
      return g.alert === ALERT.Calm;
    });
    expect(nearest).toBeLessThan(1.2);
    // … gives up, and is back on its post.
    expect(of(rest, "alert")).toMatchObject([{ soldierId: g.id, level: 0, was: 1, why: "clear" }]);
    play(sim, 10);
    expect(dist(g, DEPOT_SPOTS.watchPost)).toBeLessThan(0.6);
    // Nothing but a sound: no shot, no current, no alarm, nobody seen.
    const all = [...heard, ...rest];
    expect([of(all, "shot").length, of(all, "tase").length, st.alarms, st.seen, st.phase]).toEqual([0, 0, 0, 0, HEIST_PHASE.Stealth]);
    expect(g.bot!.memory.seen).toEqual([]);
  });

  test("the running thief is heard, the walking one is not", () => {
    for (const walk of [false, true]) {
      const { sim, thief, guard } = depot();
      const g = guard(DEPOT_SPOTS.watchPost);
      // Behind the guard's back, 7 m off, crossing from north to south.
      put(thief, { x: 13.5, y: 13.5 });
      play(sim, 3, () => g.alert >= ALERT.Suspicious, () => new Map([[thief.id, toward(thief, { x: 13.5, y: 20.5 }, walk)]]));
      expect({ walk, alert: g.alert }).toEqual({ walk, alert: walk ? ALERT.Calm : ALERT.Suspicious });
      if (!walk) expect(g.bot!.guard!.why).toBe("noise");
    }
  });

  test("the same noise behind a shut door is heard nearer only", () => {
    /** A guard in the hall, straight behind its door; a noise of reach 8 m in the yard, `d` m from the guard. */
    const hears = (d: number, open: boolean): boolean => {
      const { sim, thief, guard, door } = depot();
      const g = guard({ x: 11.5, y: 5.5 });
      play(sim, 0.5);
      // (The door opened by a fellow guard's key long ago is nothing to it: only the noise is asked.)
      if (open) {
        openDoor(sim, g, door);
        play(sim, 1);
      }
      put(thief, { x: 30.5, y: 20.5 });
      makeNoise(sim, { x: 11.5, y: 5.5 + d, reach: 8, by: thief.id, source: "test-clatter" });
      play(sim, 0.2);
      return g.alert === ALERT.Suspicious && g.bot!.guard!.why === "noise";
    };
    const wood = MATERIALS.get("crate").sound!;
    expect(8 * wood).toBeCloseTo(5.6, 9);
    // Through the open doorway: at 5 m and at 7 m. Through the shut door: at 5 m, not at 7 m.
    expect([hears(5, true), hears(7, true)]).toEqual([true, true]);
    expect([hears(5, false), hears(7, false)]).toEqual([true, false]);
  });
});

describe("a guard's keys are for its rounds", () => {
  test("on its route it unlocks a locked door; looking into a noise behind one, the door is a wall to it and stays locked", () => {
    // On its rounds: the hall's door locked (a test's hand), the route leads through it.
    const rounds = depot();
    rounds.door.locked = true;
    const walker = rounds.guard(DEPOT_SPOTS.doorPost);
    const log = play(rounds.sim, 8);
    expect(of(log, "door").slice(0, 2).map((e) => [e.what, e.soldierId])).toEqual([["unlock", walker.id], ["open", walker.id]]);
    // Off its rounds: a noise in the hall, heard through the locked door by a guard with the same keys.
    const { sim, thief, guard, door } = depot();
    door.locked = true;
    const g = guard({ x: 11.5, y: 11.5 });
    g.aim = -Math.PI / 2;
    play(sim, 1);
    put(thief, { x: 30.5, y: 20.5 });
    makeNoise(sim, { x: 11.5, y: 5.5, reach: 14, by: thief.id, source: "test-clatter" });
    const after = play(sim, 30, () => g.alert === ALERT.Calm && sim.state.time > 3);
    expect(of(after, "alert").map((e) => [e.level, e.why])).toEqual([[1, "noise"], [0, "clear"]]);
    // It could not get in, and did not let anyone in: no key turned.
    expect(of(after, "door")).toEqual([]);
    expect([door.locked, isShut(door)]).toEqual([true, true]);
    expect(g.y).toBeGreaterThan(DEPOT_SPOTS.door.y);
  });
});

/** Where the thief waits a lamp test out: the yard's south-west corner, in the dark, behind every guard's back. */
const AWAY = { x: 2.5, y: 21.5 };

/** The thief's hand at a switch, unseen: thrown, and the thief away. */
function thrown(d: Depot, e: SwitchEntity): number {
  throwSwitch(d.sim, d.thief, e);
  put(d.thief, AWAY);
  return d.sim.state.time;
}

describe("a lamp gone dark", () => {
  test("the guard whose beat it lights knows it, is warier with its torch on, keeps its route — and after a while goes to the switch and puts it back", () => {
    // (A night the guards walk without their torches: this one's is the dark lamp's doing.)
    const d = depot({ mode: BARE.id, rules: NIGHT });
    const { sim, st, guard, yardSwitch } = d;
    const g = guard(DEPOT_SPOTS.beatPost);
    play(sim, 1);
    const mind = g.bot!.guard!;
    const def = guardDef(sim.rules, g);
    const yard = [...lampsOn(sim.map, "yard")];
    // The yard's lantern lights its way: its beat. The hall's, behind walls, does not.
    expect([mind.beat, darkened(mind), g.flashlight]).toEqual([yard, false, false]);
    const off = thrown(d, yardSwitch);
    // It stands in the pool that went out: it knows at once (the click was too far to hear). Calm, where it was.
    const dark = play(sim, 1);
    expect(of(dark, "alert")).toEqual([]);
    expect([mind.dark, darkened(mind), g.flashlight, g.alert, mind.task]).toEqual([yard, true, true, ALERT.Calm, TASK.Patrol]);
    expect(dist(g, DEPOT_SPOTS.beatPost)).toBeLessThan(0.6);
    // Dark for its difficulty's wait: now it says so, and goes — to the switch that puts it back.
    const went = play(sim, def.lampWait + 1, () => g.alert >= ALERT.Suspicious);
    expect(of(went, "alert")).toMatchObject([{ soldierId: g.id, level: 1, why: "dark", x: DEPOT_SPOTS.yardLamp.x, y: DEPOT_SPOTS.yardLamp.y, target: -1 }]);
    expect(of(went, "heist").map((e) => [e.what, e.note])).toEqual([["suspicious", "dark"]]);
    expect(mind.thing).toBe(yardSwitch.id);
    expect(sim.state.time - off).toBeGreaterThanOrEqual(def.lampWait);
    expect(sim.state.time - off).toBeLessThan(def.lampWait + 0.5);
    const fixed = play(sim, 30, () => lampLit(sim.state, yard[0]!));
    expect(of(fixed, "lamp")).toMatchObject([{ soldierId: g.id, entityId: yardSwitch.id, on: true, circuit: "yard", count: 1 }]);
    expect(switchOn(sim, yardSwitch)).toBe(true);
    // A look round where it stands — by the switch, not back under the lamp —, calm again, and back to its stop.
    const after = play(sim, 30, () => g.alert === ALERT.Calm);
    expect(of(after, "alert")).toMatchObject([{ soldierId: g.id, level: 0, why: "clear" }]);
    expect(dist(g, yardSwitch)).toBeLessThan(1.5);
    play(sim, 14);
    expect(dist(g, DEPOT_SPOTS.beatPost)).toBeLessThan(0.6);
    // No alarm for a lamp; nothing dark on its mind, its torch off again.
    expect([st.alarms, st.phase, mind.dark, mind.darkAt, g.flashlight]).toEqual([0, HEIST_PHASE.Stealth, [], -1, false]);
  });

  test("a blackout — the fuse pulled — is answered by one guard: the nearest whose route is dark resets the box; the one at a post stays, the other keeps its route, both warier", () => {
    const d = depot();
    const { sim, thief, guard, fuseBox } = d;
    // "round" has the hall's lantern on its way, "yard" the yard's; the third keeps a post under the yard's lantern.
    const walker = guard(DEPOT_SPOTS.doorPost, "Kowalski");
    const yardman = guard(DEPOT_SPOTS.beatPost, "Mason");
    const posted = guard({ x: 25.5, y: 18.5 }, "Ortiz");
    const guards = [walker, yardman, posted];
    play(sim, 1);
    expect(guards.map((g) => g.bot!.guard!.beat)).toEqual([[...lampsOn(sim.map, "hall")], [...lampsOn(sim.map, "yard")], [...lampsOn(sim.map, "yard")]]);
    // The thief pulls the main fuse (E held 2.5 s at the box, behind the hall) and is gone.
    put(thief, { x: DEPOT_SPOTS.fuseBox.x - 0.5, y: DEPOT_SPOTS.fuseBox.y }, 0);
    const cut = play(sim, 2.8, () => !lampLit(sim.state, 0), () => new Map([[thief.id, cmd({ aimAngle: 0, buttons: BUTTON.Use })]]));
    expect(of(cut, "lamp")).toMatchObject([{ soldierId: thief.id, entityId: fuseBox.id, def: "fuse-box", on: false, count: 2 }]);
    const from = sim.state.time;
    put(thief, AWAY);
    // Within a second they all know: each saw a lamp of his own go out, and that it is the power — every lamp. Nobody
    // says a word yet, nobody has left his way; each is warier, a lamp of his beat being dark.
    const log = play(sim, 1);
    expect(of(log, "alert")).toEqual([]);
    expect(guards.map((g) => [g.bot!.guard!.dark, darkened(g.bot!.guard!), g.bot!.guard!.task])).toEqual(guards.map(() => [[0, 1], true, TASK.Patrol]));
    const strayed = [0, 0, 0];
    const home = [DEPOT_SPOTS.doorPost, DEPOT_SPOTS.beatPost, { x: posted.x, y: posted.y }];
    log.push(
      ...play(sim, 60, () => {
        guards.forEach((g, i) => (strayed[i] = Math.max(strayed[i]!, dist(g, home[i]!))));
        return sim.state.lamps.every((bits) => bits === 0);
      }),
    );
    const lasted = sim.state.time - from;
    const def = guardDef(sim.rules, walker);
    // One guard said so and went, once the dark had lasted its wait: the walker, three times nearer the box than the yard's.
    const said = of(log, "alert").filter((e) => e.level > ALERT.Calm);
    expect(said).toMatchObject([{ soldierId: walker.id, level: 1, why: "dark" }]);
    expect(said[0]!.at / 64 - from).toBeGreaterThanOrEqual(def.lampWait - 1);
    expect(of(log, "heist").map((e) => [e.what, e.note])).toEqual([["suspicious", "dark"]]);
    // He reset it: the breaker held for the box's four seconds, under his hand.
    expect(of(log, "lamp")).toMatchObject([{ soldierId: walker.id, entityId: fuseBox.id, on: true, count: 2 }]);
    expect(of(log, "busy").filter((e) => e.soldierId === walker.id).map((e) => [e.state, e.what])).toEqual([["start", "power-on"], ["done", "power-on"]]);
    expect(FUSE_BOX.onTime).toBe(4);
    expect(dist(walker, fuseBox)).toBeLessThan(1.3);
    // The dark lasted the wait, his walk and the breaker: about half a minute.
    expect(lasted).toBeGreaterThan(def.lampWait + FUSE_BOX.onTime);
    expect(lasted).toBeLessThan(40);
    // The other two never left — the one his stop, the other his post — and were warier while it lasted.
    expect([strayed[1]! < 0.6, strayed[2]! < 0.6]).toEqual([true, true]);
    expect([yardman, posted].map((g) => [g.alert, g.bot!.guard!.task, g.bot!.guard!.thing])).toEqual([[ALERT.Calm, TASK.Patrol, -1], [ALERT.Calm, TASK.Patrol, -1]]);
    // Light again: nobody knows a lamp dark any more.
    play(sim, 0.2);
    expect(guards.map((g) => [g.bot!.guard!.dark, darkened(g.bot!.guard!)])).toEqual([[[], false], [[], false], [[], false]]);
    play(sim, 30, () => walker.alert === ALERT.Calm);
    expect(walker.alert).toBe(ALERT.Calm);
  });

  test("the nearest is looking into something else when the wait is up: the next goes, and the first stays out of it", () => {
    const d = depot();
    const { sim, thief, guard, fuseBox } = d;
    const walker = guard(DEPOT_SPOTS.doorPost, "Kowalski");
    const yardman = guard(DEPOT_SPOTS.beatPost, "Mason");
    play(sim, 1);
    const from = thrown(d, fuseBox);
    const def = guardDef(sim.rules, walker);
    // A clatter by the walker a moment before the wait is up: he goes to look at that.
    const log = play(sim, def.lampWait - 1);
    makeNoise(sim, { x: 12.5, y: 13.5, reach: 8, by: thief.id, source: "test-clatter" });
    log.push(...play(sim, 60, () => sim.state.lamps.every((bits) => bits === 0)));
    const said = of(log, "alert").filter((e) => e.level === ALERT.Suspicious);
    expect(said.map((e) => [e.soldierId, e.why])).toEqual([[walker.id, "noise"], [yardman.id, "dark"]]);
    expect(said[1]!.at / 64 - from).toBeLessThan(def.lampWait + 1);
    // The yard's guard walked the yard's length to the box and reset it; the walker, done with his noise, did not follow.
    expect(of(log, "lamp")).toMatchObject([{ soldierId: yardman.id, entityId: fuseBox.id, on: true }]);
    expect(of(log, "alert").filter((e) => e.soldierId === walker.id).map((e) => [e.level, e.why])).toEqual([[1, "noise"], [0, "clear"]]);
    expect(walker.bot!.guard!.task).toBe(TASK.Patrol);
  });

  test("a lamp no switch puts back stays dark: nobody leaves for it, and its guard notices quicker for as long", () => {
    /** The guard's meter after a thief has stood 5 m in front of it, in its beam, for a fifth of a second. */
    const glimpse = (dark: boolean): number => {
      const d = depot();
      const g = d.guard(DEPOT_SPOTS.beatPost);
      play(d.sim, 1);
      if (dark) {
        // Dark by a switch that is no more (a test's hand: the map has no other for the yard).
        throwSwitch(d.sim, d.thief, d.yardSwitch);
        d.sim.world.remove(d.yardSwitch, "removed");
        const log = play(d.sim, guardDef(d.sim.rules, g).lampWait + 6);
        expect(of(log, "alert")).toEqual([]);
        expect([g.bot!.guard!.dark, g.bot!.guard!.task, dist(g, DEPOT_SPOTS.beatPost) < 0.6]).toEqual([[...lampsOn(d.sim.map, "yard")], TASK.Patrol, true]);
      }
      // Due east of it, away from the lantern: in its torch's beam, lamp or no lamp.
      put(d.thief, { x: DEPOT_SPOTS.beatPost.x + 5, y: DEPOT_SPOTS.beatPost.y }, Math.PI);
      play(d.sim, 0.2);
      expect(g.alert).toBe(ALERT.Calm);
      return g.notice;
    };
    const def = guardDef(depot().sim.rules, { team: 1 });
    expect(def.lampWary).toBeGreaterThan(1);
    const [lit, dark] = [glimpse(false), glimpse(true)];
    expect(lit).toBeGreaterThan(0.05);
    expect(dark / lit).toBeCloseTo(def.lampWary, 1);
  });

  test("a lamp none of them saw go out, none of them knows: the hall's, behind its walls, stays dark", () => {
    const d = depot();
    const g = d.guard(DEPOT_SPOTS.beatPost);
    play(d.sim, 1);
    thrown(d, d.hallSwitch);
    const log = play(d.sim, guardDef(d.sim.rules, g).lampWait + 4);
    expect(of(log, "alert")).toEqual([]);
    expect([g.bot!.guard!.dark, darkened(g.bot!.guard!), switchOn(d.sim, d.hallSwitch)]).toEqual([[], false, false]);
  });

  test("by day a lamp is nothing to a guard", () => {
    const d = depot({ mode: BARE.id, rules: { dark: 0, gloom: 0 } });
    const g = d.guard(DEPOT_SPOTS.beatPost);
    play(d.sim, 1);
    thrown(d, d.yardSwitch);
    const log = play(d.sim, guardDef(d.sim.rules, g).lampWait + 4);
    expect(of(log, "alert")).toEqual([]);
    expect([g.bot!.guard!.dark, darkened(g.bot!.guard!), g.flashlight, switchOn(d.sim, d.yardSwitch)]).toEqual([[], false, false, false]);
  });

  test("on the Depot the fuse pulled buys the thief about half a minute: one guard walks to the box, the gate's keeps his post", () => {
    const { sim, players } = createMatch({ mode: "heist", map: LEVEL, seed: 11, options: { modeOptions: { guardsAi: 1 }, players: [{ name: "Thief", team: HEIST_SIDE.Thieves }] } });
    const thief = sim.soldier(players[0]!)!;
    const guards = sim.state.soldiers.filter((s) => s.team === HEIST_SIDE.Guards);
    const box = sim.world.all(SWITCH).find((s) => s.def === "fuse-box")!;
    play(sim, 20);
    // (A hand at the box nobody sees: the thief himself stays out on the street.)
    throwSwitch(sim, thief, box);
    const from = sim.state.time;
    const went = new Set<number>();
    const log = play(sim, 90, () => {
      for (const g of guards) if (g.bot!.guard!.thing === box.id) went.add(g.id);
      return sim.state.lamps.every((bits) => bits === 0);
    });
    // One guard went, and reset it; the gate's never left his post; nobody raised an alarm over it.
    expect(went.size).toBe(1);
    expect(of(log, "lamp").map((e) => [e.def, e.on, went.has(e.soldierId)])).toEqual([["fuse-box", true, true]]);
    expect(of(log, "alert").filter((e) => e.level > ALERT.Calm).map((e) => [went.has(e.soldierId), e.why])).toEqual([[true, "dark"]]);
    expect(dist(guards[0]!, LEVEL_SPOTS.gatePost)).toBeLessThan(0.05);
    expect(heistOf(sim.state)!.alarms).toBe(0);
    // (Measured over sixteen moments of the patrols: 23 to 34 s, 31 s in the middle. This one: 34 s.)
    const lasted = sim.state.time - from;
    expect(lasted).toBeGreaterThan(20);
    expect(lasted).toBeLessThan(45);
  });
});

describe("a door found open", () => {
  test("is suspicious: the guard goes to it, shuts it, looks round and goes back", () => {
    const { sim, thief, st, guard, door } = depot();
    // A guard with no route, south of the hall, looking at its door from 5 m.
    const g = guard({ x: 11.5, y: 12.5 });
    g.aim = -Math.PI / 2;
    play(sim, 1);
    expect(g.bot!.guard!.shut).toEqual([door.id]);
    // The thief opens it from inside the hall (too softly, too far for the guard's ears) and stays out of sight.
    put(thief, { x: 11.5, y: 6.3 }, Math.PI / 2);
    const opened = play(sim, 0.1, null, (i) => new Map([[thief.id, cmd({ aimAngle: Math.PI / 2, buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(of(opened, "door").map((e) => [e.what, e.soldierId])).toEqual([["open", thief.id]]);
    put(thief, { x: 7.5, y: 4.5 });
    const seen = [...opened, ...play(sim, 2, () => g.alert >= ALERT.Suspicious)];
    expect(of(seen, "alert")).toMatchObject([{ soldierId: g.id, level: 1, why: "door", x: door.x, y: door.y }]);
    expect(of(seen, "heist").map((e) => [e.what, e.note])).toEqual([["suspicious", "door"]]);
    // It walks up and shuts it.
    const shut = play(sim, 20, () => isShut(door));
    expect(of(shut, "door").filter((e) => e.what === "close").map((e) => e.soldierId)).toEqual([g.id]);
    expect(isShut(door)).toBe(true);
    const after = play(sim, 20, () => g.alert === ALERT.Calm);
    expect(of(after, "alert")).toMatchObject([{ level: 0, why: "clear" }]);
    expect(g.bot!.guard!.shut).toEqual([door.id]);
    expect([st.alarms, g.bot!.guard!.task]).toEqual([0, TASK.Patrol]);
    expect(guardDef(sim.rules, g).giveUp).toBeGreaterThan(8);
  });

  test("called away on its way to it — a noise —, it has not forgotten the door: back on its post it finds it open again, and shuts it", () => {
    const { sim, thief, guard, door } = depot();
    const g = guard({ x: 11.5, y: 12.5 });
    g.aim = -Math.PI / 2;
    play(sim, 1);
    openDoor(sim, thief, door);
    put(thief, { x: 7.5, y: 4.5 });
    const first = play(sim, 2, () => g.bot!.guard!.thing === door.id);
    expect(of(first, "alert").map((e) => [e.level, e.why])).toEqual([[1, "door"]]);
    // A clatter behind it, a moment later: it turns to that instead.
    play(sim, 0.3);
    makeNoise(sim, { x: 11.5, y: 19.5, reach: 10, by: thief.id, source: "test-clatter" });
    play(sim, 0.2);
    expect([g.bot!.guard!.why, g.bot!.guard!.thing, isShut(door), g.bot!.guard!.shut]).toEqual(["noise", -1, false, [door.id]]);
    // Done with the noise and back on its post, it sees the door open — as it never should be — and sees to it.
    const log = play(sim, 60, () => isShut(door) && g.alert === ALERT.Calm);
    expect(of(log, "door").filter((e) => e.what === "close").map((e) => e.soldierId)).toEqual([g.id]);
    expect([isShut(door), g.alert, g.bot!.guard!.shut]).toEqual([true, ALERT.Calm, [door.id]]);
  });

  test("a door left open on its way it shuts behind it, whoever opened it", () => {
    const { sim, guard, door } = depot();
    // A fellow guard far off opened it (a test's hand) and left it: nothing suspicious — but not as it should be.
    const other = guard(DEPOT_SPOTS.idlePost, "Ortiz");
    play(sim, 0.5);
    openDoor(sim, other, door);
    const walker = guard(DEPOT_SPOTS.doorPost, "Mason");
    const log = play(sim, 12, () => isShut(door));
    expect(of(log, "alert")).toEqual([]);
    expect(of(log, "door").filter((e) => e.what === "close").map((e) => e.soldierId)).toEqual([walker.id]);
    expect(isShut(door)).toBe(true);
    // Through it first: he shut it from inside the hall.
    expect(walker.y).toBeLessThan(DEPOT_SPOTS.door.y);
    // And nothing rattled meanwhile: it is asked to shut only when its doorway is clear.
    expect(of(log, "door").filter((e) => e.what === "blocked")).toEqual([]);
  });

  test("a door a fellow guard opened, and the one it opened itself, are nothing to it", () => {
    const { sim, guard, door } = depot();
    const watcher = guard({ x: 11.5, y: 12.5 }, "Ortiz");
    watcher.aim = -Math.PI / 2;
    // The other walks the route through that door, again and again.
    const walker = guard(DEPOT_SPOTS.doorPost);
    const log = play(sim, 14);
    expect(of(log, "door").filter((e) => e.what === "open").length).toBeGreaterThanOrEqual(2);
    expect(of(log, "alert")).toEqual([]);
    expect([watcher.alert, walker.alert]).toEqual([ALERT.Calm, ALERT.Calm]);
    expect(isShut(door) || door.by === walker.id).toBe(true);
  });
});
