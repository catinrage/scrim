/**
 * The viewer's bar (src/ui/viewer; docs/plan D23): its model — pure — says
 * what each key, button and click asks of a match that is watched; its view
 * prints a state on the fake DOM and reports the pointer; its glue hears the
 * keys before the game does, only while no menu is up, and carries what is
 * asked to the port — which may be a tape's, or a live match's, with no
 * timeline at all.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { FREE_CAMERA, SPEEDS, type SpectateMark, type SpectatePort } from "../src/client/spectate";
import type { ClientContext } from "../src/client/system";
import type { RosterRow } from "../src/sim/state";
import { holdNav } from "../src/ui/kit/nav";
import { ViewerBar } from "../src/ui/viewer/bar";
import { GLANCE, initialBar, keyIntent, listShown, markText, paceText, padIntent, reduceBar, repeatsKey, roundStarts, slotKey, tickBar, tickNear, timeText, trackTicks, type BarEffect, type BarFacts, type BarIntent, type BarState } from "../src/ui/viewer/model";
import { BarView, type BarPrint } from "../src/ui/viewer/view";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";

const players = (n: number): { id: number }[] => Array.from({ length: n }, (_, i) => ({ id: 10 + i }));
const FACTS: BarFacts = { at: 640, length: 6400, rate: 64, held: false, speed: 1, speeds: SPEEDS, seeking: null, follow: 10, eyes: true, players: players(4), canSeek: true, rounds: [] };

function bar(intents: readonly BarIntent[], facts: Partial<BarFacts> = {}, state: BarState = initialBar()): { state: BarState; effects: BarEffect[] } {
  const effects: BarEffect[] = [];
  for (const intent of intents) {
    const step = reduceBar(state, intent, { ...FACTS, ...facts });
    state = step.state;
    effects.push(...step.effects);
  }
  return { state, effects };
}
/** What was asked of the port (the sounds left out). */
const asked = (effects: readonly BarEffect[]): BarEffect[] => effects.filter((e) => e.type !== "sound");

describe("the bar's keys", () => {
  test("each key is one thing: hold, the head, the paces, whom to follow, the free camera, the fog", () => {
    expect([keyIntent("Space"), keyIntent("ArrowLeft"), keyIntent("ArrowRight"), keyIntent("ArrowLeft", true), keyIntent("ArrowRight", true)]).toEqual([{ type: "toggle" }, { type: "skip", seconds: -5 }, { type: "skip", seconds: 5 }, { type: "skip", seconds: -30 }, { type: "skip", seconds: 30 }]);
    expect([keyIntent("Home"), keyIntent("End"), keyIntent("KeyQ"), keyIntent("KeyE"), keyIntent("PageUp"), keyIntent("PageDown")]).toEqual([{ type: "edge", end: false }, { type: "edge", end: true }, { type: "pace", dir: -1 }, { type: "pace", dir: 1 }, { type: "pace", dir: -1 }, { type: "pace", dir: 1 }]);
    expect([keyIntent("ArrowUp"), keyIntent("ArrowDown"), keyIntent("KeyF"), keyIntent("KeyV"), keyIntent("Escape")]).toEqual([{ type: "cycle", dir: -1 }, { type: "cycle", dir: 1 }, { type: "free" }, { type: "eyes" }, { type: "close" }]);
    // 1 … 9 are the first nine of the list, 0 the tenth — on the row of digits and on the pad.
    expect(["Digit1", "Digit9", "Digit0", "Numpad3"].map((c) => keyIntent(c))).toEqual([{ type: "slot", slot: 0 }, { type: "slot", slot: 8 }, { type: "slot", slot: 9 }, { type: "slot", slot: 2 }]);
    expect([slotKey(0), slotKey(8), slotKey(9), slotKey(10), slotKey(-1)]).toEqual(["1", "9", "0", "", ""]);
    // The move keys stay the free camera's, the scoreboard's and the menu's keys their own.
    for (const code of ["KeyW", "KeyA", "KeyS", "KeyD", "Tab", "Enter", "F1", "Backquote"]) expect(keyIntent(code)).toBeNull();
    // Only a skip comes again while its key is held.
    expect([repeatsKey({ type: "skip", seconds: 5 }), repeatsKey({ type: "toggle" }), repeatsKey({ type: "cycle", dir: 1 })]).toEqual([true, false, false]);
  });

  test("a gamepad's buttons ask the same: A holds, the d-pad skips and turns the players, the shoulders the pace, Y and X the camera and the fog", () => {
    expect((["accept", "left", "right", "up", "down", "prev", "next", "reset", "clear", "back"] as const).map(padIntent)).toEqual([
      { type: "toggle" },
      { type: "skip", seconds: -5 },
      { type: "skip", seconds: 5 },
      { type: "cycle", dir: -1 },
      { type: "cycle", dir: 1 },
      { type: "pace", dir: -1 },
      { type: "pace", dir: 1 },
      { type: "free" },
      { type: "eyes" },
      { type: "close" },
    ]);
  });
});

