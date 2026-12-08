/**
 * The console's completion (src/client/console/complete.ts; shell.md SH.5):
 * the first word completes to a command or a variable, a word after it to
 * what that argument may be — drawn from the game's own registries and from
 * the match that runs —, the best fit first.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { ghostOf, putWord, sharedStart, type Completion } from "../src/client/console";
import { fitting } from "../src/client/console/complete";
import { ConsoleHistory, HISTORY_KEY, HISTORY_MAX } from "../src/client/console/history";
import { mapById } from "../src/maps";
import { modeById } from "../src/sim/teams/modes";
import { MemoryStorage, sessionConsole } from "./console-fixtures";
import { endSessions } from "./session-fixtures";
import { withTestMode } from "./test-kinds";

afterEach(endSessions);

const yard = (): ReturnType<typeof sessionConsole> => sessionConsole({ map: mapById("dust-yard") });
const values = (c: Completion, n = 99): string[] => c.candidates.slice(0, n).map((x) => x.value);

describe("the first word", () => {
  test("completes to the commands and the variables that begin with what is typed, commands first; the best is the ghost", () => {
    const c = yard();
    const gi = c.core.complete("gi", 2);
    expect([values(gi), ghostOf(gi), gi.leading, gi.usage, gi.help]).toEqual([["give"], "ve", 1, "give <item>", "A fresh item into your hands."]);
    const g = c.core.complete("g", 1);
    // (The Game tab's first setting is the player's name.)
    expect(values(g, 3)).toEqual(["give", "god", "game.name"]);
    expect([ghostOf(g), sharedStart(g)]).toEqual(["ive", "g"]);
    const audio = c.core.complete("audio.", 6);
    expect([values(audio), sharedStart(audio)]).toEqual([["audio.master", "audio.effects", "audio.ambience", "audio.interface"], "audio."]);
    expect(audio.candidates[0]).toEqual({ value: "audio.master", hint: "80 %", help: "Everything." });
  });

  test("a part of a name finds it too, after the names that begin with it; nothing typed offers nothing — until Tab asks", () => {
    const c = yard();
    const master = c.core.complete("master", 6);
    expect([values(master), master.leading, ghostOf(master)]).toEqual([["audio.master"], 0, ""]);
    const fog = c.core.complete("fog", 3);
    expect(values(fog)).toEqual(["rules.fog", "mp.fog_of_war", "video.viewport"]);
    // "re": the commands that begin with it, then a variable with a part that does, then what only holds it.
    const re = values(c.core.complete("re", 2));
    expect(re.slice(0, 5)).toEqual(["restart", "record", "replay", "refill", "reset"]);
    expect(re.indexOf("access.reduce_motion")).toBeGreaterThan(re.indexOf("reset"));
    expect(values(c.core.complete("", 0))).toEqual([]);
    const all = values(c.core.complete("", 0, true));
    expect([all[0], all.includes("audio.master"), all.some((v) => v.startsWith("test-"))]).toEqual(["help", true, false]);
  });

  test("ranks: what begins with the word, then a part that does, then what holds it — in its name, or beside it", () => {
    const pool = [
      { value: "ak47", hint: "AK-47", help: "" },
      { value: "awp", hint: "AWP", help: "" },
      { value: "sidearm", hint: "Sidearm", help: "" },
      { value: "five-seven", hint: "Five-SeveN", help: "" },
    ];
    // (One letter finds what begins with it; two, a part of a name; three, anything that holds them.)
    expect([fitting(pool, "a").candidates.map((x) => x.value), fitting(pool, "a").leading]).toEqual([["ak47", "awp"], 2]);
    expect(fitting(pool, "arm").candidates.map((x) => x.value)).toEqual(["sidearm"]);
    expect(fitting(pool, "se").candidates.map((x) => x.value)).toEqual(["five-seven"]);
    expect(fitting(pool, "ak-").candidates.map((x) => x.value)).toEqual(["ak47"]);
    expect(fitting(pool, "zz").candidates).toEqual([]);
  });
});

describe("an argument", () => {
  test("an item, a vehicle, a map, a mode, a weather: from their registries, by id, their names beside them", () => {
    const c = yard();
    const a = c.core.complete("give a", 6);
    expect([values(a, 3), ghostOf(a), a.candidates[0]]).toEqual([["ak47", "aug", "awp"], "k47", { value: "ak47", hint: "AK-47", help: "Rifles" }]);
    expect(c.core.complete("give ", 5).candidates.length).toBeGreaterThan(60);
    expect(c.core.complete("give ", 5).candidates.some((x) => x.value.startsWith("test-"))).toBe(false);
    expect(values(c.core.complete("spawn ", 6))).toEqual(["pickup", "humvee", "quad"]);
    // The grounds the match's mode is played on; the modes a page can play; no test's own.
    expect(values(c.core.complete("map ", 4))).toEqual(["dust-yard", "dust-valley", "old-town", "harbor", "frostpeak", "harbor-strike"]);
    expect(values(c.core.complete("mode ", 5))).toEqual(["sandbox", "tdm", "dm", "elimination", "heist", "strike", "strike-practice", "beacon", "nightfall", "ctf", "deadwatch", "wildcard", "shardfall", "shardfall-demo", "tutorial", "basewar", "battle-royale"]);
    expect(values(c.core.complete("weather ", 8))).toEqual(["clear", "windy", "mist", "rain", "storm", "snow", "blizzard"]);
    expect(values(c.core.complete("weather r", 9))).toEqual(["rain"]);
    // The second argument is its own (an amount: nothing to offer), and past the last there is nothing.
    expect(values(c.core.complete("weather rain ", 13))).toEqual([]);
    expect(values(c.core.complete("refill ", 7))).toEqual([]);
  });

  test("the match's own: its teams, its soldiers; a setting's values; a command's or a variable's name", () => {
    const c = yard();
    expect(c.core.complete("bots ", 5).candidates).toEqual([
      { value: "raiders", hint: "Raiders", help: "" },
      { value: "taskforce", hint: "Task Force", help: "" },
    ]);
    expect(values(c.core.complete("control ", 8))).toEqual(["Viper", "home"]);
    expect(values(c.core.complete("time ", 5))).toEqual(["noon", "golden", "night", "default"]);
    expect(values(c.core.complete("slowmo ", 7))).toEqual(["full", "half", "quarter", "default"]);
    expect(values(c.core.complete("hitboxes ", 9))).toEqual(["on", "off"]);
    expect(values(c.core.complete("help gi", 7))).toEqual(["give"]);
    expect(values(c.core.complete("video.bloom ", 12))).toEqual(["off", "low", "medium", "high", "default"]);
    expect(values(c.core.complete("rules.fog ", 10))).toEqual(["on", "off", "toggle", "default"]);
    expect(c.core.complete("video.bloom ", 12).usage).toBe("video.bloom");
    // A binding takes a key a word; a command's key and action each have their list.
    expect(values(c.core.complete("bind.fire mouse1 pad", 20), 2)).toEqual(["Pad0", "Pad1"]);
    expect(values(c.core.complete("bind sp", 7))).toEqual(["Space"]);
    expect(c.core.complete("bind f rel", 10).candidates).toEqual([{ value: "reload", hint: "Reload", help: "R · X" }]);
  });

  test("in the middle of a line, the caret's word is the one completed, and only it is replaced", () => {
    const c = yard();
    const mid = c.core.complete("give ak now", 7);
    expect([mid.typed, mid.start, mid.end, values(mid)]).toEqual(["ak", 5, 7, ["ak47"]]);
    expect(putWord("give ak now", mid, "ak47", true)).toEqual({ line: "give ak47 now", caret: 10 });
    const end = c.core.complete("give ak", 7);
    expect(putWord("give ak", end, "ak47", true)).toEqual({ line: "give ak47 ", caret: 10 });
    expect(putWord("give ak", end, "ak4", false)).toEqual({ line: "give ak4", caret: 8 });
    // A name with a space in it is written in quotes, and reads back as one word.
    expect(putWord("control ", c.core.complete("control ", 8), "Old Viper", true)).toEqual({ line: 'control "Old Viper" ', caret: 20 });
    // A part of a word (what several names share) leaves the caret where the word goes on: inside its quotes, when it has them.
    expect(putWord("control ", c.core.complete("control ", 8), "Old ", false, true)).toEqual({ line: 'control "Old "', caret: 13 });
    expect(putWord("control ", c.core.complete("control ", 8), "Old Viper", false)).toEqual({ line: 'control "Old Viper"', caret: 19 });
    expect(putWord("give a", c.core.complete("give a", 6), "ak", false, true)).toEqual({ line: "give ak", caret: 7 });
    const quoted = c.core.complete('map "du', 7);
    expect([quoted.typed, values(quoted), putWord('map "du', quoted, "dust-yard", true).line]).toEqual(["du", ["dust-yard", "dust-valley"], "map dust-yard "]);
  });

  describe("in a mode without the sandbox's tools", () => {
    const STRICT = withTestMode({ ...modeById("sandbox"), id: "test-strict-complete", name: "Strict", tools: false });

    test("no tool is offered: not its command, not its variable, not its arguments", () => {
      const c = sessionConsole({ map: mapById("dust-yard"), mode: STRICT.id });
      expect(values(c.core.complete("gi", 2))).toEqual([]);
      expect(values(c.core.complete("env", 3))).toEqual([]);
      expect(values(c.core.complete("give a", 6))).toEqual([]);
      expect(values(c.core.complete("help gi", 7))).toEqual([]);
      expect(values(c.core.complete("rest", 4))).toEqual(["restart"]);
    });
  });
});

describe("the history", () => {
  test("the lines run are walked back and on, the line being typed kept at the near end", () => {
    const h = new ConsoleHistory();
    for (const line of ["help", "give ak47", "give ak47", "  ", "time 21"]) h.push(line);
    expect(h.lines).toEqual(["help", "give ak47", "time 21"]);
    expect([h.step(-1, "gi"), h.step(-1, "time 21"), h.step(-1, "give ak47"), h.step(-1, "help")]).toEqual(["time 21", "give ak47", "help", null]);
    expect([h.step(1, "help"), h.step(1, "give ak47"), h.step(1, "time 21"), h.step(1, "gi")]).toEqual(["give ak47", "time 21", "gi", null]);
    // A line run starts the walk afresh.
    h.step(-1, "x");
    h.push("clear");
    expect(h.step(-1, "")).toBe("clear");
  });

  test("typing ends the walk: the next step back starts from the newest line, with what was typed at the near end", () => {
    const h = new ConsoleHistory();
    for (const line of ["help", "give ak47", "time 21"]) h.push(line);
    // Back to the oldest; then the line is emptied and another typed: a step back is the newest again, not "no further".
    expect([h.step(-1, ""), h.step(-1, "time 21"), h.step(-1, "give ak47")]).toEqual(["time 21", "give ak47", "help"]);
    expect([h.step(-1, "find moon"), h.step(1, "time 21")]).toEqual(["time 21", "find moon"]);
    // A line of the history, edited, is a line being typed too: nothing is newer than it, and the newest is one step back.
    expect([h.step(-1, "find moon"), h.step(1, "time 22"), h.step(-1, "time 22"), h.step(1, "time 21")]).toEqual(["time 21", null, "time 21", "time 22"]);
  });

  test("it is kept between sessions, the newest hundred lines of it; what storage holds is not trusted", () => {
    const storage = new MemoryStorage();
    const first = new ConsoleHistory(storage);
    first.push("give ak47");
    first.push("time night");
    expect(JSON.parse(storage.data.get(HISTORY_KEY)!)).toEqual(["give ak47", "time night"]);
    const next = new ConsoleHistory(storage);
    expect([next.lines, next.step(-1, "")]).toEqual([["give ak47", "time night"], "time night"]);
    for (let i = 0; i < HISTORY_MAX + 20; i++) next.push(`find ${i}`);
    const kept = new ConsoleHistory(storage).lines;
    expect([kept.length, kept[0], kept.at(-1)]).toEqual([HISTORY_MAX, "find 20", `find ${HISTORY_MAX + 19}`]);
    storage.setItem(HISTORY_KEY, JSON.stringify(["ok", 7, "", { no: 1 }, "x".repeat(2000), "fine"]));
    expect(new ConsoleHistory(storage).lines).toEqual(["ok", "fine"]);
    storage.setItem(HISTORY_KEY, "not json");
    expect(new ConsoleHistory(storage).lines).toEqual([]);
    const broken = { getItem: (): string | null => { throw new Error("blocked"); }, setItem: (): void => { throw new Error("blocked"); } };
    const none = new ConsoleHistory(broken);
    none.push("help");
    expect(none.lines).toEqual(["help"]);
  });

  test("a line run through the console is in its history, as it was typed", () => {
    const c = yard();
    c.run("  give ak47 ");
    c.run("nonsense");
    expect([c.core.history.lines, JSON.parse(c.storage.data.get(HISTORY_KEY)!)]).toEqual([["give ak47", "nonsense"], ["give ak47", "nonsense"]]);
  });
});
