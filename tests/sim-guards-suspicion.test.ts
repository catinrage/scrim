/**
 * A guard suspicious without a sight (sim/guards/; docs/plan M14): a noise it heard — through the hearing service:
 * cut by walls and shut doors —, a lamp it sees dark, a door it believed shut found open. It reports it, goes and
 * looks (and puts the lamp back, shuts the door), gives up after a while and returns to its route. It never acts on
 * what it could not perceive, and never tases what it only heard.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { MATERIALS } from "../src/sim/content";
import { NOISE_MAKER_RATTLE } from "../src/sim/content/noise";
import { isShut, openDoor } from "../src/sim/doors/door";
import { ALERT } from "../src/sim/guards/alert";
import { guardDef } from "../src/sim/guards/mind";
import { TASK } from "../src/sim/guards/types";
import { HEIST_PHASE } from "../src/sim/heist/types";
import { lampLit, lampsOn } from "../src/sim/lamps/lamps";
import { switchOn, throwSwitch } from "../src/sim/lamps/switch";
import { makeNoise } from "../src/sim/noise";
import { DEPOT_SPOTS, depot, dist, play, put, toward } from "./guard-fixtures";
import { cmd, of } from "./sim-fixtures";
import { addGrenade } from "./world-fixtures";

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

describe("a lamp gone dark", () => {
  test("is switched back on: the guard sees it dark, walks to its switch and puts it back", () => {
    const { sim, thief, st, guard, yardSwitch } = depot();
    const g = guard(DEPOT_SPOTS.watchPost);
    play(sim, 1);
    const yard = lampsOn(sim.map, "yard");
    expect(yard.map((i) => lampLit(sim.state, i))).toEqual([true]);
    // The thief throws the yard's switch (he stands by it, round the corner from the guard) and slips away.
    put(thief, { x: DEPOT_SPOTS.yardSwitch.x, y: DEPOT_SPOTS.yardSwitch.y + 0.4 }, -Math.PI / 2);
    const off = play(sim, 0.1, null, (i) => new Map([[thief.id, cmd({ aimAngle: -Math.PI / 2, buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(of(off, "lamp")).toMatchObject([{ soldierId: thief.id, entityId: yardSwitch.id, on: false, circuit: "yard", count: 1 }]);
    expect(lampLit(sim.state, yard[0]!)).toBe(false);
    put(thief, DEPOT_SPOTS.start);
    // The guard sees the lamp dark (its click was too far to hear): suspicious, looking at the lamp.
    const seen = [...off, ...play(sim, 2, () => g.alert >= ALERT.Suspicious)];
    expect(of(seen, "alert")).toMatchObject([{ soldierId: g.id, level: 1, why: "dark", x: DEPOT_SPOTS.yardLamp.x, y: DEPOT_SPOTS.yardLamp.y, target: -1 }]);
    expect(of(seen, "heist").map((e) => [e.what, e.note])).toEqual([["suspicious", "dark"]]);
    expect(g.bot!.guard!.thing).toBe(yardSwitch.id);
    // It walks to the switch and throws it: the lamp burns again.
    const fixed = play(sim, 30, () => lampLit(sim.state, yard[0]!));
    expect(of(fixed, "lamp")).toMatchObject([{ soldierId: g.id, entityId: yardSwitch.id, on: true, circuit: "yard", count: 1 }]);
    expect(switchOn(sim, yardSwitch)).toBe(true);
    expect(dist(g, yardSwitch)).toBeLessThan(1.3);
    // Then a look round, calm again, and back to its post. No alarm for a lamp.
    const after = play(sim, 30, () => g.alert === ALERT.Calm);
    expect(of(after, "alert")).toMatchObject([{ soldierId: g.id, level: 0, why: "clear" }]);
    play(sim, 12);
    expect(dist(g, DEPOT_SPOTS.watchPost)).toBeLessThan(0.6);
    expect([st.alarms, st.phase, g.bot!.guard!.dark]).toEqual([0, HEIST_PHASE.Stealth, []]);
  });

  test("the power cut at the fuse box: it walks all the way there and holds the breaker until the lamps are back", () => {
    const { sim, thief, guard, fuseBox } = depot();
    const g = guard(DEPOT_SPOTS.watchPost);
    play(sim, 1);
    // The thief pulls the main fuse (E held 2.5 s at the box, behind the hall) and is gone.
    put(thief, { x: DEPOT_SPOTS.fuseBox.x - 0.5, y: DEPOT_SPOTS.fuseBox.y }, 0);
    const cut = play(sim, 2.8, () => !lampLit(sim.state, 0), () => new Map([[thief.id, cmd({ aimAngle: 0, buttons: BUTTON.Use })]]));
    expect(of(cut, "lamp")).toMatchObject([{ soldierId: thief.id, entityId: fuseBox.id, def: "fuse-box", on: false, count: 2 }]);
    expect(sim.state.lamps.every((bits) => bits !== 0)).toBe(true);
    // (Off to the yard's far corner: nowhere near the box when the guard comes.)
    put(thief, { x: 36.5, y: 20.5 });
    // The guard sees the yard's lamp dark, and the box is the one thing that puts it back: 17 m of walking away.
    const log = play(sim, 40, () => sim.state.lamps.every((bits) => bits === 0));
    expect(of(log, "alert")).toMatchObject([{ soldierId: g.id, level: 1, why: "dark" }]);
    const reset = of(log, "lamp");
    expect(reset).toMatchObject([{ soldierId: g.id, entityId: fuseBox.id, on: true, count: 2 }]);
    // A held E, the box's second: its channel ran its time under the guard's hand.
    expect(of(log, "busy").filter((e) => e.soldierId === g.id).map((e) => e.state)).toEqual(["start", "done"]);
    expect(dist(g, fuseBox)).toBeLessThan(1.3);
    // Longer than a look's patience, and it did not give up on the way.
    expect(reset[0]!.at / 64).toBeGreaterThan(8);
    play(sim, 30, () => g.alert === ALERT.Calm);
    expect(g.alert).toBe(ALERT.Calm);
  });

  test("one guard sees to a dark lamp, not all of them", () => {
    const { sim, thief, guard, yardSwitch } = depot();
    const first = guard(DEPOT_SPOTS.watchPost, "Mason");
    // A second guard beside the first, looking the same way.
    const second = guard({ x: DEPOT_SPOTS.watchPost.x, y: DEPOT_SPOTS.watchPost.y + 2 }, "Ortiz");
    play(sim, 1);
    throwSwitch(sim, thief, yardSwitch);
    const log = play(sim, 40, () => switchOn(sim, yardSwitch) && first.alert === ALERT.Calm && second.alert === ALERT.Calm);
    // Both see it; one says so and goes, the other keeps his place.
    const said = of(log, "alert").filter((e) => e.level === ALERT.Suspicious);
    expect(said).toHaveLength(1);
    expect(of(log, "lamp").map((e) => [e.soldierId, e.on])).toEqual([[said[0]!.soldierId, true]]);
    const stayed = said[0]!.soldierId === first.id ? second : first;
    expect(stayed.bot!.guard!.dark).toEqual([]);
    expect(stayed.bot!.guard!.task).toBe(TASK.Patrol);
  });

  test("a lamp it cannot put back it looks into once, then lets be", () => {
    const { sim, thief, guard, yardSwitch } = depot();
    const g = guard(DEPOT_SPOTS.watchPost);
    play(sim, 1);
    // Dark by a switch that is no more (a test's hand: the map has no other for the yard).
    throwSwitch(sim, thief, yardSwitch);
    sim.world.remove(yardSwitch, "removed");
    put(thief, DEPOT_SPOTS.start);
    const first = play(sim, 40, () => g.alert === ALERT.Calm && sim.state.time > 6);
    expect(of(first, "alert").map((e) => [e.level, e.why])).toEqual([[1, "dark"], [0, "clear"]]);
    expect(g.bot!.guard!.dark).toEqual([...lampsOn(sim.map, "yard")]);
    // Back on its post it sees the lamp dark again — and lets it be.
    expect(of(play(sim, 20), "alert")).toEqual([]);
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