describe("the bar's model", () => {
  test("hold and let run; at the end, once more from the start", () => {
    expect(asked(bar([{ type: "toggle" }]).effects)).toEqual([{ type: "hold", on: true }]);
    expect(asked(bar([{ type: "toggle" }], { held: true }).effects)).toEqual([{ type: "hold", on: false }]);
    expect(asked(bar([{ type: "toggle" }], { at: 6400, held: true }).effects)).toEqual([
      { type: "seek", step: 0 },
      { type: "hold", on: false },
    ]);
  });

  test("the head: a skip from where it is, or from where it is already going; held to the timeline's ends; the pointer's share of it", () => {
    expect(asked(bar([{ type: "skip", seconds: 5 }]).effects)).toEqual([{ type: "seek", step: 960 }]);
    expect(asked(bar([{ type: "skip", seconds: 5 }], { seeking: 3000 }).effects)).toEqual([{ type: "seek", step: 3320 }]);
    expect(asked(bar([{ type: "skip", seconds: -30 }]).effects)).toEqual([{ type: "seek", step: 0 }]);
    expect(asked(bar([{ type: "skip", seconds: 30 }], { at: 6300 }).effects)).toEqual([{ type: "seek", step: 6400 }]);
    // Already there: nothing is asked.
    expect(bar([{ type: "skip", seconds: -5 }], { at: 0 }).effects).toEqual([]);
    expect(asked(bar([{ type: "edge", end: true }, { type: "edge", end: false }]).effects)).toEqual([
      { type: "seek", step: 6400 },
      { type: "seek", step: 0 },
    ]);
    expect(asked(bar([{ type: "seek", fraction: 0.25 }, { type: "seek", fraction: 7 }, { type: "seek", fraction: Number.NaN }]).effects)).toEqual([
      { type: "seek", step: 1600 },
      { type: "seek", step: 6400 },
    ]);
  });

  test("what is watched may have no timeline and no paces of its own (a live match): the head and the pace are refused, the rest is the viewer's", () => {
    const live = { length: null, canSeek: false, speeds: [] as number[] };
    for (const intent of [{ type: "skip", seconds: 5 }, { type: "edge", end: true }, { type: "seek", fraction: 0.5 }, { type: "pace", dir: 1 }] as const) expect(bar([intent], live).effects).toEqual([{ type: "sound", sound: "deny" }]);
    expect(bar([{ type: "speed", speed: 2 }], live).effects).toEqual([]);
    expect(asked(bar([{ type: "toggle" }, { type: "cycle", dir: 1 }, { type: "eyes" }, { type: "free" }], live).effects)).toEqual([
      { type: "hold", on: true },
      { type: "watch", id: 11 },
      { type: "eyes", on: false },
      { type: "watch", id: FREE_CAMERA },
    ]);
  });

  test("the rounds: [ goes to the start of the round it is in — or, in its first seconds, the one before — ] to the next; none where nothing plays in rounds", () => {
    const rounds = { rounds: [0, 1280, 2560, 3840] };
    expect([keyIntent("BracketLeft"), keyIntent("BracketRight")]).toEqual([{ type: "round", dir: -1 }, { type: "round", dir: 1 }]);
    expect(asked(bar([{ type: "round", dir: 1 }], { ...rounds, at: 1500 }).effects)).toEqual([{ type: "seek", step: 2560 }]);
    expect(asked(bar([{ type: "round", dir: -1 }], { ...rounds, at: 1500 }).effects)).toEqual([{ type: "seek", step: 1280 }]);
    // (Just after a round began: the one before it, as a player's Previous track.)
    expect(asked(bar([{ type: "round", dir: -1 }], { ...rounds, at: 1300 }).effects)).toEqual([{ type: "seek", step: 0 }]);
    // (On its way already: from where it is going.)
    expect(asked(bar([{ type: "round", dir: 1 }], { ...rounds, at: 100, seeking: 2600 }).effects)).toEqual([{ type: "seek", step: 3840 }]);
    expect(bar([{ type: "round", dir: 1 }], { ...rounds, at: 4000 }).effects).toEqual([{ type: "sound", sound: "deny" }]);
    expect(bar([{ type: "round", dir: 1 }], { rounds: [] }).effects).toEqual([{ type: "sound", sound: "deny" }]);
    expect(repeatsKey({ type: "round", dir: 1 })).toBe(true);
    // A round's start and its match's are one place; the first round of a match begins with it.
    expect(roundStarts([{ step: 0, kind: "start", a: 1, b: -1 }, { step: 300, kind: "kill", a: 1, b: 2 }, { step: 900, kind: "end", a: 0, b: -1 }, { step: 1540, kind: "start", a: 2, b: -1 }, { step: 1540, kind: "round", a: -1, b: -1 }, { step: 2000, kind: "round", a: -1, b: -1 }])).toEqual([0, 1540, 2000]);
    expect(markText({ step: 2000, kind: "round", a: -1, b: -1 }, () => "")).toBe("A round begins");
  });

  test("the paces: one slower, one faster, no further than there are; the pointer picks one", () => {
    expect(asked(bar([{ type: "pace", dir: 1 }]).effects)).toEqual([{ type: "speed", speed: 2 }]);
    expect(asked(bar([{ type: "pace", dir: -1 }]).effects)).toEqual([{ type: "speed", speed: 0.5 }]);
    expect(bar([{ type: "pace", dir: 1 }], { speed: 8 }).effects).toEqual([{ type: "sound", sound: "deny" }]);
    expect(bar([{ type: "pace", dir: -1 }], { speed: 0.25 }).effects).toEqual([{ type: "sound", sound: "deny" }]);
    expect(asked(bar([{ type: "speed", speed: 0.25 }, { type: "speed", speed: 3 }, { type: "speed", speed: 1 }]).effects)).toEqual([{ type: "speed", speed: 0.25 }]);
    expect([0.25, 0.5, 1, 2, 4, 8].map(paceText)).toEqual(["¼×", "½×", "1×", "2×", "4×", "8×"]);
  });

  test("whom to follow: a number key, the one before and after round the list, a row of the list — the list shows for a glance", () => {
    const third = bar([{ type: "slot", slot: 2 }]);
    expect([asked(third.effects), third.state.glance, listShown(third.state)]).toEqual([[{ type: "watch", id: 12 }], GLANCE, true]);
    expect(bar([{ type: "slot", slot: 7 }]).effects).toEqual([{ type: "sound", sound: "deny" }]);
    // The one followed already: nothing is asked, and the list still says who it is.
    const same = bar([{ type: "slot", slot: 0 }]);
    expect([same.effects, listShown(same.state)]).toEqual([[], true]);
    expect(asked(bar([{ type: "cycle", dir: 1 }]).effects)).toEqual([{ type: "watch", id: 11 }]);
    expect(asked(bar([{ type: "cycle", dir: -1 }]).effects)).toEqual([{ type: "watch", id: 13 }]);
    expect(asked(bar([{ type: "cycle", dir: 1 }], { follow: 13 }).effects)).toEqual([{ type: "watch", id: 10 }]);
    // From the free camera: on to the first, back to the last.
    expect(asked(bar([{ type: "cycle", dir: 1 }], { follow: FREE_CAMERA }).effects)).toEqual([{ type: "watch", id: 10 }]);
    expect(asked(bar([{ type: "cycle", dir: -1 }], { follow: FREE_CAMERA }).effects)).toEqual([{ type: "watch", id: 13 }]);
    // A glance passes.
    expect([listShown(tickBar(third.state, 1)), listShown(tickBar(third.state, GLANCE + 0.1))]).toEqual([true, false]);
    // The pointer's list stays until someone is picked, or it is closed.
    const pinned = bar([{ type: "list" }]);
    expect([pinned.state.pinned, listShown(tickBar(pinned.state, 60))]).toEqual([true, true]);
    const picked = bar([{ type: "pick", id: 13 }], {}, pinned.state);
    expect([asked(picked.effects), listShown(picked.state)]).toEqual([[{ type: "watch", id: 13 }], false]);
    expect(listShown(bar([{ type: "close" }], {}, pinned.state).state)).toBe(false);
    expect(bar([{ type: "close" }]).effects).toEqual([]);
  });

  test("the free camera lets go and gives back the player it left; it has nobody's eyes", () => {
    const free = bar([{ type: "free" }], { follow: 12 });
    expect([asked(free.effects), free.state.last]).toEqual([[{ type: "watch", id: FREE_CAMERA }], 12]);
    expect(asked(bar([{ type: "free" }], { follow: FREE_CAMERA }, free.state).effects)).toEqual([{ type: "watch", id: 12 }]);
    // (Whoever it left is gone: the first of the list.)
    expect(asked(bar([{ type: "free" }], { follow: FREE_CAMERA }, { ...free.state, last: 99 }).effects)).toEqual([{ type: "watch", id: 10 }]);
    expect(bar([{ type: "free" }], { follow: FREE_CAMERA, players: [] }).effects).toEqual([{ type: "sound", sound: "deny" }]);
    // Picked in the list, the free camera remembers too.
    expect(bar([{ type: "pick", id: FREE_CAMERA }], { follow: 11 }).state.last).toBe(11);
    expect(asked(bar([{ type: "eyes" }]).effects)).toEqual([{ type: "eyes", on: false }]);
    expect(asked(bar([{ type: "eyes" }], { eyes: false }).effects)).toEqual([{ type: "eyes", on: true }]);
    expect(bar([{ type: "eyes" }], { follow: FREE_CAMERA }).effects).toEqual([{ type: "sound", sound: "deny" }]);
  });
});

