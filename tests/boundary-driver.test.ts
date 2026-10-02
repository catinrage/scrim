/**
 * The driver seam (client/driver.ts): the game advances its sim, hands it
 * actions and reads it through a `SimDriver`. The game's own is a replica's
 * (client/replica-driver.ts: its server in the page, client/listen.ts);
 * `LocalDriver` is the stepping as it was, kept as a fallback. Checked here:
 * the local driver steps as the game's loop did, nothing the game does to its
 * sim goes round its driver — either one —, and the two play alike.
 */
import { describe, expect, test } from "bun:test";
import { LocalDriver, type SimDriver } from "../src/client/driver";
import { openMatch } from "../src/client/listen";
import { ReplicaDriver } from "../src/client/replica-driver";
import { DUST_YARD } from "../src/maps/dust-yard";
import type { SimAction } from "../src/sim/actions";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import { parseMap } from "../src/sim/map-parser";
import { Sim, type CommandSet } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { headlessGame } from "./game-fixtures";
import { knownState } from "../src/net/state-plan";
import { hashValue } from "../src/sim/hash";

const NONE: CommandSet = new Map();

describe("LocalDriver", () => {
  test("makes the ticks a frame owes, asking for each one's commands just before it", () => {
    const sim = new Sim(parseMap(DUST_YARD), { seed: 2 });
    const me = sim.addSoldier({ name: "A", team: 0 });
    const driver = new LocalDriver(sim);
    const asked: number[] = [];
    const commands = (): CommandSet => {
      asked.push(sim.state.tick);
      return new Map<number, Command>([[me.id, { ...idleCommand(), moveX: 1 }]]);
    };
    // A long frame owes several ticks: one command sampled per tick, never one for the frame.
    expect(driver.advance(TICK_DT * 3 + 1e-6, commands)).toBe(3);
    expect(asked).toEqual([0, 1, 2]);
    expect(sim.state.tick).toBe(3);
    expect(driver.alpha).toBeGreaterThanOrEqual(0);
    expect(driver.alpha).toBeLessThan(0.01);
    // Half a tick: nothing yet, and the frame stands half way to the next.
    expect(driver.advance(TICK_DT / 2, commands)).toBe(0);
    expect(driver.alpha).toBeCloseTo(0.5, 3);
    expect(driver.advance(TICK_DT / 2, commands)).toBe(1);
  });

  test("slow motion and pause scale its time; resync drops what was left of a tick", () => {
    const sim = new Sim(parseMap(DUST_YARD), { seed: 2 });
    const driver = new LocalDriver(sim);
    driver.timeScale = 0.5;
    expect(driver.advance(TICK_DT * 4 + 1e-6, () => NONE)).toBe(2);
    driver.timeScale = 0;
    expect(driver.advance(1, () => NONE)).toBe(0);
    driver.timeScale = 1;
    driver.advance(TICK_DT * 0.75, () => NONE);
    expect(driver.alpha).toBeCloseTo(0.75, 3);
    driver.resync();
    expect(driver.alpha).toBe(0);
  });

  test("its view and its events are the sim's; an action dispatched reaches the sim and its log", () => {
    const sim = new Sim(parseMap(DUST_YARD), { seed: 2 });
    const driver = new LocalDriver(sim);
    expect(driver.view.state).toBe(sim.state);
    let spawned = 0;
    driver.events.on("spawn", () => spawned++);
    const id = driver.dispatch({ type: "addSoldier", init: { name: "A", team: 0 } });
    expect(sim.soldier(id!)?.name).toBe("A");
    expect(spawned).toBe(1);
    expect(sim.actionLog).toHaveLength(1);
  });

  test("a local game keeps no replay: the action log is held to its newest part", () => {
    const sim = new Sim(parseMap(DUST_YARD), { seed: 2 });
    const driver = new LocalDriver(sim);
    for (let i = 0; i < 5000; i++) driver.dispatch({ type: "setRules", rules: { armour: i % 2 === 0 } });
    driver.advance(TICK_DT + 1e-6, () => NONE);
    expect(sim.actionLog.length).toBe(2048);
    expect(sim.actionLog.at(-1)).toEqual({ tick: 1, action: { type: "setRules", rules: { armour: false } } });
  });
});

/** A driver that counts what goes through it and hands it on to `local` (default: a local driver of `sim`). */
function spy(sim: Sim, local: SimDriver = new LocalDriver(sim)): SimDriver & { actions: SimAction[]; advances: number; asked: number } {
  const s = {
    actions: [] as SimAction[],
    advances: 0,
    asked: 0,
    get view() {
      return local.view;
    },
    get events() {
      return local.events;
    },
    get alpha() {
      return local.alpha;
    },
    get timeScale() {
      return local.timeScale;
    },
    set timeScale(v: number) {
      local.timeScale = v;
    },
    advance(realSeconds: number, commands: () => CommandSet): number {
      s.advances++;
      return local.advance(realSeconds, () => {
        s.asked++;
        return commands();
      });
    },
    dispatch: ((action: SimAction) => {
      s.actions.push(action);
      return local.dispatch(action);
    }) as SimDriver["dispatch"],
    resync: () => local.resync(),
    close: () => local.close(),
    authority: (writing?: boolean) => local.authority?.(writing),
    sync: (deep?: boolean) => local.sync?.(deep),
  };
  return s;
}

