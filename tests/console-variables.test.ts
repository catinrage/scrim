/**
 * The console's variables (src/client/console/variables.ts; shell.md SH.5):
 * the registry of settings, each by its id — printed when typed alone, set
 * when typed with a value, through the same host as the settings page:
 * validated, kept when it is remembered, applied at once. And the keys:
 * `bind`, `unbind` and the `bind.<action>` variables write the same
 * bindings the Controls tab writes.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { bindId, SETTINGS, settingsOf } from "../src/client/config";
import { SETTINGS_KEY } from "../src/client/config/store";
import { COMMANDS } from "../src/client/console";
import { keyToken } from "../src/client/console/key-names";
import { readValue, takes, valueWord } from "../src/client/console/variables";
import { mapById } from "../src/maps";
import { sessionConsole } from "./console-fixtures";
import { endSessions } from "./session-fixtures";
import { shipped, withTestDefs } from "./test-defs";

afterEach(endSessions);

const yard = (): ReturnType<typeof sessionConsole> => sessionConsole({ map: mapById("dust-yard") });
const kept = (c: ReturnType<typeof sessionConsole>): Record<string, unknown> => JSON.parse(c.storage.data.get(SETTINGS_KEY) ?? "{}") as Record<string, unknown>;
const def = (id: string) => SETTINGS.get(id);

describe("a value, as it is written", () => {
  test("a switch: on, off, their other words, toggle — and nothing else", () => {
    const fog = def("rules.fog");
    expect(["on", "1", "TRUE", "yes"].map((t) => readValue(fog, t, false))).toEqual(Array(4).fill({ value: true }));
    expect(["off", "0", "false", "No"].map((t) => readValue(fog, t, true))).toEqual(Array(4).fill({ value: false }));
    expect([readValue(fog, "toggle", true), readValue(fog, "toggle", false)]).toEqual([{ value: false }, { value: true }]);
    expect(readValue(fog, "maybe", true)).toEqual({ error: 'rules.fog is on or off (or toggle), not "maybe".' });
  });

  test("a range: a number on its step, a share as a percentage, an hour by the clock or by name; out of its bounds it is brought in, and said", () => {
    const master = def("audio.master");
    expect([readValue(master, "0.5", 1), readValue(master, "50%", 1), readValue(master, "50 %", 1), readValue(master, ".333", 1)]).toEqual([{ value: 0.5 }, { value: 0.5 }, { value: 0.5 }, { value: 0.33 }]);
    // A bare number past a share's top is a percentage too: 80 is 80 %, never 8000 % brought down to 100 %.
    expect([readValue(master, "80", 1), readValue(master, "5", 1), readValue(master, "1", 0), readValue(master, "0", 1)]).toEqual([{ value: 0.8 }, { value: 0.05 }, { value: 1 }, { value: 0 }]);
    expect(readValue(master, "150", 1)).toEqual({ value: 1, note: "audio.master takes 0 % to 100 %: 150 was brought to 100 %." });
    expect(readValue(master, "-20%", 1)).toEqual({ value: 0, note: "audio.master takes 0 % to 100 %: -20% was brought to 0 %." });
    expect(readValue(master, "loud", 1)).toEqual({ error: 'audio.master takes a number, 0 % to 100 %: "loud" is none.' });
    const hour = def("env.hour");
    expect([readValue(hour, "21.5", 0), readValue(hour, "21:30", 0), readValue(hour, "noon", 0), readValue(hour, "Night", 12), readValue(hour, "golden", 0)]).toEqual([{ value: 21.5 }, { value: 21.5 }, { value: 12 }, { value: 0 }, { value: 18 }]);
    expect("error" in readValue(hour, "half past nine", 0)).toBe(true);
  });

  test("a choice: by its value, its word or its label; default is every setting's own", () => {
    const bloom = def("video.bloom");
    expect([readValue(bloom, "high", "off"), readValue(bloom, "High", "off"), readValue(bloom, "OFF", "high")]).toEqual([{ value: "high" }, { value: "high" }, { value: "off" }]);
    expect(readValue(bloom, "ultra", "off")).toEqual({ error: 'video.bloom is off, low, medium or high, not "ultra".' });
    const slow = def("sandbox.slow_motion");
    expect([readValue(slow, "half", 1), readValue(slow, "0.25", 1), readValue(slow, "quarter", 1), readValue(slow, "½×", 1)]).toEqual([{ value: 0.5 }, { value: 0.25 }, { value: 0.25 }, { value: 0.5 }]);
    expect([valueWord(slow, 0.5), valueWord(bloom, "high"), valueWord(def("rules.fog"), true), takes(slow)]).toEqual(["half", "high", "on", "full, half or quarter"]);
    for (const d of SETTINGS.all) expect({ id: d.id, value: readValue(d, "default", d.default) }).toEqual({ id: d.id, value: { value: d.default } });
  });

  test("a binding: keys by name, two of them and one gamepad button at most; the game's own keys are no player's", () => {
    const fire = def("bind.fire");
    expect(readValue(fire, "mouse1 pad7", "")).toEqual({ value: "Mouse1 Pad7" });
    expect(readValue(fire, "f lmb rt", "")).toEqual({ value: "KeyF Mouse1 Pad7" });
    expect(readValue(fire, "none", "Mouse1")).toEqual({ value: "" });
    expect(readValue(fire, "a b c", "")).toEqual({ error: "bind.fire takes up to two keys and one gamepad button." });
    expect(readValue(fire, "banana", "")).toEqual({ error: '"banana" is no key, button or wheel notch.' });
    expect(["f", "F", "KeyF", "keyf", "5", "space", "shift", "up", "mouse2", "RMB", "wheelup", "pad3", "numpad5", "Alt+Mouse1"].map(keyToken)).toEqual(["KeyF", "KeyF", "KeyF", "KeyF", "Digit5", "Space", "ShiftLeft", "ArrowUp", "Mouse2", "Mouse2", "WheelUp", "Pad3", null, "Alt+Mouse1"]);
    // Escape pauses, the backquote is the console's, F5 and F11 are the app's: nobody binds them.
    expect(["Escape", "escape", "Backquote", "`", "F5", "F11", "Numpad5", "Hello"].map(keyToken)).toEqual([null, null, null, null, null, null, "Numpad5", null]);
  });
});

describe("a variable in the console", () => {
  test("typed alone it prints what it is, its default, what it takes and its help", () => {
    const c = yard();
    expect(c.run("audio.master")).toEqual(["row audio.master | 80 % (0.8)  ·  default 80 %  ·  0 % to 100 %", "row  | Everything."]);
    expect(c.run("rules.fog")).toEqual(["row rules.fog | On  ·  default On  ·  on or off  ·  a rule of the match", "row  | Walls hide what you cannot see. A rule of the match."]);
    expect(c.run("video.bloom")[0]).toBe("row video.bloom | High  ·  default High  ·  off, low, medium or high");
    expect(c.run("bind.reload")[0]).toBe("row bind.reload | R · X (KeyR Pad2)  ·  default R · X");
  });

  test("with a value it is set through the page's settings: applied to the world at once, kept when it is remembered", () => {
    const c = yard();
    expect(c.run("audio.master 60")).toEqual(["row audio.master | 60 %"]);
    expect(c.run("audio.master 35%")).toEqual(["row audio.master | 35 %"]);
    expect([c.game().settings.volumeMaster, c.settings.get("audio.master"), kept(c)["audio.master"]]).toEqual([0.35, 0.35, 0.35]);
    expect(c.run("video.quality low")).toEqual(["row video.quality | Low"]);
    // (A preset brings its parts, as on the settings page.)
    expect([c.settings.get("video.bloom"), c.game().settings.graphicsQuality]).toEqual(["low", "low"]);
    expect(c.run("audio.master default")).toEqual(["row audio.master | 80 %"]);
    expect(kept(c)["audio.master"]).toBeUndefined();
    // A rule of the match: an action, and what the match holds is what is read back.
    expect(c.run("rules.god toggle")).toEqual(["row rules.god | On"]);
    expect([c.game().authority.rules.godMode, c.game().authority.actionLog.at(-1)?.action.type, kept(c)["rules.god"]]).toEqual([true, "setRules", undefined]);
    expect(c.run("ENV.HOUR 6")).toEqual(["row env.hour | 06:00"]);
  });

  test("a value that is none of the setting's sets nothing; one out of its range is brought in, with a warning", () => {
    const c = yard();
    expect(c.run("audio.master loud")).toEqual(['error audio.master takes a number, 0 % to 100 %: "loud" is none.']);
    expect(c.run("video.bloom ultra")).toEqual(['error video.bloom is off, low, medium or high, not "ultra".']);
    expect(c.run("rules.fog sometimes")).toEqual(['error rules.fog is on or off (or toggle), not "sometimes".']);
    expect([c.settings.get("audio.master"), c.settings.get("video.bloom"), c.settings.get("rules.fog")]).toEqual([0.8, "high", true]);
    expect(c.run("game.view 99")).toEqual(["warn game.view takes 9.0 tiles to 26.0 tiles: 99 was brought to 26.0 tiles.", "row game.view | 26.0 tiles"]);
    expect(c.kinds()).toEqual(["warn", "row"]);
    expect(c.game().settings.viewHeight).toBe(26);
  });

  test("on the main menu a match's own setting is kept for the next match when it is remembered, and refused when it is not; the window is the desktop app's", () => {
    const c = sessionConsole({}, { menu: true });
    expect([c.h.session.screen, c.game().backdrop]).toEqual(["menu", true]);
    expect(c.run("env.weather rain")).toEqual(["row env.weather | Rain", "warn env.weather is a rule of the match: the next one starts with it."]);
    expect(kept(c)["env.weather"]).toBe("rain");
    expect(c.run("rules.god on")).toEqual(["error rules.god is a rule of the match: none is being played."]);
    expect(c.run("debug.hitboxes on")).toEqual(["error debug.hitboxes is one of the sandbox's tools: none is being played."]);
    expect(c.run("video.window fullscreen")).toEqual(["row video.window | Windowed", "warn video.window is the desktop app's window: there is none here."]);
  });
});

describe("the keys", () => {
  test("bind gives an action a key — its free place, or its second key's — and takes the key from whatever had it", () => {
    const c = yard();
    expect(c.run("bind f")).toEqual(["row F | Flashlight"]);
    expect(c.run("bind f reload")).toEqual(["row Reload | R · F · X", "warn F was Flashlight: it is no more."]);
    expect([c.settings.get(bindId("reload")), c.settings.get(bindId("flashlight")), kept(c)[bindId("reload")]]).toEqual(["KeyR KeyF Pad2", "Pad12", "KeyR KeyF Pad2"]);
    // Both of its keys taken: the new one takes the second's place, and says so.
    expect(c.run("bind t reload")).toEqual(["row Reload | R · T · X", "warn T took the place of F.", "warn T was Arm gear: it is no more."]);
    expect(c.run("bind pad3 reload")).toEqual(["row Reload | R · T · Y", "warn Y took the place of X.", "warn Y was Last weapon: it is no more."]);
    expect(c.run("bind t reload")).toEqual(["row Reload | R · T · Y"]);
    // The devices take it at once: the table the input reads holds it.
    expect(c.settings.bindings().reload).toBe("KeyR KeyT Pad3");
    expect(c.run("bind escape fire")).toEqual(['error "escape" is no key, button or wheel notch a player may bind.']);
    // A word that is no action is a console line (CS's way: tests/console-binds.test.ts), said to be no command yet.
    expect(c.run("bind f jump")).toEqual(['row F | "jump"', 'warn "jump" is no command and no variable: pressed, the key says so.']);
  });

  test("unbind frees a key; a binding is a variable too, set whole", () => {
    const c = yard();
    expect(c.run("unbind r")).toEqual(["row Reload | X"]);
    expect(c.run("unbind r")).toEqual(["say R is bound to nothing."]);
    expect(c.run("bind.reload r mouse4")).toEqual(["row bind.reload | R · Mouse 4"]);
    expect(c.run("bind.reload default")).toEqual(["row bind.reload | R · X"]);
    expect(c.run("bind.reload none")).toEqual(["row bind.reload | Not bound"]);
  });
});

describe("the registries", () => {
  test("no command goes by a setting's id, every command has its behaviour and one line of help, and every argument a kind", async () => {
    const { ARG_KINDS } = await import("../src/client/console/args");
    const { runOf } = await import("../src/client/console");
    for (const d of shipped(COMMANDS.all)) {
      expect({ id: d.id, clash: SETTINGS.has(d.id), run: typeof runOf(d), help: d.help.length > 8 && !d.help.includes("\n"), name: /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/.test(d.id) }).toEqual({ id: d.id, clash: false, run: "function", help: true, name: true });
      for (const a of d.args) expect({ id: d.id, arg: a.name, kind: a.type in ARG_KINDS }).toEqual({ id: d.id, arg: a.name, kind: true });
      if (d.setting !== undefined) expect({ id: d.id, setting: SETTINGS.has(d.setting) }).toEqual({ id: d.id, setting: true });
      // An optional argument is never followed by one that is not; `rest` is the last.
      d.args.forEach((a, i) => expect({ id: d.id, arg: a.name, ok: (!a.rest || i === d.args.length - 1) && (i === 0 || a.optional === true || d.args[i - 1]!.optional !== true) }).toEqual({ id: d.id, arg: a.name, ok: true }));
    }
    expect(COMMANDS.all.map((d) => d.id)).toEqual(expect.arrayContaining(["help", "find", "clear", "bind", "unbind", "map", "mode", "restart", "menu", "quit", "bots", "give", "refill", "spawn", "time", "weather", "moonlight", "control", "slowmo", "record", "replay", "connect", "disconnect", "rcon_password", "rcon"]));
  });

  test("whatever the sandbox panel lists is a variable, and its debug views are commands too", () => {
    const c = yard();
    for (const d of [...settingsOf("sandbox"), ...settingsOf("debug")]) expect({ id: d.id, printed: c.run(d.id)[0]?.startsWith(`row ${d.id} | `) }).toEqual({ id: d.id, printed: true });
    const views = COMMANDS.all.filter((d) => d.group === "debug").map((d) => d.setting);
    expect(views.sort()).toEqual(settingsOf("debug").map((d) => d.id).sort());
  });

  describe("a test's own", () => {
    withTestDefs(SETTINGS, { id: "test-volume", type: "range", tab: "audio", group: "", label: "Test", help: "A test's own.", scope: "player", default: 0.5, remembered: true, apply: "page", css: "--test-volume", min: 0, max: 1, step: 0.1, format: "percent" });
    withTestDefs(COMMANDS, { id: "test-loud", group: "console", may: "anyone", args: [{ name: "share", type: "value", optional: true }], help: "A test's own command.", does: "set", setting: "test-volume" });

    test("a definition added to the registries is a variable and a command at once", () => {
      const c = yard();
      expect(c.run("test-loud 70%")).toEqual(["row test-volume | 70 %"]);
      expect(c.run("test-volume")[0]).toBe("row test-volume | 70 % (0.7)  ·  default 50 %  ·  0 % to 100 %");
      // (Not offered by name: a test's own never shows in the game's lists.)
      expect(c.run("help").some((l) => l.includes("test-loud"))).toBe(false);
    });
  });
});