describe("the timeline's marks", () => {
  const mark = (step: number, kind = "kill", a = 1, b = 2): SpectateMark => ({ step, kind, a, b });

  test("marks nearer than one place of the track are one tick; a turn of the match is never lost under a kill", () => {
    const ticks = trackTicks([mark(100), mark(101), mark(102), mark(3200), mark(3200, "end", 0, -1), mark(6400, "start", 2, -1)], 6400, 64);
    expect(ticks.map((t) => [t.at.toFixed(3), t.turn, t.n])).toEqual([
      ["0.016", false, 3],
      ["0.500", false, 1],
      ["0.500", true, 1],
      ["1.000", true, 1],
    ]);
    // Out of the timeline, or no timeline at all: no tick.
    expect(trackTicks([mark(-5), mark(7000)], 6400)).toEqual([]);
    expect([trackTicks([mark(5)], null), trackTicks([mark(5)], 0)]).toEqual([[], []]);
    expect(tickNear(ticks, 0.02, 0.01)?.n).toBe(3);
    expect(tickNear(ticks, 0.5, 0.01)?.turn).toBe(true);
    expect(tickNear(ticks, 0.3, 0.01)).toBeUndefined();
  });

  test("a mark in words, and a step as time", () => {
    const names = new Map([
      [1, "Viper"],
      [2, "Ghost"],
    ]);
    const name = (id: number): string => names.get(id) ?? "";
    expect([markText(mark(1), name), markText(mark(1, "kill", 2, 2), name), markText(mark(1, "kill", -1, 1), name), markText(mark(1, "kill", 1, 9), name)]).toEqual(["Viper kills Ghost", "Ghost dies", "Viper dies", "A kill"]);
    expect(["end", "start", "alarm", "loot", "caught", "won", "lost", "something"].map((k) => markText(mark(1, k), name))).toEqual(["The match ends", "A match begins", "The alarm", "The loot is taken", "A thief is caught", "The job is done", "The job is lost", ""]);
    expect([timeText(0, 64), timeText(64 * 42, 64), timeText(64 * 3727, 64)]).toEqual(["0:00", "0:42", "1:02:07"]);
  });
});

