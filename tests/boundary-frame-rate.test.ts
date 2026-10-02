/**
 * The sim boundary's first acceptance (docs/plan M3, defect H2): a scripted
 * session played through the real Game at 60 and at 144 frames a second
 * leaves the same state hash after every tick — while the weather changes,
 * the hour turns and the sandbox's actions come in.
 *
 * Before, the game eased the weather with the frame's dt and pushed wind,
 * visibility, hearing, rain, wet and the dark into the sim's rules every
 * rendered frame, so the sim depended on the frame rate. Now the weather and
 * the hour are the sim's own, moved by its ticks, and everything the game
 * asks of it is an action.
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { BUTTON, type Command } from "../src/sim/command";
import { VEHICLE } from "../src/sim/vehicles/vehicle";
import { WRECK } from "../src/sim/vehicles/wreck";
import { headlessGame } from "./game-fixtures";

const TICKS = 640;

/** What the player's command is forced to on tick `t` (every field the frame could otherwise shape). */
function forcedAt(t: number): Partial<Command> {
  const turn = t * 0.011;
  return {
    moveX: t % 200 < 120 ? 1 : -0.5,
    moveY: t % 150 < 60 ? 0.5 : -1,
    aimAngle: turn % 6.28,
    aimDist: 7,
    buttons: (t % 80 < 25 ? BUTTON.Fire : 0) | (t % 300 > 280 ? BUTTON.Crouch : 0),
    slot: t === 350 ? 1 : t === 500 ? 0 : -1,
  };
}

interface Run {
  /** The state hash after tick i (index 0: before the first). */
  readonly hashes: number[];
  readonly frames: number;
  readonly actions: string[];
  readonly end: { rain: number; wet: number; dark: number; visibility: number; vehicles: number; soldiers: number };
}

/** Play the session at `fps` frames a second: the same inputs on the same ticks. */
function play(fps: number): Run {
  const { game } = headlessGame({ map: DUST_YARD, bots: [1, 2], seed: 9, settings: { godMode: true } });
  const sim = game.sim;
  const hashes: number[] = [];
  game.onTick = (t) => {
    // The state as tick t − 1 left it (and, for t = 1, as the match was made).
    hashes[t - 1] = sim.stateHash();
    game.forced = forcedAt(t);
    const s = game.settings;
    if (t === 40) Object.assign(s, { weather: "storm", weatherIntensity: 0.9, windStrength: 11, windFrom: 230 });
    if (t === 120) Object.assign(s, { timeOfDay: 0, moonlight: 0.3 });
    if (t === 330) Object.assign(s, { friendlyFire: true, botDifficulty: "hard", fogOfWar: false });
    if (t === 420) Object.assign(s, { weather: "snow", weatherIntensity: 0.6, windStrength: 2.5 });
    if (t === 40 || t === 120 || t === 330 || t === 420) game.applySettings();
    if (t === 200) game.dispatch({ type: "give", id: game.localId, item: "scattergun" });
    if (t === 260) game.dispatch({ type: "spawnVehicle", def: "pickup", x: 30.5, y: 20.5, angle: 0.4 });
    if (t === 300) game.dispatch({ type: "addSoldier", init: { name: "Late", team: 1, isBot: true } });
    if (t === 480) game.dispatch({ type: "refill", id: game.localId });
    if (t === 560) game.dispatch({ type: "setTimeOfDay", hour: 6.5 });
  };
  let frames = 0;
  while (sim.state.tick < TICKS) {
    game.advance(1 / fps, false);
    frames++;
  }
  hashes[sim.state.tick] = sim.stateHash();
  const env = sim.state.env!;
  return {
    hashes: hashes.slice(0, TICKS + 1),
    frames,
    // (The log of what was asked is the server's: its sim is the one that takes actions.)
    actions: game.authority.actionLog.map((l) => `${l.tick} ${l.action.type}`),
    end: { rain: env.mix.rain, wet: env.ground.wet, dark: sim.rules.dark, visibility: sim.rules.visibility, vehicles: sim.world.all(VEHICLE).length + sim.world.all(WRECK).length, soldiers: sim.state.soldiers.length },
  };
}

describe("the sim does not depend on the frame rate", () => {
  const at60 = play(60);
  const at144 = play(144);

  test("60 and 144 frames a second: the same state hash after every tick", () => {
    expect(at60.frames).toBeLessThan(at144.frames / 2);
    expect(at60.hashes).toHaveLength(TICKS + 1);
    for (let t = 0; t <= TICKS; t++) {
      if (at60.hashes[t] !== at144.hashes[t]) throw new Error(`the two runs part after tick ${t}`);
    }
  });

  test("the session really changed the weather, the hour and the world", () => {
    // The storm came in and gave way to snow; the ground is still wet; the hour was turned to night, then to dawn.
    expect(at60.end.rain).toBeLessThan(0.5);
    expect(at60.end.wet).toBeGreaterThan(0.1);
    expect(at60.end.dark).toBeLessThan(1);
    expect(at60.end.visibility).toBeLessThan(1000);
    // The pickup put down on tick 260 is there (or its wreck: a fight went on round it).
    expect(at60.end.vehicles).toBe(1);
    expect(at60.end.soldiers).toBe(5);
    expect(new Set(at60.hashes).size).toBeGreaterThan(TICKS * 0.95);
  });

  test("every input reached the sim as an action on the tick it was made for: the same log at both rates", () => {
    expect(at60.actions).toEqual(at144.actions);
    const made = at60.actions.filter((a) => !a.startsWith("1 "));
    expect(made).toEqual([
      "40 setWeatherTarget",
      "120 setTimeOfDay",
      "200 give",
      "260 spawnVehicle",
      "300 addSoldier",
      "330 setRules",
      "420 setWeatherTarget",
      "480 refill",
      "560 setTimeOfDay",
    ]);
  });

  test("nothing is asked of the sim per frame: a second of idle frames adds no action", () => {
    const { game } = headlessGame({ map: DUST_YARD, bots: [0, 1], settings: { weather: "rain", timeOfDay: 21 } });
    const logged = game.authority.actionLog.length;
    for (let i = 0; i < 144; i++) game.advance(1 / 144, false);
    expect(game.authority.actionLog.length).toBe(logged);
    // A setting written without a word is asked for once, at the next frame — not on every frame after.
    game.settings.weather = "mist";
    game.settings.timeOfDay = 3;
    for (let i = 0; i < 30; i++) game.advance(1 / 144, false);
    expect(game.authority.actionLog.slice(logged).map((l) => l.action.type).sort()).toEqual(["setTimeOfDay", "setWeatherTarget"]);
  });
});
