/**
 * "Quit Scrim?" (ui/quit-ask.ts): the app closes only on the question's
 * answer — from the main menu's Quit and from the pause menu's. Cancel is in
 * focus; Enter on it, Backspace or Escape keep the player where it was; Quit,
 * chosen by the keys or the pointer, closes the app. The console's `quit`
 * asks nothing (CS's does not).
 */
import { afterEach, describe, expect, test } from "bun:test";
import { AudioCore } from "../src/audio/engine";
import type { PageRoot } from "../src/client/config/apply";
import { SettingsHost } from "../src/client/config/host";
import { SettingsStore } from "../src/client/config/store";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { BRIDGE_GLOBAL } from "../src/client/desktop-api";
import { Session, type MenuPort } from "../src/client/session/session";
import { Input } from "../src/core/input";
import { askQuit, QUIT_ANSWER, quitAnswer, quitNav, quitPoint, quitView, QuitConfirm, type QuitAsk } from "../src/ui/quit-ask";
import { Curtain } from "../src/ui/shell/curtain";
import { prepareShell } from "../src/ui/shell/open";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { fakeRenderer, pumpToIdle } from "./fake-gl";
import { gamesToEnd } from "./game-fixtures";
import { endSessions } from "./session-fixtures";

const games = gamesToEnd();
let dom: FakeDom | null = null;
let paged: Session | null = null;
afterEach(() => {
  games.end();
  endSessions();
  if (paged?.started) paged.game.dispose();
  paged = null;
  delete (globalThis as Record<string, unknown>)[BRIDGE_GLOBAL];
  dom?.restore();
  dom = null;
});

/** The desktop app's bridge, as far as quitting goes: how many times it was asked to close. */
function asDesktop(): { quits: number } {
  const told = { quits: 0 };
  (globalThis as Record<string, unknown>)[BRIDGE_GLOBAL] = {
    quit: () => void told.quits++,
    windowMode: () => Promise.resolve("windowed"),
    setWindowMode: (m: string) => Promise.resolve(m),
    onWindowMode: () => () => {},
  };
  return told;
}

const shownModal = (root: { querySelectorAll<T>(s: string): T[] }): FakeElement | null => root.querySelectorAll<FakeElement>(".k-modal").find((m) => !m.hidden) ?? null;
const focused = (modal: FakeElement | null): string | undefined => modal?.querySelectorAll<FakeElement>(".k-plate").find((b) => b.classList.contains("is-focus"))?.dataset.answer;

describe("the question", () => {
  test("asked with Cancel in focus; the arrows walk the answers; Enter answers the one in focus, Back is Cancel", () => {
    const ask = askQuit();
    expect(ask.focus).toBe(QUIT_ANSWER.cancel);
    expect(quitNav(ask, "accept")).toEqual({ ask: null, sound: "back", quit: false });
    expect(quitNav(ask, "back")).toEqual({ ask: null, sound: "back", quit: false });
    expect(quitNav(ask, "right")).toEqual({ ask, sound: "deny", quit: false });
    const left = quitNav(ask, "left");
    expect([left.ask?.focus, left.sound, left.quit]).toEqual([QUIT_ANSWER.quit, "move", false]);
    expect(quitNav(left.ask!, "accept")).toEqual({ ask: null, sound: "confirm", quit: true });
    // Back on Quit is still Cancel; up and down walk as left and right do.
    expect(quitNav(left.ask!, "back").quit).toBe(false);
    expect(quitNav(left.ask!, "down").ask?.focus).toBe(QUIT_ANSWER.cancel);
    expect(quitNav(ask, "up").ask?.focus).toBe(QUIT_ANSWER.quit);
  });

  test("the pointer points and clicks; what it says, over the menu and over a match", () => {
    const ask = askQuit();
    expect(quitPoint(ask, 0).ask?.focus).toBe(0);
    expect([quitPoint(ask, 1).ask, quitPoint(ask, 7).ask]).toEqual([ask, ask]);
    expect([quitAnswer(ask, 0).quit, quitAnswer(ask, 1).quit]).toEqual([true, false]);
    const menu = quitView(ask)!;
    expect([menu.title, menu.text, menu.answers.map((a) => a.label), menu.focus]).toEqual(["Quit Scrim?", "Scrim will close.", ["Quit", "Cancel"], 1]);
    expect(quitView(askQuit(true))!.text).toBe("You will leave the match, and Scrim will close.");
    expect(quitView(null)).toBeNull();
  });

  test("held for a screen: printed by the kit's modal, its clicks answering it", () => {
    const d = (dom = installFakeDom());
    let quits = 0;
    let closed = 0;
    const sounds: string[] = [];
    const q = new QuitConfirm({ quit: () => void quits++, sound: (s) => void sounds.push(s), grab: () => true, closed: () => void closed++ });
    d.document.body.append(q.modal.root as unknown as FakeElement);
    expect([q.open, shownModal(d.document)]).toEqual([false, null]);
    expect(q.act("accept")).toBe(false);
    q.show();
    const modal = shownModal(d.document);
    expect([modal?.querySelector<FakeElement>(".k-modal-title")?.textContent, focused(modal)]).toEqual(["Quit Scrim?", "cancel"]);
    expect(q.act("back")).toBe(true);
    expect([q.open, shownModal(d.document), quits, closed]).toEqual([false, null, 0, 1]);
    // The pointer: a click on Cancel keeps the player, a click on Quit closes the app.
    q.show();
    const plate = (id: string): FakeElement => shownModal(d.document)!.querySelector<FakeElement>(`[data-answer="${id}"]`)!;
    plate("cancel").dispatchEvent(fakeEvent("click"));
    expect([q.open, quits]).toEqual([false, 0]);
    q.show();
    plate("quit").dispatchEvent(fakeEvent("pointermove"));
    expect(focused(shownModal(d.document))).toBe("quit");
    plate("quit").dispatchEvent(fakeEvent("click"));
    expect([q.open, quits, closed, sounds.at(-1)]).toEqual([false, 1, 2, "confirm"]);
  });
});