// --------------------------------------------------------------------- DOM

let dom: FakeDom;
beforeEach(() => {
  dom = installFakeDom();
});
afterEach(() => dom.restore());

const fake = (node: Element | null): FakeElement => node as unknown as FakeElement;
const send = (node: Element | FakeElement | null, type: string, fields: Record<string, unknown> = {}): void => void (node as unknown as FakeElement).dispatchEvent(fakeEvent(type, fields));
const text = (root: HTMLElement, selector: string): string => root.querySelector(selector)?.textContent ?? "";

const PRINT: BarPrint = { tag: "Replay", now: "0:42", length: "4:12", fraction: 0.1667, seeking: false, held: false, paces: ["¼×", "½×", "1×", "2×", "4×"], pace: 2, follow: 11, following: "Viper", color: "#f00", fog: "Viper's eyes", eyes: true, warn: "", rows: null, pinned: false };

describe("the bar's view", () => {
  test("prints what it is told: the time, the head, the pace, whom the camera follows and whose eyes the fog is", () => {
    const view = new BarView(document.body, { act: () => {}, drag: () => {}, tip: () => "" });
    view.setSpeeds(SPEEDS);
    view.render(PRINT);
    const root = view.root;
    expect([text(root, ".spectate-tag"), text(root, ".spectate-now"), text(root, ".spectate-length"), text(root, ".spectate-follow-name"), text(root, ".spectate-fog-value"), text(root, ".spectate-play-word")]).toEqual(["Replay", "0:42", "4:12", "Viper", "Viper's eyes", "Pause"]);
    expect([root.dataset.held, root.querySelector(".spectate-play")?.getAttribute("aria-label"), text(root, ".k-seg.is-on"), fake(root.querySelector(".spectate-list")).hidden, fake(root.querySelector(".spectate-warn")).hidden]).toEqual(["0", "Pause", "1×", true, true]);
    const track = fake(root.querySelector(".spectate-track"));
    expect([track.getAttribute("aria-valuenow"), track.getAttribute("aria-valuetext"), track.classList.contains("is-seeking")]).toEqual(["17", "0:42 of 4:12", false]);
    // Held, on its way somewhere, the free camera, something to say.
    view.render({ ...PRINT, held: true, seeking: true, follow: -1, following: "Free camera", color: null, fog: "None", eyes: false, warn: "Not as recorded from 1:07" });
    expect([root.dataset.held, text(root, ".spectate-play-word"), track.classList.contains("is-seeking"), text(root, ".spectate-follow-name"), text(root, ".spectate-warn"), fake(root.querySelector(".spectate-warn")).hidden]).toEqual(["1", "Play", true, "Free camera", "Not as recorded from 1:07", false]);
    expect([(root.querySelector(".spectate-fog") as HTMLButtonElement).disabled, fake(root.querySelector(".spectate-follow .spectate-swatch")).hidden]).toEqual([true, true]);
    view.dispose();
    expect(document.querySelector(".spectate")).toBeNull();
  });

  test("a match with no timeline and no paces of its own shows neither: the clock, and whom to follow", () => {
    const view = new BarView(document.body, { act: () => {}, drag: () => {}, tip: () => "" });
    view.render({ ...PRINT, tag: "Live", length: null, paces: [], pace: -1 });
    const root = view.root;
    expect([text(root, ".spectate-tag"), fake(root.querySelector(".spectate-track")).hidden, fake(root.querySelector(".spectate-length")).hidden, fake(root.querySelector(".spectate-pace")).hidden, text(root, ".spectate-now")]).toEqual(["Live", true, true, true, "0:42"]);
    view.dispose();
  });

  test("reports the pointer: play, a pace, the list, a row of it, the fog — and where on the timeline it pressed, dragged and let go", () => {
    const got: unknown[] = [];
    const view = new BarView(document.body, { act: (intent) => got.push(intent), drag: (fraction, phase) => got.push([phase, fraction]), tip: (fraction) => `at ${fraction.toFixed(2)}` });
    view.setSpeeds(SPEEDS);
    const rows = [
      { id: 10, key: "1", name: "Player", side: "Raiders", color: "#f00", alive: true },
      { id: 11, key: "2", name: "Viper", side: "Task Force", color: "#00f", alive: false },
    ];
    view.render({ ...PRINT, rows, pinned: true });
    const root = view.root;
    send(root.querySelector(".spectate-play"), "click");
    send(root.querySelectorAll(".k-seg")[3]!, "click");
    send(root.querySelector(".spectate-follow"), "click");
    send(root.querySelector(".spectate-fog"), "click");
    const built = [...root.querySelectorAll(".spectate-rows .spectate-row")];
    expect(built.map((b) => [b.querySelector(".k-key")?.textContent, b.querySelector(".spectate-row-name")?.textContent, b.querySelector(".spectate-row-side")?.textContent, b.classList.contains("is-focus"), b.classList.contains("is-down")])).toEqual([
      ["1", "Player", "Raiders", false, false],
      ["2", "Viper", "Task Force", true, true],
    ]);
    send(built[0]!.querySelector(".spectate-row-name"), "click");
    send(root.querySelector(".spectate-row--free"), "click");
    expect(got).toEqual([{ type: "toggle" }, { type: "speed", speed: 2 }, { type: "list" }, { type: "eyes" }, { type: "pick", id: 10 }, { type: "pick", id: -1 }]);
    expect([fake(root.querySelector(".spectate-list")).hidden, root.querySelector(".spectate-follow")?.classList.contains("is-focus")]).toEqual([false, true]);
    // The timeline (the fake's rail is 1280 wide, from 0).
    got.length = 0;
    const track = root.querySelector(".spectate-track");
    send(track, "pointermove", { clientX: 320 });
    expect([got, text(root, ".spectate-tip"), fake(root.querySelector(".spectate-tip")).hidden]).toEqual([[], "at 0.25", false]);
    send(track, "pointerdown", { button: 0, clientX: 640, pointerId: 1 });
    send(track, "pointermove", { clientX: 960 });
    send(track, "pointerup");
    send(track, "pointermove", { clientX: 100 });
    send(track, "pointerdown", { button: 2, clientX: 100, pointerId: 1 });
    expect(got).toEqual([
      ["start", 0.5],
      ["move", 0.75],
      ["end", 0.75],
    ]);
    // Its marks, as ticks: a kill, several kills together, a turn of the match.
    view.setTicks(trackTicks([{ step: 10, kind: "kill", a: 1, b: 2 }, { step: 50, kind: "kill", a: 1, b: 2 }, { step: 50, kind: "kill", a: 2, b: 1 }, { step: 100, kind: "end", a: 0, b: -1 }], 100));
    expect([...root.querySelectorAll(".spectate-mark")].map((m) => m.className)).toEqual(["spectate-mark", "spectate-mark is-many", "spectate-mark spectate-mark--turn"]);
    // A gamepad in hand: its buttons on the caps (the list's free camera first: it stands over the bar).
    const caps = (): string[] => [...root.querySelectorAll(".spectate-controls .k-key, .spectate-row--free .k-key")].map((k) => k.textContent ?? "").filter((t) => t !== "");
    expect(caps()).toEqual(["F", "Space", "[", "]", "Q", "E", "V"]);
    view.setDevice("pad");
    expect([caps(), root.dataset.nav]).toEqual([["Y", "A", "[", "]", "LB", "RB", "X"], "pad"]);
    view.dispose();
  });
});

