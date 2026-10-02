/**
 * The console on the page (src/ui/console; shell.md SH.5): the model of its
 * line — Tab's completion and its walk through the candidates, the ghost,
 * the history under the arrows — and the glue: the backquote brings it down
 * over anything and takes it away, and while it is up the page under it gets
 * no key, no button and no stick.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { GAME_LOG, ConsoleLog } from "../src/client/console";
import { fitting } from "../src/client/console/complete";
import { HISTORY_KEY } from "../src/client/console/history";
import { wordAtCaret } from "../src/client/console/parse";
import { Input } from "../src/core/input";
import { mapById } from "../src/maps";
import { GameConsole } from "../src/ui/console/console";
import { aboutOf, candidatesOf, cycleAt, ghostText, initialConsole, listShown, reduce, type ConsoleAction, type ConsoleState, type ModelDeps } from "../src/ui/console/model";
import { holdNav, NavDevices, type NavAction } from "../src/ui/kit/nav";
import { sessionConsole, type TestConsole } from "./console-fixtures";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { endSessions } from "./session-fixtures";

let dom: FakeDom | null = null;
const made: GameConsole[] = [];
afterEach(() => {
  for (const c of made.splice(0)) c.dispose();
  endSessions();
  dom?.restore();
  dom = null;
});

const yard = (): ReturnType<typeof sessionConsole> => sessionConsole({ map: mapById("dust-yard") });

/** The model over a console's core, driven by actions; `sounds`: what each asked to be played. */
function model(c: TestConsole): { state: () => ConsoleState; act(...actions: ConsoleAction[]): ConsoleState; type(text: string): ConsoleState; sounds: string[]; ran: string[] } {
  const deps: ModelDeps = { complete: (line, caret, all) => c.core.complete(line, caret, all), history: (dir, shown) => c.core.history.step(dir, shown) };
  let state = reduce(initialConsole(), { type: "open" }, deps).state;
  const sounds: string[] = [];
  const ran: string[] = [];
  const act = (...actions: ConsoleAction[]): ConsoleState => {
    for (const action of actions) {
      const step = reduce(state, action, deps);
      state = step.state;
      for (const e of step.effects) {
        if (e.type === "sound") sounds.push(e.sound);
        else {
          ran.push(e.line);
          c.core.run(e.line);
        }
      }
    }
    return state;
  };
  return { state: () => state, act, type: (text) => act({ type: "edit", text, caret: text.length }), sounds, ran };
}