describe("the game goes through its driver", () => {
  test("every tick and every action of a session passes it; nothing reaches the sim round it", () => {
    let driver: ReturnType<typeof spy> | null = null;
    const { game } = headlessGame({ map: DUST_YARD, bots: [1, 1], driver: (sim) => (driver = spy(sim)) });
    const d = driver!;
    expect(game.driver).toBe(d);
    const logged = game.sim.actionLog.length;
    game.forced = { moveX: 1, buttons: BUTTON.Fire };
    for (let i = 0; i < 120; i++) game.advance(1 / 60, false);
    // The panel's settings, a restart, a body taken, a teleport, a kit, the weather: all the game's ways to change the sim.
    Object.assign(game.settings, { godMode: true, timeOfDay: 2, weather: "rain", slowMotion: 0.5 });
    game.applySettings();
    expect(d.timeScale).toBe(0.5);
    game.settings.skinRaiders = "guerrilla";
    game.applySettings();
    game.teleport(20.5, 20.5);
    const bot = game.sim.state.soldiers.find((s) => s.isBot && s.team === 0)!;
    expect(game.takeControl(bot.id)).toBe(true);
    game.restart(false);
    game.weather.settle(game.settings, { wet: 1 });
    for (let i = 0; i < 60; i++) game.advance(1 / 60, false);
    expect(d.advances).toBe(180);
    expect(d.asked).toBe(game.sim.state.tick + 128);
    // What the sim logged since the match was made is exactly what the driver was handed.
    expect(game.sim.actionLog.slice(logged).map((l) => l.action)).toEqual(d.actions);
    expect(d.actions.map((a) => a.type)).toEqual(["setRules", "setTimeOfDay", "setWeatherTarget", "setSkin", "teleport", "takeControl", "reset", "setWeatherTarget", "settleWeather"]);
  });

  test("by default the driver is a replica's, its server in the page: the game's sim is never stepped; `local` steps it in the page", () => {
    const served = headlessGame({ map: DUST_YARD, bots: [1, 1] }).game;
    expect(served.driver).toBeInstanceOf(ReplicaDriver);
    expect(served.authority).not.toBe(served.sim);
    expect(() => served.sim.step(NONE)).toThrow("never stepped");
    for (let i = 0; i < 30; i++) served.advance(1 / 60, false);
    expect([served.sim.state.tick, served.authority.state.tick]).toEqual([32, 32]);
    // (The server's state as a client may know it: nothing of the server's own is sent, to this page's client either.)
    expect(served.sim.stateHash()).toBe(hashValue(knownState(served.authority.state)));
    const local = headlessGame({ map: DUST_YARD, bots: [1, 1], local: true }).game;
    expect(local.driver).toBeInstanceOf(LocalDriver);
    expect(local.authority).toBe(local.sim);
  });

  test("through the server too, every tick and every action of a session passes the driver, and reaches the server's sim", () => {
    let driver: ReturnType<typeof spy> | null = null;
    const { game } = headlessGame({
      map: DUST_YARD,
      bots: [1, 1],
      open: (recipe) => {
        const opened = openMatch(recipe);
        driver = spy(opened.sim, opened.driver);
        return { ...opened, driver };
      },
    });
    const d = driver!;
    expect(game.driver).toBe(d);
    const logged = game.authority.actionLog.length;
    game.forced = { moveX: 1, buttons: BUTTON.Fire };
    for (let i = 0; i < 120; i++) game.advance(1 / 60, false);
    Object.assign(game.settings, { godMode: true, timeOfDay: 2, weather: "rain", slowMotion: 0.5 });
    game.applySettings();
    expect(d.timeScale).toBe(0.5);
    game.settings.skinRaiders = "guerrilla";
    game.applySettings();
    game.teleport(20.5, 20.5);
    const bot = game.sim.state.soldiers.find((s) => s.isBot && s.team === 0)!;
    expect(game.takeControl(bot.id)).toBe(true);
    expect(game.localId).toBe(bot.id);
    game.restart(false);
    game.weather.settle(game.settings, { wet: 1 });
    for (let i = 0; i < 60; i++) game.advance(1 / 60, false);
    expect(d.advances).toBe(180);
    expect(d.asked).toBe(game.sim.state.tick + 128);
    // What the server's sim logged since the match was made is exactly what the driver was handed.
    expect(game.authority.actionLog.slice(logged).map((l) => l.action)).toEqual(d.actions);
    expect(d.actions.map((a) => a.type)).toEqual(["setRules", "setTimeOfDay", "setWeatherTarget", "setSkin", "teleport", "takeControl", "reset", "setWeatherTarget", "settleWeather"]);
    expect(game.sim.stateHash()).toBe(hashValue(knownState(game.authority.state)));
  });

  test("the seam changes nothing: a game on a pass-through driver plays tick for tick as one on the default", () => {
    const play = (through: boolean): number[] => {
      // (The default is the page's server and a replica; the pass-through steps a local sim: the two play alike.)
      const { game } = headlessGame({ map: DUST_YARD, bots: [1, 2], seed: 3, ...(through ? { driver: (sim: Sim) => spy(sim) } : {}) });
      const hashes: number[] = [];
      game.onTick = (t) => {
        // (As a client may know it: the replica holds no more, the local sim is cut the same way.)
        hashes.push(hashValue(knownState(game.sim.state)));
        game.forced = { moveX: t % 100 < 50 ? 1 : -1, aimAngle: t / 40, aimDist: 6, buttons: t % 60 < 20 ? BUTTON.Fire : 0 };
      };
      for (let i = 0; i < 200; i++) game.advance(1 / 60, false);
      return hashes;
    };
    expect(play(true)).toEqual(play(false));
  });
});