// -------------------------------------------------------------------- glue

/** A port that remembers what it was asked, over a match of four. */
function fakePort(over: Partial<SpectatePort> = {}): SpectatePort & { calls: string[]; set(fields: Partial<SpectatePort>): void } {
  const calls: string[] = [];
  const row = (id: number, name: string, team: number): RosterRow => ({ id, name, team, isBot: id !== 10, alive: true, kills: 0, deaths: 0, assists: 0, skin: 0, actor: "", radius: 0.35 }) as RosterRow;
  const rows = [row(10, "Player", 0), row(11, "Viper", 1), row(12, "Hawk", 0), row(13, "Mamba", 1)];
  const port = {
    at: 640,
    length: 6400 as number | null,
    rate: 64,
    held: false,
    speed: 1,
    speeds: SPEEDS as readonly number[],
    seeking: null as number | null,
    marks: [{ step: 3200, kind: "kill", a: 11, b: 12 }] as readonly SpectateMark[],
    follow: 10,
    eyes: true,
    differsAt: -1,
    players: () => rows,
    hold(on: boolean) {
      calls.push(`hold ${on}`);
      port.held = on;
    },
    setSpeed(speed: number) {
      calls.push(`speed ${speed}`);
      port.speed = speed;
    },
    seek(step: number) {
      calls.push(`seek ${step}`);
      port.at = step;
    },
    watch(id: number) {
      calls.push(`watch ${id}`);
      port.follow = id;
    },
    setEyes(on: boolean) {
      calls.push(`eyes ${on}`);
      port.eyes = on;
    },
    calls,
    set(fields: Partial<SpectatePort>) {
      Object.assign(port, fields);
    },
    ...over,
  };
  return port as SpectatePort & { calls: string[]; set(fields: Partial<SpectatePort>): void };
}

