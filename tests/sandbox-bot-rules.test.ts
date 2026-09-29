/**
 * The playtest round's sandbox rules, wired like friendly fire: the bots'
 * difficulty (F1 › Bots, `?difficulty=`) and solid soldiers (F1 › Rules,
 * `?solid=0`) — their defaults, their way into the sim's rules, the page
 * URL and the HUD's rule badges.
 */
import { describe, expect, test } from "bun:test";
import { rulesFrom } from "../src/client/game";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { optionsFromQuery } from "../src/client/url-options";
import { DEFAULT_RULES } from "../src/sim/state";
import { sandboxStatus } from "../src/ui/format";

const query = (q: string) => optionsFromQuery(new URLSearchParams(q)).settings ?? {};

describe("bot difficulty", () => {
  test("Normal by default, and it reaches the sim's rules", () => {
    expect(DEFAULT_SETTINGS.botDifficulty).toBe("normal");
    expect(DEFAULT_RULES.botDifficulty).toBe("normal");
    expect(rulesFrom(DEFAULT_SETTINGS).botDifficulty).toBe("normal");
    expect(rulesFrom({ ...DEFAULT_SETTINGS, botDifficulty: "expert" }).botDifficulty).toBe("expert");
  });

  test("?difficulty=easy|normal|hard|expert (any case); anything else is ignored", () => {
    for (const d of ["easy", "normal", "hard", "expert"]) expect(query(`difficulty=${d}`).botDifficulty).toBe(d);
    expect(query("difficulty=Hard").botDifficulty).toBe("hard");
    expect(query("difficulty=nightmare").botDifficulty).toBeUndefined();
    expect(query("live").botDifficulty).toBeUndefined();
    // It leaves the other options alone.
    expect(query("manual&difficulty=hard").botsAi).toBe(false);
  });

  test("shows in the HUD's rule badges when not Normal", () => {
    expect(sandboxStatus(DEFAULT_SETTINGS)).toEqual([]);
    expect(sandboxStatus({ ...DEFAULT_SETTINGS, botDifficulty: "easy" })).toEqual(["Easy bots"]);
    expect(sandboxStatus({ ...DEFAULT_SETTINGS, botDifficulty: "expert" })).toEqual(["Expert bots"]);
  });
});

describe("solid soldiers", () => {
  test("on by default, and it reaches the sim's rules", () => {
    expect(DEFAULT_SETTINGS.solidSoldiers).toBe(true);
    expect(DEFAULT_RULES.solidSoldiers).toBe(true);
    expect(rulesFrom(DEFAULT_SETTINGS).solidSoldiers).toBe(true);
    expect(rulesFrom({ ...DEFAULT_SETTINGS, solidSoldiers: false }).solidSoldiers).toBe(false);
  });

  test("?solid=0 (or off, false) lets soldiers pass through; ?solid=1 keeps them solid", () => {
    for (const off of ["0", "off", "false"]) expect(query(`solid=${off}`).solidSoldiers).toBe(false);
    expect(query("solid=1").solidSoldiers).toBe(true);
    expect(query("live").solidSoldiers).toBeUndefined();
  });

  test("shows in the HUD's rule badges only when off", () => {
    expect(sandboxStatus({ ...DEFAULT_SETTINGS, solidSoldiers: false })).toEqual(["Soldiers pass through"]);
    expect(sandboxStatus({ ...DEFAULT_SETTINGS, solidSoldiers: false, botDifficulty: "hard" })).toEqual(["Soldiers pass through", "Hard bots"]);
  });
});