describe("the main menu's Quit", () => {
  test("asks first: Cancel keeps the menu up, Quit closes the app", () => {
    const d = (dom = installFakeDom("?manual&menu=1"));
    const bridge = asDesktop();
    const { renderer } = fakeRenderer({ eager: true });
    pumpToIdle(renderer);
    const input = new Input(d.document.getElementById("view") as unknown as HTMLElement);
    const profile = new SettingsHost(new SettingsStore(null), { input, root: d.document.documentElement as unknown as PageRoot });
    profile.start();
    const shell = prepareShell(new URLSearchParams("menu=1&manual"), profile);
    const menu: MenuPort = { backdrop: (stage) => shell.backdrop(stage), open: (game, play, restage) => shell.open(game, play, restage) };
    const session: Session = (paged = new Session({
      renderer,
      input,
      audio: new AudioCore(),
      menu,
      first: {},
      curtain: new Curtain(d.document.body as unknown as HTMLElement, { progress: () => session.progress(), still: true }),
      manual: true,
      profile,
      onFatal: () => {},
    }));
    session.boot();
    const ext = DEBUG_EXT.shell!;
    const act = ext.act as (action: string) => void;
    const state = (): { level: string; focus: number; quitting: QuitAsk | null } => (ext.state as () => { level: string; focus: number; quitting: QuitAsk | null })();
    // Up from Play, round to Quit, the last entry.
    act("up");
    act("accept");
    expect([state().quitting, focused(shownModal(d.document)), bridge.quits]).toEqual([{ focus: 1, match: false }, "cancel", 0]);
    // Enter on Cancel: the menu, Quit still in focus.
    act("accept");
    expect([state().quitting, shownModal(d.document), state().level, bridge.quits]).toEqual([null, null, "main", 0]);
    // Backspace (or Escape, or a gamepad's B) is Cancel too — and does not step the menu back.
    act("accept");
    act("back");
    expect([state().quitting, state().level, bridge.quits]).toEqual([null, "main", 0]);
    // While it is asked, the menu's rows do not move.
    act("accept");
    const focus = state().focus;
    act("down");
    expect([state().focus, state().quitting?.focus]).toEqual([focus, 1]);
    act("left");
    act("accept");
    expect([state().quitting, bridge.quits]).toEqual([null, 1]);
  });
});

describe("the pause menu's Quit", () => {
  test("asks first, saying the match is left: Backspace keeps the pause menu up, Quit closes the app", () => {
    const d = (dom = installFakeDom("?manual"));
    const bridge = asDesktop();
    const { game } = games.make({ prefs: {} });
    const ui = DEBUG_EXT.ui!;
    (ui.key as (k: string) => void)("pause");
    game.advance(1 / 60, true);
    expect((ui.layer as () => string)()).toBe("pause");
    const key = (code: string): void => d.document.window.fire(fakeEvent("keydown", { key: code, code }));
    const pause = d.document.querySelector<FakeElement>("[data-ui=pause]")!;
    const quit = pause.querySelector<FakeElement>('[data-action="quit"]')!;
    quit.dispatchEvent(fakeEvent("click"));
    const modal = shownModal(pause);
    expect(pause.classList.contains("is-asking")).toBe(true);
    expect([modal?.querySelector<FakeElement>(".k-modal-text")?.textContent, focused(modal), bridge.quits]).toEqual(["You will leave the match, and Scrim will close.", "cancel", 0]);
    key("Backspace");
    expect([shownModal(pause), (ui.layer as () => string)(), bridge.quits]).toEqual([null, "pause", 0]);
    expect(pause.classList.contains("is-asking")).toBe(false);
    // Asked again, Enter on Cancel keeps the player too; then Quit chosen closes the app.
    quit.dispatchEvent(fakeEvent("click"));
    key("Enter");
    expect([shownModal(pause), (ui.layer as () => string)(), bridge.quits]).toEqual([null, "pause", 0]);
    quit.dispatchEvent(fakeEvent("click"));
    key("ArrowLeft");
    expect(focused(shownModal(pause))).toBe("quit");
    key("Enter");
    expect([shownModal(pause), bridge.quits]).toEqual([null, 1]);
  });

  test("the pause menu going takes the question with it", () => {
    const d = (dom = installFakeDom("?manual"));
    asDesktop();
    const { game } = games.make({ prefs: {} });
    const ui = DEBUG_EXT.ui!;
    (ui.key as (k: string) => void)("pause");
    game.advance(1 / 60, true);
    const pause = d.document.querySelector<FakeElement>("[data-ui=pause]")!;
    pause.querySelector<FakeElement>('[data-action="quit"]')!.dispatchEvent(fakeEvent("click"));
    expect(shownModal(pause)).not.toBeNull();
    (ui.key as (k: string) => void)("pause");
    game.advance(1 / 60, true);
    expect([(ui.layer as () => string)(), shownModal(pause)]).toEqual(["none", null]);
  });
});
