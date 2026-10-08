/**
 * The main menu at the computer's hour (client/backdrop/clock.ts, the director's clock: client/backdrop/director.ts).
 */
import { afterEach, describe, expect, test } from "bun:test";
import { addressHour, localHour, menuClock, stageAt } from "../src/client/backdrop/clock";
import { backdropOptions, BackdropDirector, DIRECTOR } from "../src/client/backdrop/director";
import { DEPOT_STAGE, MENU_STAGE } from "../src/client/looks/backdrops";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { gamesToEnd } from "./game-fixtures";

const games = gamesToEnd();
afterEach(() => games.end());

/** Run `seconds` of frames at 30 a second, the director first each frame (as the shell's system does). */
function play(game: ReturnType<typeof games.make>["game"], director: BackdropDirector, seconds: number, render = false): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) {
    director.update(1 / 30, 1 / 30);
    game.advance(1 / 30, render);
  }
}

describe("the menu's hour is the computer's", () => {
  test("the local hour of a clock: its hours with the minutes and seconds as their fraction", () => {
    expect(localHour(new Date(2026, 9, 8, 12, 0, 0))).toBe(12);
    expect(localHour(new Date(2026, 9, 8, 6, 45, 0))).toBe(6.75);
    expect(localHour(new Date(2026, 9, 8, 23, 59, 59))).toBeCloseTo(23.99972, 4);
    expect(localHour(new Date(2026, 9, 9, 0, 30, 0))).toBe(0.5);
  });

  test("where the hour comes from: the address's (?time=), none on the shot harness's page, else the computer's clock", () => {
    let now = new Date(2026, 9, 8, 12, 30, 0);
    const clock = menuClock(new URLSearchParams("menu=1"), () => now);
    expect(clock?.()).toBe(12.5);
    // Read afresh each time it is asked: the clock moves on.
    now = new Date(2026, 9, 8, 18, 15, 0);
    expect(clock?.()).toBe(18.25);
    expect(menuClock(new URLSearchParams(""), () => now)?.()).toBe(18.25);
    // The shot harness's page keeps the stage's own hour — unless its address names one.
    expect(menuClock(new URLSearchParams("manual&menu=1"), () => now)).toBeNull();
    expect(menuClock(new URLSearchParams("manual&menu=1&time=6"), () => now)?.()).toBe(6);
    expect(menuClock(new URLSearchParams("menu=1&time=19.5"), () => now)?.()).toBe(19.5);
    // Not an hour: the clock.
    expect([addressHour(new URLSearchParams("time=25")), addressHour(new URLSearchParams("time=")), addressHour(new URLSearchParams("time=dusk"))]).toEqual([null, null, null]);
    expect(menuClock(new URLSearchParams("menu=1&time=-3"), () => now)?.()).toBe(18.25);
  });

  test("the menu's stage takes the clock's hour; a game's own stage (Heist's night) keeps its own", () => {
    expect(MENU_STAGE.clock).toBe(true);
    expect(stageAt(MENU_STAGE, () => 12).hour).toBe(12);
    expect(stageAt(MENU_STAGE, () => 24).hour).toBe(0);
    expect(stageAt(MENU_STAGE, null)).toBe(MENU_STAGE);
    expect(stageAt(DEPOT_STAGE, () => 12)).toBe(DEPOT_STAGE);
    // The match behind the menu opens at it: the sim is handed the hour as an input, nothing more.
    expect(backdropOptions(stageAt(MENU_STAGE, () => 12.5), DEFAULT_SETTINGS).settings?.timeOfDay).toBe(12.5);
  });

  test("while the menu stays it follows the clock — every half minute, eased —; a scene asked for holds it; null goes back to the clock's now", () => {
    let hour = 12;
    const clock = () => hour;
    const { game } = games.make(backdropOptions(stageAt(MENU_STAGE, clock), DEFAULT_SETTINGS));
    const director = new BackdropDirector(game, MENU_STAGE, true, undefined, clock);
    const hours = () => game.authority.actionLog.filter((l) => l.action.type === "setTimeOfDay").map((l) => l.action);
    expect(game.settings.timeOfDay).toBe(12);
    expect(director.ownHour()).toBe(12);
    // The clock unchanged: nothing asked, however long the menu stays.
    play(game, director, DIRECTOR.clockEvery + 1);
    expect(hours()).toEqual([]);
    // Half a minute later the clock has moved on (a quarter hour, to be seen in a test): the sim is asked for it, once.
    hour = 12.25;
    play(game, director, DIRECTOR.clockEvery + 1);
    expect(hours()).toEqual([{ type: "setTimeOfDay", hour: 12.25, ease: DIRECTOR.hourRate }]);
    play(game, director, 3);
    expect(game.settings.timeOfDay).toBeCloseTo(12.25, 3);
    // The setup's scene: its hour, and the clock waits.
    director.preview({ hour: 2, weather: "snow", weatherIntensity: 0.8 });
    hour = 12.5;
    play(game, director, DIRECTOR.clockEvery * 2 + 1);
    expect(hours().map((a) => (a as { hour: number }).hour)).toEqual([12.25, 2]);
    // Back to the menu's own: the clock's hour now.
    director.preview(null);
    expect(hours().map((a) => (a as { hour: number }).hour)).toEqual([12.25, 2, 12.5]);
    play(game, director, 6);
    expect(game.settings.timeOfDay).toBe(12.5);
  });

  test("a stage with no clock to read stands at its own hour", () => {
    const { game } = games.make(backdropOptions(MENU_STAGE, DEFAULT_SETTINGS));
    const director = new BackdropDirector(game, MENU_STAGE);
    play(game, director, DIRECTOR.clockEvery * 2);
    expect(game.authority.actionLog.filter((l) => l.action.type === "setTimeOfDay")).toEqual([]);
    expect(game.settings.timeOfDay).toBe(MENU_STAGE.hour);
  });
});
