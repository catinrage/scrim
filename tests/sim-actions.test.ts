/**
 * Actions (sim/actions.ts; docs/plan M3.1): the sim's inputs besides the
 * commands. `Sim.dispatch` checks an action, logs it with the tick it takes
 * effect on and applies it as that tick starts — at once between two ticks,
 * queued while one runs — and the log, with each tick's commands, replays a
 * session to the same state hashes.
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { ActionPlayback, cleanAction, type SimAction } from "../src/sim/actions";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import { debugAction } from "../src/sim/debug-ops";
import { held } from "../src/sim/items/inventory";
import { parseMap } from "../src/sim/map-parser";
import { cleanRules } from "../src/sim/rules-check";
import { Sim, type CommandSet, type SimOptions } from "../src/sim/sim";
import { DEFAULT_RULES, type SimRules } from "../src/sim/state";
import { VEHICLE } from "../src/sim/vehicles/vehicle";

const MAP = parseMap(DUST_YARD);
const OPTS: SimOptions = { seed: 21, rules: { godMode: false, infiniteAmmo: true } };
const NONE: CommandSet = new Map();

const fresh = (): Sim => new Sim(MAP, OPTS);

describe("Sim.dispatch", () => {
  test("between two ticks an action is applied at once, and logged with the tick it takes effect on", () => {
    const sim = fresh();
    const id = sim.dispatch({ type: "addSoldier", init: { name: "A", team: 0 } });
    expect(sim.soldier(id!)?.name).toBe("A");
    expect(sim.actionLog).toEqual([{ tick: 1, action: { type: "addSoldier", init: { name: "A", team: 0 } } }]);
    sim.step(NONE);
    sim.step(NONE);
    expect(sim.dispatch({ type: "setRules", rules: { godMode: true } })).toBe(true);
    expect(sim.rules.godMode).toBe(true);
    expect(sim.actionLog[1]).toEqual({ tick: 3, action: { type: "setRules", rules: { godMode: true } } });
  });

  test("the sim's methods are those actions by name: each one is logged", () => {
    const sim = fresh();
    const a = sim.addSoldier({ name: "A", team: 0 });
    const b = sim.addSoldier({ name: "B", team: 1, isBot: true });
    expect(sim.give(a.id, "carbine")).toBe(true);
    expect(sim.refill(a.id)).toBe(true);
    expect(sim.setSkin(a.id, 1)).toBe(true);
    expect(sim.takeControl(a.id, b.id)).toBe(true);
    const v = sim.spawnVehicle("pickup", a.x + 6, a.y, 0);
    expect(v?.kind).toBe(VEHICLE.id);
    expect(sim.removeVehicles()).toBe(1);
    expect(sim.removeSoldier(b.id)).toBe(true);
    sim.reset();
    expect(sim.actionLog.map((l) => l.action.type)).toEqual(["addSoldier", "addSoldier", "give", "refill", "setSkin", "takeControl", "spawnVehicle", "removeVehicles", "removeSoldier", "reset"]);
    expect(sim.actionLog.every((l) => l.tick === 1)).toBe(true);
  });

  test("an action handed to step() with the commands is applied before anyone moves, its events in that tick's log", () => {
    const sim = fresh();
    sim.addSoldier({ name: "A", team: 0 });
    sim.step(NONE);
    const before = sim.state.soldiers.length;
    sim.step(NONE, [{ type: "addSoldier", init: { name: "Late", team: 1, isBot: true } }]);
    expect(sim.state.soldiers.length).toBe(before + 1);
    expect(sim.log.some((e) => e.type === "spawn")).toBe(true);
    expect(sim.actionLog.at(-1)).toMatchObject({ tick: 2, action: { type: "addSoldier" } });
    // The new bot took its first tick with everyone else: its brain has thought.
    expect(sim.state.tick).toBe(2);
  });

  test("dispatched while a tick runs (an event handler), an action waits for the next tick", () => {
    const sim = fresh();
    const me = sim.addSoldier({ name: "A", team: 0 });
    let answer: unknown = "unset";
    let during = -1;
    sim.events.on("flashlight", () => {
      answer = sim.dispatch({ type: "setRules", rules: { armour: true } });
      during = sim.rules.armour ? 1 : 0;
    });
    const light: Command = { ...idleCommand(), buttons: BUTTON.Flashlight };
    sim.step(new Map([[me.id, light]]));
    expect(answer).toBeUndefined();
    expect(during).toBe(0);
    expect(sim.rules.armour).toBe(false);
    sim.step(NONE);
    expect(sim.rules.armour).toBe(true);
    expect(sim.actionLog.at(-1)).toEqual({ tick: 2, action: { type: "setRules", rules: { armour: true } } });
  });

  test("a malformed action is refused: nothing changes, nothing is logged", () => {
    const sim = fresh();
    const me = sim.addSoldier({ name: "A", team: 0 });
    const logged = sim.actionLog.length;
    const hash = sim.stateHash();
    const bad: unknown[] = [
      null,
      { type: "nope" },
      { type: "give", id: me.id, item: "no-such-item" },
      { type: "give", id: -1, item: "carbine" },
      { type: "teleport", id: me.id, x: Number.NaN, y: 3 },
      { type: "spawnVehicle", def: "pickup", x: 5, y: Number.POSITIVE_INFINITY, angle: 0 },
      { type: "spawnVehicle", def: "no-such-vehicle", x: 5, y: 5, angle: 0 },
      { type: "addSoldier", init: { name: "X", team: 0, primary: "no-such-item" } },
      { type: "addSoldier", init: { name: 7, team: 0 } },
      { type: "setSkin", id: me.id, skin: Number.NaN },
      { type: "takeControl", from: 1.5, to: 2 },
    ];
    for (const a of bad) expect(cleanAction(a as SimAction)).toBeNull();
    expect(sim.dispatch({ type: "give", id: me.id, item: "no-such-item" })).toBe(false);
    expect(sim.dispatch({ type: "spawnVehicle", def: "no-such-vehicle", x: 5, y: 5, angle: 0 })).toBe(-1);
    expect(sim.dispatch({ type: "addSoldier", init: { name: "X", team: 0, primary: "no-such-item" } })).toBe(-1);
    expect(sim.dispatch({ type: "nope" } as unknown as SimAction)).toBeUndefined();
    expect(sim.actionLog.length).toBe(logged);
    expect(sim.stateHash()).toBe(hash);
    // Well-formed, but naming what is not there: applied (and logged), to no effect.
    expect(sim.dispatch({ type: "give", id: 999, item: "carbine" })).toBe(false);
    expect(sim.dispatch({ type: "addSoldier", init: { name: "X", team: 9 } })).toBe(-1);
    expect(() => sim.addSoldier({ name: "X", team: 9 })).toThrow("No team 9 in play");
    expect(sim.stateHash()).toBe(hash);
  });

  test("a checked action is checked again to itself: what a replay hands back in is what was logged", () => {
    const actions: SimAction[] = [
      // A wind past the limit, which is held to it: held once, it is not scaled again.
      { type: "setWeatherTarget", target: { rain: 2, snow: -1, mist: 0.3, storm: 0.1, overcast: 1, windX: 31.7, windY: -44.3 } },
      { type: "setWeatherTarget", target: { rain: 0, snow: 0, mist: 0, storm: 0, overcast: 0, windX: 1e9, windY: 3 } },
      { type: "setRules", rules: { respawnDelay: -5, commandHold: 12.6, windX: 1e9, botDifficulty: "hard", visibility: 1e12 } },
      { type: "setTimeOfDay", hour: 31.5, moonlight: 7 },
      { type: "settleWeather", ground: { wet: 3, puddles: -1 } },
      { type: "addSoldier", init: { name: "x".repeat(200), team: 1, isBot: true, x: 3, y: 4, skin: 2.5 } },
      { type: "spawnVehicle", def: "pickup", x: 5, y: 5, angle: 100, roomy: true },
      debugAction("kit.arm", 1, "longshot", { mag: 2 }),
    ];
    for (const action of actions) {
      const once = cleanAction(action)!;
      expect(once).not.toBeNull();
      expect(cleanAction(once)).toEqual(once);
      expect(cleanAction(JSON.parse(JSON.stringify(once)) as SimAction)).toEqual(once);
    }
  });

  test("the log keeps its own copy of an action: changing what was handed in changes nothing", () => {
    const sim = fresh();
    const rules: Partial<SimRules> = { godMode: true };
    sim.dispatch({ type: "setRules", rules });
    rules.godMode = false;
    expect(sim.actionLog[0]!.action).toEqual({ type: "setRules", rules: { godMode: true } });
  });

  test("the debug teleport and the kit shortcuts are actions too", () => {
    const sim = fresh();
    const me = sim.addSoldier({ name: "A", team: 0 });
    expect(sim.dispatch({ type: "teleport", id: me.id, x: 12.5, y: 9.5 })).toBe(true);
    expect([me.x, me.y, me.vx, me.vy]).toEqual([12.5, 9.5, 0, 0]);
    const uid = sim.dispatch(debugAction("kit.arm", me.id, "longshot", { mag: 2 }));
    expect(held(me)).toMatchObject({ uid, def: "longshot", mag: 2 });
    expect(sim.dispatch(debugAction("kit.arm", me.id, "no-such-item"))).toBe(-1);
    expect(sim.dispatch({ type: "debug", op: "no-such-op", args: [] })).toBeUndefined();
    expect(sim.actionLog.slice(1).map((l) => l.action.type)).toEqual(["teleport", "debug", "debug", "debug"]);
  });
});

describe("setRules is checked and clamped", () => {
  test("unknown keys and values of the wrong kind are dropped; numbers are held to their ranges", () => {
    const clean = cleanRules({
      godMode: "yes",
      armour: true,
      respawnDelay: -5,
      botRespawnDelay: Number.NaN,
      visibility: 5000,
      stepHearing: Number.POSITIVE_INFINITY,
      rain: 3,
      botViewHalfWidth: 0,
      botDifficulty: "legendary",
      teamBotDifficulty: ["hard", "legendary", 4],
      hack: 1,
      __proto__: { godMode: true },
    });
    expect(clean).toEqual({ armour: true, respawnDelay: 0, visibility: 1000, rain: 1, botViewHalfWidth: 1, teamBotDifficulty: ["hard", "", ""] });
    expect(cleanRules(null)).toEqual({});
    expect(cleanRules({ botDifficulty: "expert" })).toEqual({ botDifficulty: "expert" });
  });

  test("every default rule passes the check unchanged", () => {
    expect(cleanRules(DEFAULT_RULES)).toEqual(DEFAULT_RULES);
  });

  test("the action writes only the keys it names", () => {
    const sim = fresh();
    sim.dispatch({ type: "setRules", rules: { respawnDelay: 1e12, friendlyFire: true, nope: 1 } as Partial<SimRules> });
    expect(sim.rules.respawnDelay).toBe(1e9);
    expect(sim.rules.friendlyFire).toBe(true);
    // (The sandbox's own rule on top of the defaults: building is allowed there.)
    expect(sim.rules).toEqual({ ...DEFAULT_RULES, building: true, ...OPTS.rules, respawnDelay: 1e9, friendlyFire: true });
  });
});

describe("the action log, with each tick's commands, replays a session", () => {
  /** What the player does on tick `t`: runs a loop, turns, fires in bursts, throws now and then. */
  function commandAt(t: number): Command {
    const a = t * 0.013;
    return { moveX: Math.round(Math.cos(a) * 8) / 8, moveY: Math.round(Math.sin(a * 0.7) * 8) / 8, aimAngle: (t % 400) / 64, aimDist: 6, buttons: t % 90 < 30 ? BUTTON.Fire : t % 500 === 250 ? BUTTON.Reload : 0, slot: t % 640 === 320 ? 3 : t % 640 === 400 ? 0 : -1 };
  }

  /** The session: a fight with bots, and a sandbox's worth of actions along the way. Returns the hash after every tick. */
  function play(sim: Sim, ticks: number, commands: CommandSet[]): number[] {
    const hashes: number[] = [];
    const me = sim.addSoldier({ name: "Player", team: 0 });
    for (let i = 0; i < 3; i++) sim.addSoldier({ name: `Foe ${i}`, team: 1, isBot: true });
    sim.addSoldier({ name: "Mate", team: 0, isBot: true });
    let mine = me.id;
    for (let t = 1; t <= ticks; t++) {
      if (t === 40) sim.give(mine, "scattergun");
      if (t === 90) sim.dispatch({ type: "setRules", rules: { friendlyFire: true, botDifficulty: "hard" } });
      if (t === 150) sim.spawnVehicle("pickup", 30.5, 20.5, 0.4);
      if (t === 200) sim.addSoldier({ name: "Late", team: 1, isBot: true });
      if (t === 260) sim.dispatch({ type: "teleport", id: mine, x: 20.5, y: 20.5 });
      if (t === 300) sim.dispatch(debugAction("kit.arm", mine, "longshot", { mag: 3 }));
      if (t === 380) {
        const to = sim.state.soldiers.find((s) => s.isBot && s.team === 0)!.id;
        if (sim.takeControl(mine, to)) mine = to;
      }
      if (t === 450) sim.removeVehicles();
      if (t === 520) sim.removeSoldier(sim.state.soldiers.find((s) => s.isBot && s.team === 1)!.id);
      if (t === 600) {
        sim.reset();
        sim.refill(mine);
      }
      const set: CommandSet = new Map([[mine, commandAt(t)]]);
      commands.push(set);
      sim.step(set);
      hashes.push(sim.stateHash());
    }
    return hashes;
  }

  test("to the same state hash after every tick, a restart in the middle included", () => {
    const TICKS = 760;
    const first = fresh();
    const commands: CommandSet[] = [];
    const hashes = play(first, TICKS, commands);
    expect(first.actionLog.length).toBeGreaterThan(12);

    const again = fresh();
    const playback = new ActionPlayback(first.actionLog);
    for (let i = 0; i < TICKS; i++) {
      again.step(commands[i]!, playback.due(again.state.tick + 1));
      if (again.stateHash() !== hashes[i]) throw new Error(`the replay left the session at step ${i + 1}`);
    }
    expect(playback.done).toBe(true);
    // What the replay took is what the session took.
    expect(again.actionLog).toEqual(first.actionLog);
    // And the session really did things: shots were fired, the restart came.
    expect(first.state.tick).toBe(TICKS - 599);
  });

  test("the log survives JSON: a replay from the stored text agrees", () => {
    const first = fresh();
    const commands: CommandSet[] = [];
    const hashes = play(first, 320, commands);
    const stored = JSON.parse(JSON.stringify(first.actionLog)) as typeof first.actionLog;
    const again = fresh();
    const playback = new ActionPlayback(stored);
    for (let i = 0; i < 320; i++) again.step(commands[i]!, playback.due(again.state.tick + 1));
    expect(again.stateHash()).toBe(hashes[319]!);
  });
});