describe("the line's model", () => {
  test("typing offers what the word could be: a ghost of the best, a list when there are several", () => {
    const m = model(yard());
    expect([listShown(m.state()), ghostText(m.state())]).toEqual([false, ""]);
    let s = m.type("gi");
    expect([ghostText(s), listShown(s), candidatesOf(s).map((c) => c.value)]).toEqual(["ve", false, ["give"]]);
    s = m.type("audio.");
    expect([ghostText(s), listShown(s), candidatesOf(s).length, aboutOf(s)]).toEqual(["master", true, 4, { usage: "", help: "" }]);
    // The caret inside the line: no ghost (it would stand in the middle of the text).
    s = m.act({ type: "edit", text: "audio.", caret: 3 });
    expect(ghostText(s)).toBe("");
    s = m.type("give ");
    expect([aboutOf(s), listShown(s)]).toEqual([{ usage: "give <item>", help: "A fresh item into your hands." }, true]);
  });

  test("Tab writes the one candidate whole; with several, first what they share, then it walks them — and Shift+Tab walks back", () => {
    const m = model(yard());
    m.type("gi");
    let s = m.act({ type: "tab", dir: 1 });
    expect([s.text, s.caret, s.cycle]).toEqual(["give ", 5, null]);
    // Several, with more in common than is typed: that first.
    m.type("aud");
    s = m.act({ type: "tab", dir: 1 });
    expect([s.text, cycleAt(s), listShown(s)]).toEqual(["audio.", -1, true]);
    // Nothing more in common: the walk, each candidate written into the line in turn.
    s = m.act({ type: "tab", dir: 1 });
    expect([s.text, cycleAt(s), aboutOf(s)]).toEqual(["audio.master", 0, { usage: "audio.master  80 %", help: "Everything." }]);
    s = m.act({ type: "tab", dir: 1 });
    expect([s.text, cycleAt(s)]).toEqual(["audio.effects", 1]);
    s = m.act({ type: "tab", dir: -1 }, { type: "tab", dir: -1 });
    expect([s.text, cycleAt(s)]).toEqual(["audio.interface", 3]);
    s = m.act({ type: "tab", dir: 1 });
    expect([s.text, cycleAt(s), ghostText(s)]).toEqual(["audio.master", 0, ""]);
    // The list is the walk's own while it lasts; typing ends it with the line as it stands.
    expect(candidatesOf(s).map((c) => c.value)).toEqual(["audio.master", "audio.effects", "audio.ambience", "audio.interface"]);
    s = m.type("audio.master ");
    expect([s.cycle, candidatesOf(s).map((c) => c.value)]).toEqual([null, ["default"]]);
    expect(m.sounds.filter((x) => x === "move")).toHaveLength(5);
  });

  test("an argument is walked the same way, in the middle of a line too; a click takes a candidate", () => {
    const m = model(yard());
    m.type("give a");
    let s = m.act({ type: "tab", dir: 1 }, { type: "tab", dir: 1 });
    expect([s.text, cycleAt(s), aboutOf(s)]).toEqual(["give aug", 1, { usage: "give <item>", help: "AUG  ·  Rifles" }]);
    s = m.act({ type: "tab", dir: -1 }, { type: "tab", dir: -1 });
    expect(s.text).toBe(`give ${candidatesOf(s).at(-1)!.value}`);
    s = m.act({ type: "pick", index: 2 });
    expect([s.text, s.caret, s.cycle]).toEqual(["give awp ", 9, null]);
    // Nothing fits: Tab says no, and the line stays.
    m.type("give zzz");
    s = m.act({ type: "tab", dir: 1 });
    expect([s.text, m.sounds.at(-1)]).toEqual(["give zzz", "deny"]);
    // An empty line: Tab offers every name.
    m.type("");
    s = m.act({ type: "tab", dir: 1 });
    expect([s.text, cycleAt(s), candidatesOf(s).length > 50]).toEqual(["help", 0, true]);
  });

  test("what several names in quotes share is written with the caret inside the quotes: the next letter goes on with the word", () => {
    // (Two soldiers whose names begin alike, a space in what they share.)
    const pool = ["Old Hawk", "Old Viper"].map((value) => ({ value, hint: "", help: "" }));
    const deps: ModelDeps = {
      complete: (line, caret) => {
        const at = wordAtCaret(line, caret);
        const fit = at.index === 1 ? fitting(pool, at.typed) : { candidates: [], leading: 0 };
        return { start: at.start, end: at.end, index: at.index, typed: at.typed, candidates: fit.candidates, leading: fit.leading, usage: "", help: "" };
      },
      history: () => null,
    };
    let s = reduce(initialConsole(), { type: "open" }, deps).state;
    const act = (action: ConsoleAction): ConsoleState => (s = reduce(s, action, deps).state);
    act({ type: "edit", text: "control O", caret: 9 });
    act({ type: "tab", dir: 1 });
    expect([s.text, s.caret, s.cycle]).toEqual(['control "Old "', 13, null]);
    // The next letter is typed inside the quotes; the one name left is then written whole, the caret past it.
    act({ type: "edit", text: 'control "Old V"', caret: 14 });
    expect(candidatesOf(s).map((c) => c.value)).toEqual(["Old Viper"]);
    act({ type: "tab", dir: 1 });
    expect([s.text, s.caret]).toEqual(['control "Old Viper" ', 20]);
    // A walk writes each name whole: the caret stands after its closing quote.
    act({ type: "edit", text: 'control "Old "', caret: 13 });
    act({ type: "tab", dir: 1 });
    expect([s.text, s.caret, cycleAt(s)]).toEqual(['control "Old Hawk"', 18, 0]);
  });

  test("→ at the line's end takes the ghost; Enter runs the line and empties it; the arrows walk the history", () => {
    const m = model(yard());
    m.type("audio.mas");
    let s = m.act({ type: "ghost" });
    expect([s.text, s.caret]).toEqual(["audio.master", 12]);
    s = m.act({ type: "submit" });
    expect([s.text, m.ran]).toEqual(["", ["audio.master"]]);
    m.type("give ak47");
    m.act({ type: "submit" });
    m.type("ti");
    s = m.act({ type: "history", dir: -1 });
    expect([s.text, s.caret, listShown(s), ghostText(s)]).toEqual(["give ak47", 9, false, ""]);
    s = m.act({ type: "history", dir: -1 });
    expect(s.text).toBe("audio.master");
    s = m.act({ type: "history", dir: -1 });
    expect([s.text, m.sounds.at(-1)]).toEqual(["audio.master", "deny"]);
    s = m.act({ type: "history", dir: 1 }, { type: "history", dir: 1 });
    expect(s.text).toBe("ti");
    // An empty line runs nothing.
    m.type("   ");
    m.act({ type: "submit" });
    expect(m.ran).toEqual(["audio.master", "give ak47"]);
  });
});