/** The little of a match the bar reads: who a soldier is, the sides, and an input that claims keys. */
function fakeCtx(port: SpectatePort): { ctx: ClientContext; claims: ((e: KeyboardEvent) => boolean)[] } {
  const claims: ((e: KeyboardEvent) => boolean)[] = [];
  const soldiers = new Map(port.players().map((p) => [p.id, p]));
  const ctx = {
    audio: undefined,
    sim: { state: { teams: [{ def: "raiders" }, { def: "taskforce" }] }, soldier: (id: number) => soldiers.get(id) },
    input: {
      pressed: () => false,
      claimKeys: (claim: (e: KeyboardEvent) => boolean) => {
        claims.push(claim);
        return () => void claims.splice(claims.indexOf(claim), 1);
      },
    },
  } as unknown as ClientContext;
  return { ctx, claims };
}

type Counted = Record<string, unknown> & { type: string; stopped: number; prevented: number };
function key(code: string, fields: Record<string, unknown> = {}): Counted {
  const e: Counted = { ...fakeEvent("keydown", { code, ...fields }), stopped: 0, prevented: 0 };
  e.stopImmediatePropagation = () => void e.stopped++;
  e.preventDefault = () => void e.prevented++;
  return e;
}

describe("the bar over a match", () => {
  test("its keys are heard before the game's, and are never also the game's — while no menu is up, and nothing lies over the page", () => {
    const port = fakePort();
    const { ctx, claims } = fakeCtx(port);
    const idle = { pressed: () => false };
    const watch = new ViewerBar(document.body, ctx, port);
    const press = (code: string, fields: Record<string, unknown> = {}): Counted => {
      const e = key(code, fields);
      dom.window.fire(e);
      return e;
    };
    // The match shows: Space holds, E is faster, → skips, 3 follows the third, F lets go, V does nothing for nobody's eyes.
    const space = press("Space");
    expect([space.stopped, space.prevented, claims[0]!(space as unknown as KeyboardEvent)]).toEqual([1, 1, true]);
    for (const code of ["KeyE", "ArrowRight", "Digit3", "KeyF", "KeyV"]) press(code);
    expect(port.calls).toEqual(["hold true", "speed 2", "seek 960", "watch 12", "watch -1"]);
    // A key held repeats only where it should; a key with Ctrl, a key that is not the bar's, go on to whoever listens.
    port.calls.length = 0;
    expect([press("Space", { repeat: true }).stopped, press("ArrowRight", { repeat: true }).stopped, press("KeyE", { ctrlKey: true }).stopped, press("KeyW").stopped, press("Escape").stopped]).toEqual([1, 1, 0, 0, 0]);
    expect(port.calls).toEqual(["seek 1280"]);
    // A menu is up (the HUD says so each frame): the keys are the menu's.
    port.calls.length = 0;
    watch.update(idle, 0.016, false);
    const menu = press("Space");
    expect([menu.stopped, claims[0]!(menu as unknown as KeyboardEvent), port.calls]).toEqual([0, false, []]);
    watch.update(idle, 0.016, true);
    // The console lies over the page: the keys are its own.
    const release = holdNav();
    expect([press("Space").stopped, port.calls]).toEqual([0, []]);
    release();
    expect([press("Space").stopped, port.calls]).toEqual([1, ["hold false"]]);
    // Escape is the pause menu's — unless the list stands open to be closed.
    watch.act({ type: "list" });
    const esc = press("Escape");
    expect([esc.stopped, document.querySelector(".spectate-list")?.hasAttribute("hidden")]).toEqual([1, true]);
    watch.dispose();
    expect([claims.length, press("Space").stopped, document.querySelector(".spectate"), DEBUG_EXT.viewer]).toEqual([0, 0, null, undefined]);
  });

  test("the pointer on the timeline holds the match while it drags, and lets it run again as it lets go", () => {
    const port = fakePort();
    const { ctx } = fakeCtx(port);
    const watch = new ViewerBar(document.body, ctx, port);
    const track = document.querySelector(".spectate-track");
    send(track, "pointerdown", { button: 0, clientX: 320, pointerId: 1 });
    send(track, "pointermove", { clientX: 640 });
    send(track, "pointerup");
    expect(port.calls).toEqual(["hold true", "seek 1600", "seek 3200", "hold false"]);
    // Held by the viewer before: it stays held.
    port.calls.length = 0;
    port.hold(true);
    send(track, "pointerdown", { button: 0, clientX: 960, pointerId: 1 });
    send(track, "pointerup");
    expect(port.calls).toEqual(["hold true", "seek 4800"]);
    // What the pointer is told: the time there, and the kill its tick stands for.
    send(track, "pointermove", { clientX: 640 });
    expect(document.querySelector(".spectate-tip")?.textContent).toBe("0:50 · Viper kills Hawk");
    send(track, "pointermove", { clientX: 128 });
    expect(document.querySelector(".spectate-tip")?.textContent).toBe("0:10");
    watch.dispose();
  });

  test("it prints what is watched each frame: where the head is going, who is followed, that it parted from the recording", () => {
    const port = fakePort();
    const { ctx } = fakeCtx(port);
    const watch = new ViewerBar(document.body, ctx, port);
    const idle = { pressed: () => false };
    const root = document.querySelector<HTMLElement>(".spectate")!;
    expect([text(root, ".spectate-tag"), text(root, ".spectate-now"), text(root, ".spectate-length"), text(root, ".spectate-follow-name"), text(root, ".spectate-fog-value")]).toEqual(["Replay", "0:10", "1:40", "Player", "Player's eyes"]);
    port.set({ seeking: 3200, follow: 11, eyes: false, differsAt: 4288 });
    watch.update(idle, 0.016, true);
    expect([text(root, ".spectate-now"), text(root, ".spectate-follow-name"), text(root, ".spectate-fog-value"), text(root, ".spectate-warn"), root.querySelector(".spectate-track")?.classList.contains("is-seeking")]).toEqual(["0:50", "Viper", "None", "Not as recorded from 1:07", true]);
    // A glance at the list after the keys changed whom is followed, then it goes by itself.
    dom.window.fire(key("ArrowDown"));
    expect([port.calls.at(-1), fake(root.querySelector(".spectate-list")).hidden, [...root.querySelectorAll(".spectate-rows .spectate-row-name")].map((n) => n.textContent)]).toEqual(["watch 12", false, ["Player", "Viper", "Hawk", "Mamba"]]);
    watch.update(idle, GLANCE + 0.1, true);
    expect(fake(root.querySelector(".spectate-list")).hidden).toBe(true);
    // A live match: no timeline to print.
    port.set({ length: null, seeking: null, speeds: [] });
    watch.update(idle, 0.016, true);
    expect([text(root, ".spectate-tag"), fake(root.querySelector(".spectate-track")).hidden]).toEqual(["Live", true]);
    watch.dispose();
  });
});
