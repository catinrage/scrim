/**
 * Keys bound to console lines, CS's way (client/config/command-binds.ts,
 * client/console/commands/controls.ts, client/console/bound-keys.ts): `bind
 * f "say hi; spectate"` gives the key a line — the line wins the key from
 * any action —, `bind f flashlight` an action again, `unbind` takes either,
 * `bind <key>` says which; the profile keeps them; a press for the game runs
 * the line once through the console's path (refused as a typed line is), and
 * no press while the console, the chat or a menu has the keys. And `;` and
 * `toggle`, which a bound line leans on.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { bindId, SETTINGS, settingsOf, settingValue } from "../src/client/config";
import { BINDS_ID, cleanBinds, lineOf, readBinds, withBind, withoutBind, writeBinds } from "../src/client/config/command-binds";
import { SettingsHost } from "../src/client/config/host";
import { SETTINGS_KEY, SettingsStore } from "../src/client/config/store";
import { ConsoleCore, ConsoleLog, type ConsoleEnv } from "../src/client/console";
import { boundLine, listenBoundKeys } from "../src/client/console/bound-keys";
import { splitCommands } from "../src/client/console/split";
import { DEFAULT_BINDINGS } from "../src/core/bindings";
import { Input } from "../src/core/input";
import { mapById } from "../src/maps";
import { bindViews } from "../src/ui/settings/rows";
import { reduce, initialSettings, type SettingsData, type SettingsState } from "../src/ui/settings/model";
import { rowsOf } from "../src/ui/settings/rows";
import { SETTING_TABS } from "../src/client/config";
import { sessionConsole } from "./console-fixtures";
import { endSessions } from "./session-fixtures";

afterEach(endSessions);

const yard = (): ReturnType<typeof sessionConsole> => sessionConsole({ map: mapById("dust-yard") });
const kept = (c: ReturnType<typeof sessionConsole>): Record<string, unknown> => JSON.parse(c.storage.data.get(SETTINGS_KEY) ?? "{}") as Record<string, unknown>;

describe("a line's commands", () => {
  test("a ; outside quotes parts them; inside quotes it is text; an empty one is none", () => {
    expect(splitCommands("say hi; spectate")).toEqual(["say hi", "spectate"]);
    expect(splitCommands('bind f "say hi; spectate"')).toEqual(['bind f "say hi; spectate"']);
    expect(splitCommands("say 'a;b';say c")).toEqual(["say 'a;b'", "say c"]);
    expect(splitCommands('say "a \\" ; b"; x')).toEqual(['say "a \\" ; b"', "x"]);
    expect(splitCommands(" ;; say hi ;")).toEqual(["say hi"]);
    // (A quote inside a word is a letter: O'Neil's ; still parts.)
    expect(splitCommands("say O'Neil; x")).toEqual(["say O'Neil", "x"]);
  });

  test("typed, each runs in turn — the line echoed and kept once", () => {
    const c = yard();
    expect(c.run("game.net_info on; game.net_info")).toEqual(["row game.net_info | On", expect.stringContaining("row game.net_info | On  ·  default Off"), expect.stringContaining("row  | ")]);
    expect(c.core.history.step(-1, "")).toBe("game.net_info on; game.net_info");
  });
});

describe("what the profile keeps", () => {
  test("pairs of a key and a line: a gamepad's button, a reserved key, garbage and repeats are left out", () => {
    const text = JSON.stringify([["KeyF", "say hi"], ["Pad3", "say pad"], ["Escape", "x"], ["KeyF", "again"], ["Mouse4", "  spectate \n"], [1, 2], ["KeyG", ""]]);
    expect(readBinds(text)).toEqual([
      { token: "KeyF", line: "say hi" },
      { token: "Mouse4", line: "spectate" },
    ]);
    expect([cleanBinds("nope"), cleanBinds("{}"), cleanBinds(""), cleanBinds(7)]).toEqual([undefined, undefined, "", undefined]);
    const def = SETTINGS.get(BINDS_ID);
    expect([def.type, def.tab, def.group, def.default, def.remembered]).toEqual(["binds", "controls", "Console binds", "", true]);
    expect(settingValue(def, text)).toBe(writeBinds(readBinds(text)));
  });

  test("a key bound again keeps its place; one taken away is gone", () => {
    let t = withBind("", "KeyF", "say a");
    t = withBind(t, "KeyG", "say b");
    t = withBind(t, "KeyF", "say c");
    expect(readBinds(t).map((b) => `${b.token}=${b.line}`)).toEqual(["KeyF=say c", "KeyG=say b"]);
    expect([lineOf(t, "KeyG"), lineOf(withoutBind(t, "KeyG"), "KeyG"), withoutBind(withoutBind(t, "KeyG"), "KeyF")]).toEqual(["say b", undefined, ""]);
    expect(withBind(t, "Pad1", "say x")).toBe(t);
  });
});

describe("bind and unbind, both kinds", () => {
  test("a line wins the key from its action, and says so; bind <key> tells; the action's name binds the action again", () => {
    const c = yard();
    expect(c.run('bind f "say hi; spectate"')).toEqual(['row F | "say hi; spectate"', "warn F was Flashlight: it runs the line instead."]);
    expect([c.settings.get(bindId("flashlight")), lineOf(String(c.settings.get(BINDS_ID)), "KeyF")]).toEqual(["Pad12", "say hi; spectate"]);
    expect(c.run("bind f")).toEqual(['row F | "say hi; spectate"']);
    // Unquoted, the words that follow are the line (CS's); a ; there parts the typed line itself, as CS's console does.
    expect(c.run("bind mouse4 say_team rotate B")).toEqual(['row Mouse 4 | "say_team rotate B"']);
    expect(c.run("bind g spectate")).toEqual(['row G | "spectate"', "warn G was Drop: it runs the line instead."]);
    // An action's name: the action again, the line gone.
    expect(c.run("bind f flashlight")).toEqual(["row Flashlight | F · D-pad ↑", 'warn F ran "say hi; spectate": it runs it no more.']);
    expect(lineOf(String(c.settings.get(BINDS_ID)), "KeyF")).toBeUndefined();
    expect(c.run("bind pad3 \"say x\"")).toEqual(["error Y is a gamepad's button: it runs no console line. Bind it to an action."]);
  });

  test("unbind takes a line as it takes an action; unbindall puts every key back, movement too", () => {
    const c = yard();
    c.run('bind w "say forward"');
    expect(c.settings.get(bindId("up"))).toBe("ArrowUp");
    expect(c.run("unbind w")).toEqual(['say W runs "say forward" no more.']);
    expect(c.run("unbind w")).toEqual(["say W is bound to nothing."]);
    c.run('bind w "say forward"');
    c.run("unbind r");
    expect(c.run("unbindall")[0]).toStartWith("say Every action has its own keys again, and no key runs a console line.");
    expect([c.settings.bindings(), c.settings.get(BINDS_ID)]).toEqual([DEFAULT_BINDINGS, ""]);
  });

  test("kept in the profile: a new page over the same storage has them", () => {
    const c = yard();
    c.run('bind k "say hi"');
    expect(kept(c)[BINDS_ID]).toBe('[["KeyK","say hi"]]');
    const again = new SettingsHost(new SettingsStore(c.storage));
    expect([lineOf(String(again.get(BINDS_ID)), "KeyK"), again.get(bindId("dropGear"))]).toEqual(["say hi", ""]);
  });
});

describe("toggle", () => {
  test("a switch flips, a choice goes round, values given are walked", () => {
    const c = yard();
    expect(c.run("toggle game.net_info")).toEqual(["row game.net_info | On"]);
    expect(c.run("toggle game.net_info")).toEqual(["row game.net_info | Off"]);
    const bloom = SETTINGS.get("video.bloom");
    const first = c.settings.get("video.bloom");
    c.run("toggle video.bloom");
    expect(c.settings.get("video.bloom")).not.toBe(first);
    const choices = bloom.choices!.map((ch) => String(ch.value));
    c.run(`toggle video.bloom ${choices[0]} ${choices[1]}`);
    c.run(`toggle video.bloom ${choices[0]} ${choices[1]}`);
    const a = c.settings.get("video.bloom");
    c.run(`toggle video.bloom ${choices[0]} ${choices[1]}`);
    expect([String(a), String(c.settings.get("video.bloom"))].sort()).toEqual([choices[0]!, choices[1]!].sort());
    expect(c.run("toggle audio.master")[0]).toStartWith("error audio.master is no switch and no choice");
    expect(c.run("toggle nothing.here")).toEqual(['error "nothing.here" is no variable.']);
  });
});

describe("a bound key, pressed", () => {
  const win = globalThis as unknown as { window?: unknown };
  const before = win.window;
  const listeners = new Map<string, (e: unknown) => void>();
  win.window = { addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(`window:${type}`, fn) };
  const target = { addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn), getBoundingClientRect: () => ({ left: 0, top: 0 }), clientWidth: 800, clientHeight: 600 };
  const input = new Input(target as unknown as HTMLElement);
  // (Its listeners are in hand: the window is given back at once, so no other test's input takes them.)
  if (before === undefined) delete win.window;
  else win.window = before;
  const prevented: string[] = [];
  const key = (type: "down" | "up", code: string, repeat = false): void => listeners.get(`window:key${type}`)!({ code, repeat, preventDefault: () => void prevented.push(code) });
  const press = (code: string): void => {
    key("down", code);
    key("up", code);
  };
  const pointer = (buttons: number, altKey = false): void => listeners.get("pointermove")!({ clientX: 10, clientY: 20, buttons, altKey });
  const wheel = (deltaY: number): void => listeners.get("wheel")!({ deltaY, preventDefault() {} });

  const settings = new SettingsHost(new SettingsStore(null));
  settings.set(BINDS_ID, writeBinds([{ token: "KeyF", line: "say hi" }, { token: "Mouse4", line: "spectate" }, { token: "WheelUp", line: "say up" }, { token: "Tab", line: "say tab" }]));
  const ran: string[] = [];
  let live = true;
  const stop = listenBoundKeys({ input, settings, run: (line) => void ran.push(line), live: () => live });

  test("once a press — a held key's repeats run nothing — by key, mouse button and wheel; a key bound to nothing is not heard", () => {
    ran.length = 0;
    key("down", "KeyF");
    key("down", "KeyF", true);
    key("down", "KeyF", true);
    key("up", "KeyF");
    press("KeyF");
    press("KeyQ");
    pointer(8);
    pointer(0);
    wheel(-120);
    wheel(120);
    expect(ran).toEqual(["say hi", "say hi", "spectate", "say up"]);
    // A key that runs a line is kept from the browser: Tab moves no focus.
    prevented.length = 0;
    press("Tab");
    expect(prevented).toContain("Tab");
  });

  test("not while the console or the chat holds the devices, a menu claims the key, the game's input is off or its controls are not live", () => {
    ran.length = 0;
    const release = input.hold();
    press("KeyF");
    release();
    const unclaim = input.claimKeys(() => true);
    press("KeyF");
    unclaim();
    input.enabled = false;
    press("KeyF");
    pointer(8);
    pointer(0);
    input.enabled = true;
    live = false;
    press("KeyF");
    live = true;
    expect(ran).toEqual([]);
    press("KeyF");
    expect(ran).toEqual(["say hi"]);
  });

  test("the first token that runs a line: Alt with a button, then the button where Alt does nothing", () => {
    const text = writeBinds([{ token: "Mouse2", line: "a" }]);
    expect([boundLine(text, ["Alt+Mouse2", "Mouse2"]), boundLine(text, ["Alt+Mouse2"]), boundLine(text, ["KeyQ"])]).toEqual(["a", undefined, undefined]);
    stop();
  });

  test("through the console: answered and refused as typed, never echoed nor kept", () => {
    const c = yard();
    const log = new ConsoleLog();
    const guest = new ConsoleCore({ ...c.env, operator: () => false } as ConsoleEnv, { log });
    guest.run("give ak47; say_nothing", true);
    expect(log.lines.map((l) => `${l.kind} ${l.text}`)).toEqual(["error give is for whoever runs the match: you are a guest in it.", expect.stringMatching(/^error "say_nothing" is no command and no variable/)]);
    expect(guest.history.step(-1, "")).toBeNull();
    // Its owner runs it: the console's own answer.
    const mine = new ConsoleCore(c.env, { log: new ConsoleLog() });
    mine.run("game.net_info on", true);
    expect([c.settings.get("game.net_info"), mine.log.lines.map((l) => l.kind)]).toEqual([true, ["row"]]);
  });
});

describe("on the Controls tab", () => {
  test("their own group, last: each key and its line; Del takes the one in focus away; a key given to an action there runs its line no more", () => {
    const rows = rowsOf("controls", { desktop: false });
    const binds = rows.at(-2)!;
    expect([binds.kind, binds.kind !== "reset" && binds.def.id]).toEqual(["binds", BINDS_ID]);
    const values = new Map<string, string>([[BINDS_ID, writeBinds([{ token: "KeyF", line: "say hi" }, { token: "Mouse4", line: "spectate" }])]]);
    expect(bindViews(values.get(BINDS_ID)!, 1)).toEqual([
      { key: "F", line: "say hi", focus: false },
      { key: "Mouse 4", line: "spectate", focus: true },
    ]);
    const tab = SETTING_TABS.findIndex((t) => t.id === "controls");
    const data: SettingsData = {
      tabs: SETTING_TABS,
      rows: (t) => (t === tab ? rows : []),
      get: (id) => values.get(id) ?? SETTINGS.get(id).default,
      bindings: () => DEFAULT_BINDINGS,
    };
    const at = rows.length - 2;
    let state = { ...initialSettings(SETTING_TABS.length), tab };
    state = { ...state, focus: state.focus.map((f, t) => (t === tab ? at : f)) };
    state = reduce(state, { type: "nav", action: "right" }, data).state;
    expect(state.slot).toBe(1);
    const removed = reduce(state, { type: "nav", action: "clear" }, data);
    expect(removed.effects[0]).toEqual({ type: "set", id: BINDS_ID, value: writeBinds([{ token: "KeyF", line: "say hi" }]) });
    // Reload's slot given F on the page: the key is the action's, the line goes.
    const reload = rows.findIndex((r) => r.kind === "keys" && r.def.id === bindId("reload"));
    let cap: SettingsState = { ...state, focus: state.focus.map((f, t) => (t === tab ? reload : f)), slot: 1 };
    cap = reduce(cap, { type: "nav", action: "accept" }, data).state;
    const got = reduce(cap, { type: "captured", token: "KeyF" }, data);
    expect(got.state.modal?.kind).toBe("clash");
    const answered = reduce(got.state, { type: "answer-press", answer: 0 }, data);
    expect(answered.effects).toContainEqual({ type: "set", id: BINDS_ID, value: writeBinds([{ token: "Mouse4", line: "spectate" }]) });
    expect(settingsOf("controls").at(-1)!.id).toBe(BINDS_ID);
  });
});