describe("the console on the page", () => {
  /** The page: the fake DOM, the game's real input, a console over a session's match. */
  function page() {
    const d = (dom = installFakeDom("?manual"));
    const c = yard();
    const input = new Input(d.document.getElementById("view") as unknown as HTMLElement);
    const log = new ConsoleLog();
    const ui = new GameConsole(d.document.body as unknown as HTMLElement, { env: c.env, input, storage: c.storage, still: true, log });
    made.push(ui);
    /** A key going down, as the window's listeners hear it; it remembers whether one of them kept it from the browser. */
    const down = (code: string, more: Record<string, unknown> = {}): { defaultPrevented: boolean; type: string } => {
      const e = {
        ...fakeEvent("keydown", { code, ...more }),
        defaultPrevented: false,
        preventDefault(): void {
          e.defaultPrevented = true;
        },
      };
      d.window.fire(e);
      return e;
    };
    const key = (code: string, more: Record<string, unknown> = {}): { defaultPrevented: boolean } => {
      const e = down(code, more);
      d.window.fire(fakeEvent("keyup", { code }));
      return e;
    };
    const field = (): FakeElement => d.document.querySelector<FakeElement>(".console-input")!;
    /** Type into the line as the browser would: its value changed, the field saying so. */
    const type = (text: string): void => {
      field().value = text;
      field().dispatchEvent(fakeEvent("input"));
    };
    return { d, c, input, ui, log, key, down, field, type, root: () => d.document.getElementById("console")! };
  }

  test("the backquote brings it down and takes it away; its line has the keyboard, and gives it back", () => {
    const p = page();
    const view = p.d.document.getElementById("view")!;
    view.focus();
    expect([p.ui.open, p.root().dataset.state, p.root().inert]).toEqual([false, "closed", true]);
    const e = p.key("Backquote");
    expect([p.ui.open, p.root().dataset.state, p.root().inert, e.defaultPrevented]).toEqual([true, "open", false, true]);
    expect(p.d.document.activeElement).toBe(p.field());
    // Held down, it does not flicker open and shut.
    p.d.window.fire(fakeEvent("keydown", { code: "Backquote", repeat: true }));
    expect(p.ui.open).toBe(true);
    p.key("Backquote");
    expect([p.ui.open, p.d.document.activeElement === view]).toEqual([false, true]);
    // With Ctrl held it is the browser's, not the console's.
    p.key("Backquote", { ctrlKey: true });
    expect(p.ui.open).toBe(false);
    p.key("Backquote");
    p.key("Escape");
    expect(p.ui.open).toBe(false);
  });

  test("while it is up the game gets no key: none is pressed, none prevented from being typed — and what was held comes up", () => {
    const p = page();
    p.d.window.fire(fakeEvent("keydown", { code: "KeyW" }));
    expect(p.input.isDown("up")).toBe(true);
    p.key("Backquote");
    expect([p.input.isDown("up"), p.input.held]).toEqual([false, true]);
    p.input.endFrame();
    // Space, a letter, a digit: typed into the line, never the game's — and never kept from the text field.
    for (const code of ["Space", "KeyW", "KeyR", "Digit1"]) {
      const e = p.down(code);
      expect({ code, prevented: e.defaultPrevented, pressed: p.input.pressed("respawn") || p.input.pressed("up") || p.input.pressed("reload") || p.input.pressed("slot1") }).toEqual({ code, prevented: false, pressed: false });
    }
    // F1 would open the browser's help: kept from it, and from the sandbox panel.
    expect([p.down("F1").defaultPrevented, p.input.pressed("panel")]).toEqual([true, false]);
    // Escape closes the console: it is no pause.
    p.key("Escape");
    expect([p.ui.open, p.input.pressed("pause"), p.input.held]).toEqual([false, false, false]);
    p.d.window.fire(fakeEvent("keydown", { code: "KeyW" }));
    expect(p.input.isDown("up")).toBe(true);
  });

  test("while it is up no screen of the kit acts on a key, a button or a stick; let go, they act again", () => {
    const p = page();
    const acted: NavAction[] = [];
    const nav = new NavDevices({ act: (a) => void acted.push(a), device: () => {}, live: () => true }, p.d.window as never);
    p.key("ArrowDown");
    expect(acted).toEqual(["down"]);
    p.key("Backquote");
    p.key("ArrowDown");
    p.key("KeyS");
    p.key("Enter");
    expect([acted, nav.claims({ code: "ArrowDown", shiftKey: false, altKey: false, ctrlKey: false, metaKey: false })]).toEqual([["down"], false]);
    p.key("Backquote");
    p.key("ArrowDown");
    expect(acted).toEqual(["down", "down"]);
    nav.dispose();
    // (A hold is let go once, however often its release is called.)
    const release = holdNav();
    release();
    release();
    const again = new NavDevices({ act: (a) => void acted.push(a), device: () => {}, live: () => true }, p.d.window as never);
    p.key("ArrowUp");
    expect(acted.at(-1)).toBe("up");
    again.dispose();
  });

  test("Enter runs the line through the core; Tab completes; the arrows walk the history, which the page keeps", () => {
    const p = page();
    p.key("Backquote");
    p.type("gi");
    const tab = p.key("Tab");
    expect([p.field().value, tab.defaultPrevented]).toEqual(["give ", true]);
    p.type("give ak47");
    p.key("Enter");
    expect([p.field().value, p.log.lines.map((l) => `${l.kind} ${l.text}`)]).toEqual(["", ["typed give ak47", "say AK-47 given."]]);
    expect(JSON.parse(p.c.storage.data.get(HISTORY_KEY)!)).toEqual(["give ak47"]);
    p.key("ArrowUp");
    expect(p.field().value).toBe("give ak47");
    p.key("ArrowDown");
    expect(p.field().value).toBe("");
    // A command that changes the match makes the console step aside.
    p.type("restart");
    p.key("Enter");
    expect(p.ui.open).toBe(false);
  });

  test("its scrollback is in the page only while it is up: the log's lines as it comes down, each new one as it is written", () => {
    const p = page();
    const shown = (): string[] => [...p.d.document.querySelectorAll<FakeElement>(".console-line")].map((n) => `${n.className.replace("console-line is-", "")}: ${n.textContent}`);
    p.log.note("Kill", "Viper killed Hawk");
    expect(shown()).toEqual([]);
    p.key("Backquote");
    expect(shown()).toEqual(["note: KillViper killed Hawk"]);
    p.log.warn("Bloom is off.");
    p.log.error("Broken.");
    p.ui.run("audio.master");
    expect(shown().slice(1)).toEqual(["warn: WarnBloom is off.", "error: ErrorBroken.", "typed: audio.master", "row: audio.master80 % (0.8)  ·  default 80 %  ·  0 % to 100 %", "row: Everything."]);
    p.ui.run("clear");
    expect(shown()).toEqual([]);
    p.log.note("Join", "Kestrel joined Raiders");
    p.key("Backquote");
    expect([shown(), p.log.lines.length]).toEqual([[], 1]);
  });

  test("the page's own log is what it shows unless it is given another", () => {
    const p = page();
    const own = new GameConsole(p.d.document.body as unknown as HTMLElement, { env: p.c.env, still: true, target: null });
    made.push(own);
    expect(own.core.log).toBe(GAME_LOG);
  });
});
