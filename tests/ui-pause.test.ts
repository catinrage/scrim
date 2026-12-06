/**
 * The pause menu and the way on from a match's end (src/ui/pause,
 * src/ui/results.ts; docs/plan/milestones/shell.md SH.6): their models —
 * pure — say what every input does, and the pause menu's view prints a state
 * of its model on the fake DOM and reports the pointer.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { initialPause, pauseEntries, reducePause, type PauseAction, type PauseEffect, type PauseState } from "../src/ui/pause/model";
import { PauseView } from "../src/ui/pause/view";
import { initialResults, reduceResults, RESULT_OPTIONS, type ResultsAction, type ResultsEffect, type ResultsState } from "../src/ui/results";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";

const ALL = pauseEntries({ menu: true, quit: true });
const nav = (action: "up" | "down" | "left" | "right" | "accept" | "back" | "prev" | "next" | "reset" | "clear"): PauseAction => ({ type: "nav", action });

function pause(state: PauseState, actions: readonly PauseAction[], entries = ALL): { state: PauseState; effects: PauseEffect[] } {
  const effects: PauseEffect[] = [];
  for (const action of actions) {
    const step = reducePause(state, action, entries);
    state = step.state;
    effects.push(...step.effects);
  }
  return { state, effects };
}

describe("the pause menu's entries", () => {
  test("Resume, Settings, Restart, Main menu, Quit — in that order", () => {
    expect(ALL.map((e) => e.id)).toEqual(["resume", "settings", "restart", "leave", "quit"]);
    expect(ALL.map((e) => e.label)).toEqual(["Resume", "Settings", "Restart", "Main menu", "Quit"]);
    expect(ALL.every((e) => e.blurb.length > 0)).toBe(true);
  });

  test("Main menu only where the page has one, Quit only where the page can close the app", () => {
    expect(pauseEntries({ menu: false, quit: false }).map((e) => e.id)).toEqual(["resume", "settings", "restart"]);
    expect(pauseEntries({ menu: true, quit: false }).map((e) => e.id)).toEqual(["resume", "settings", "restart", "leave"]);
    expect(pauseEntries({ menu: false, quit: true }).map((e) => e.id)).toEqual(["resume", "settings", "restart", "quit"]);
  });
});

describe("the pause menu's model", () => {
  test("opens on Resume; up and down move round the list, each with its tick", () => {
    expect(initialPause()).toEqual({ focus: 0 });
    const down = pause(initialPause(), [nav("down"), nav("down")]);
    expect(down.state.focus).toBe(2);
    expect(down.effects).toEqual([
      { type: "sound", sound: "move" },
      { type: "sound", sound: "move" },
    ]);
    expect(pause(initialPause(), [nav("up")]).state.focus).toBe(ALL.length - 1);
    expect(pause({ focus: ALL.length - 1 }, [nav("down")]).state.focus).toBe(0);
  });

  test("accept chooses the entry in focus: Resume goes back, the others go on", () => {
    expect(pause(initialPause(), [nav("accept")]).effects).toEqual([
      { type: "sound", sound: "back" },
      { type: "choose", entry: "resume" },
    ]);
    expect(pause({ focus: 1 }, [nav("accept")]).effects).toEqual([
      { type: "sound", sound: "confirm" },
      { type: "choose", entry: "settings" },
    ]);
    expect(pause({ focus: 4 }, [nav("accept")]).effects.at(-1)).toEqual({ type: "choose", entry: "quit" });
  });

  test("back resumes whatever is in focus, and leaves the focus where it was", () => {
    const step = pause({ focus: 3 }, [nav("back")]);
    expect(step.state.focus).toBe(3);
    expect(step.effects).toEqual([
      { type: "sound", sound: "back" },
      { type: "choose", entry: "resume" },
    ]);
  });

  test("the pointer over an entry takes the focus (once), a click chooses it", () => {
    const over = pause(initialPause(), [{ type: "point", row: 2 }, { type: "point", row: 2 }]);
    expect(over.state.focus).toBe(2);
    expect(over.effects).toEqual([{ type: "sound", sound: "move" }]);
    const click = pause(initialPause(), [{ type: "press", row: 3 }]);
    expect(click.state.focus).toBe(3);
    expect(click.effects.at(-1)).toEqual({ type: "choose", entry: "leave" });
    // A row that is not there: nothing.
    expect(pause(initialPause(), [{ type: "press", row: 9 }, { type: "point", row: -1 }])).toEqual({ state: { focus: 0 }, effects: [] });
  });

  test("left, right and the tabs' keys do nothing here; a state is never changed in place", () => {
    const state = Object.freeze({ focus: 1 });
    const step = pause(state, [nav("left"), nav("right"), nav("prev"), nav("next"), nav("reset"), nav("clear")]);
    expect(step).toEqual({ state: { focus: 1 }, effects: [] });
    expect(pause(state, [nav("down")]).state).not.toBe(state);
    expect(state.focus).toBe(1);
  });

  test("a menu with one entry, or none, holds still", () => {
    expect(pause(initialPause(), [nav("down"), nav("up")], ALL.slice(0, 1))).toEqual({ state: { focus: 0 }, effects: [] });
    expect(pause(initialPause(), [nav("accept"), nav("back")], [])).toEqual({ state: { focus: 0 }, effects: [] });
  });
});

function results(state: ResultsState, actions: readonly ResultsAction[]): { state: ResultsState; effects: ResultsEffect[] } {
  const effects: ResultsEffect[] = [];
  for (const action of actions) {
    const step = reduceResults(state, action);
    state = step.state;
    effects.push(...step.effects);
  }
  return { state, effects };
}

describe("the way on from a match's end", () => {
  test("Play again, then Main menu; Play again has the focus", () => {
    expect(RESULT_OPTIONS.map((o) => o.id)).toEqual(["again", "leave"]);
    expect(initialResults()).toEqual({ focus: 0 });
  });

  test("the options stand in a row: right and down go on, left and up back, and the ends hold", () => {
    expect(results(initialResults(), [{ type: "nav", action: "right" }]).state.focus).toBe(1);
    expect(results(initialResults(), [{ type: "nav", action: "down" }]).state.focus).toBe(1);
    expect(results({ focus: 1 }, [{ type: "nav", action: "left" }]).state.focus).toBe(0);
    expect(results({ focus: 1 }, [{ type: "nav", action: "up" }]).state.focus).toBe(0);
    expect(results(initialResults(), [{ type: "nav", action: "left" }])).toEqual({ state: { focus: 0 }, effects: [{ type: "sound", sound: "deny" }] });
    expect(results({ focus: 1 }, [{ type: "nav", action: "right" }]).effects).toEqual([{ type: "sound", sound: "deny" }]);
  });

  test("accept chooses the option in focus: the match again starts as a match does, the menu is confirmed", () => {
    expect(results(initialResults(), [{ type: "nav", action: "accept" }]).effects).toEqual([
      { type: "sound", sound: "start" },
      { type: "choose", option: "again" },
    ]);
    expect(results({ focus: 1 }, [{ type: "nav", action: "accept" }]).effects).toEqual([
      { type: "sound", sound: "confirm" },
      { type: "choose", option: "leave" },
    ]);
  });

  test("the pointer over an option takes the focus, a click chooses it; back leaves the results where they are", () => {
    const over = results(initialResults(), [{ type: "point", option: 1 }, { type: "point", option: 1 }, { type: "point", option: 7 }]);
    expect(over).toEqual({ state: { focus: 1 }, effects: [{ type: "sound", sound: "move" }] });
    expect(results(initialResults(), [{ type: "press", option: 1 }]).effects.at(-1)).toEqual({ type: "choose", option: "leave" });
    expect(results(initialResults(), [{ type: "press", option: 5 }])).toEqual({ state: { focus: 0 }, effects: [] });
    expect(results({ focus: 1 }, [{ type: "nav", action: "back" }])).toEqual({ state: { focus: 1 }, effects: [] });
  });
});

describe("the pause menu's view", () => {
  let dom: FakeDom | null = null;
  afterEach(() => {
    dom?.restore();
    dom = null;
  });

  function open(entries = ALL): { view: PauseView; root: FakeElement; heard: PauseAction[] } {
    dom = installFakeDom();
    const heard: PauseAction[] = [];
    const parent = dom.document.createElement("div");
    const view = new PauseView(parent as unknown as HTMLElement, entries, { place: "Dust Yard", game: "Team Deathmatch" }, (a) => heard.push(a));
    return { view, root: view.root as unknown as FakeElement, heard };
  }

  const entries = (root: FakeElement): FakeElement[] => root.querySelectorAll(".k-entry") as unknown as FakeElement[];

  test("it says where the player is, and lists the entries with their actions, numbered", () => {
    const { root } = open();
    expect(root.hidden).toBe(true);
    expect(root.dataset.ui).toBe("pause");
    expect(root.className).toContain("kit");
    expect(root.querySelector('[data-ui="map-name"]')!.textContent).toBe("Dust Yard");
    expect(root.querySelector('[data-ui="mode-name"]')!.textContent).toBe("Team Deathmatch");
    expect(entries(root).map((e) => e.dataset.action)).toEqual(["resume", "settings", "restart", "leave", "quit"]);
    expect(entries(root).map((e) => e.textContent)).toEqual(["01Resume", "02Settings", "03Restart", "04Main menu", "05Quit"]);
  });

  test("shown, it prints the entry in focus with its line; hidden again, it is out", () => {
    const { view, root } = open();
    view.show(true);
    view.render({ focus: 1 });
    expect(view.shown).toBe(true);
    expect(root.dataset.state).toBe("in");
    expect(root.classList.contains("is-still")).toBe(true);
    expect(entries(root).map((e) => e.classList.contains("is-focus"))).toEqual([false, true, false, false, false]);
    expect(root.querySelector(".pause-blurb")!.textContent).toBe("Video, sound, the controls and your kit.");
    view.hide();
    expect(view.shown).toBe(false);
    expect(root.dataset.state).toBe("out");
  });

  test("the keys at its foot are those of the device in hand", () => {
    const { view, root } = open();
    view.show(true);
    view.render(initialPause());
    const hints = (): string => root.querySelector(".pause-hints")!.textContent;
    expect(hints()).toContain("Enter");
    expect(hints()).toContain("Esc");
    view.setDevice("pad");
    expect(root.dataset.nav).toBe("pad");
    expect(hints()).toContain("D-pad");
    expect(hints()).not.toContain("Esc");
  });

  test("it reports the pointer and decides nothing", () => {
    const { view, root, heard } = open(pauseEntries({ menu: true, quit: false }));
    view.show(true);
    view.render(initialPause());
    const list = entries(root);
    expect(list.length).toBe(4);
    list[2]!.dispatchEvent(fakeEvent("pointermove", { target: list[2] }));
    list[3]!.dispatchEvent(fakeEvent("click", { target: list[3] }));
    expect(heard).toEqual([
      { type: "point", row: 2 },
      { type: "press", row: 3 },
    ]);
    // (Nothing moved by itself: the focus is the model's.)
    expect(list.map((e) => e.classList.contains("is-focus"))).toEqual([true, false, false, false]);
  });

  test("a hosted / live multiplayer match shows 'Match live' heading and 'Restart match' for the host", () => {
    const hostEntries = pauseEntries({ menu: true, quit: true, restart: true, team: true, live: true });
    expect(hostEntries.find((e) => e.id === "restart")?.label).toBe("Restart match");

    dom = installFakeDom();
    const heard: PauseAction[] = [];
    const parent = dom.document.createElement("div");
    const view = new PauseView(
      parent as unknown as HTMLElement,
      hostEntries,
      { place: "Dust Yard", game: "Team Deathmatch", live: true, hosting: { addresses: ["192.168.1.50:4477"], port: 4477 } },
      (a) => heard.push(a),
    );
    const root = view.root as unknown as FakeElement;
    expect(root.getAttribute("aria-label")).toBe("Match live");
    expect(root.querySelector('[data-ui="pause-heading"]')!.textContent).toBe("Match live");
    const restartBtn = entries(root).find((e) => e.dataset.action === "restart")!;
    expect(restartBtn.textContent).toContain("Restart match");
    restartBtn.dispatchEvent(fakeEvent("click", { target: restartBtn }));
    expect(heard.at(-1)).toEqual({ type: "press", row: hostEntries.findIndex((e) => e.id === "restart") });
  });
});
