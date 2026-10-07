/**
 * The Replays page (src/ui/replays; docs/plan D23): its model — pure — says
 * what every input does to the list of tapes; its view prints a state on the
 * fake DOM and reports the pointer; its screen asks the player's store
 * (client/replays/store.ts, here over memory, with real replay files) and
 * says what came of it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { WatchedTape } from "../src/client/replay-driver";
import { MemoryTapes, ReplayStore, type TapeFiles } from "../src/client/replays/store";
import { headerOf } from "../src/replay/header";
import type { NavAction } from "../src/ui/kit/nav";
import { UiSounds } from "../src/ui/kit/sounds";
import { actLabel, actsOf, dateText, EMPTY, helpOf, initialReplays, modalView, playersText, reduce, rowCount, sizeText, tapeRow, type ListedTape, type ReplaysAction, type ReplaysData, type ReplaysEffect, type ReplaysState } from "../src/ui/replays/model";
import { ReplaysScreen } from "../src/ui/replays/screen";
import { ReplaysView } from "../src/ui/replays/view";
import { settled } from "./console-fixtures";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { tapeFile } from "./replay-fixtures";

const APP: ReplaysData = { reveal: true, export: false, import: true, fleeting: false, bound: 20 };
const WEB: ReplaysData = { reveal: false, export: true, import: true, fleeting: false, bound: 20 };
const nav = (action: NavAction): ReplaysAction => ({ type: "nav", action });

/** A tape file's bytes, its header what the list is made of. */
const FIRST = await tapeFile(0);

/** A tape as a store lists it, made of a header alone. */
function tape(minute: number, more: Partial<ListedTape["header"]> = {}, problem: string | null = null): ListedTape {
  const head = headerOf(new TextDecoder().decode(FIRST).split("\n")[0]!)!;
  const date = `2026-10-02T20:${String(minute).padStart(2, "0")}:00Z`;
  return { name: `20261002-20${String(minute).padStart(2, "0")}00-tdm-dust-yard.scrim-replay`, size: 836 * 1024, header: { ...head, date, ...more }, problem };
}

const THREE = [tape(30), tape(20, { kept: true }), tape(10)];
const listed = (tapes: readonly ListedTape[] = THREE, data = APP): ReplaysState => reduce(initialReplays(), { type: "listed", tapes }, data).state;

function run(state: ReplaysState, actions: readonly ReplaysAction[], data = APP): { state: ReplaysState; effects: ReplaysEffect[] } {
  const effects: ReplaysEffect[] = [];
  for (const action of actions) {
    const step = reduce(state, action, data);
    state = step.state;
    effects.push(...step.effects);
  }
  return { state, effects };
}
const asked = (effects: readonly ReplaysEffect[]): ReplaysEffect[] => effects.filter((e) => e.type !== "sound");

describe("the Replays page's model", () => {
  test("it opens on the newest tape, with Watch in focus; up and down walk the tapes and the way to bring one in, round", async () => {
    const s = listed();
    expect([s.focus, s.act, rowCount(s, APP), rowCount(s, { ...APP, import: false })]).toEqual([0, 0, 4, 3]);
    expect(run(s, [nav("down"), nav("down")]).state.focus).toBe(2);
    expect(run(s, [nav("up")]).state.focus).toBe(3);
    expect(run(s, [nav("up"), nav("down")]).state.focus).toBe(0);
    // Another row: Watch is in focus again, and what was said of the last one is no longer.
    const moved = run({ ...s, act: 2, said: { text: "x", alarm: false } }, [nav("down")]).state;
    expect([moved.act, moved.said]).toEqual([0, null]);
  });

  test("a tape's actions: watch, keep or release, its file shown or exported, delete — left and right walk them, accept does the one in focus", async () => {
    const s = listed();
    expect(actsOf(THREE[0]!, APP).map((a) => actLabel(a, THREE[0]!, APP))).toEqual(["Watch", "Keep", "Show file", "Delete"]);
    expect(actsOf(THREE[1]!, WEB).map((a) => actLabel(a, THREE[1]!, WEB))).toEqual(["Watch", "Release", "Export", "Delete"]);
    expect(actsOf(THREE[0]!, { ...APP, reveal: false })).toEqual(["watch", "keep", "delete"]);
    const name = THREE[0]!.name;
    expect(asked(run(s, [nav("accept")]).effects)).toEqual([{ type: "watch", name }]);
    expect(asked(run(s, [nav("right"), nav("accept")]).effects)).toEqual([{ type: "keep", name, kept: true }]);
    expect(asked(run(s, [nav("down"), nav("right"), nav("accept")]).effects)).toEqual([{ type: "keep", name: THREE[1]!.name, kept: false }]);
    expect(asked(run(s, [nav("right"), nav("right"), nav("accept")]).effects)).toEqual([{ type: "reveal", name }]);
    expect(asked(run(s, [nav("right"), nav("right"), nav("accept")], WEB).effects)).toEqual([{ type: "export", name }]);
    // No further than there are.
    expect(run(s, [nav("left")]).effects).toEqual([{ type: "sound", sound: "deny" }]);
    expect(run(s, [nav("right"), nav("right"), nav("right"), nav("right")]).state.act).toBe(3);
    // The way to bring one in.
    expect(asked(run(s, [nav("up"), nav("accept")]).effects)).toEqual([{ type: "import" }]);
    // While the store is asked something, nothing else is.
    const busy = run(s, [nav("accept")]).state;
    expect([busy.busy, run(busy, [nav("accept")]).effects]).toEqual([true, [{ type: "sound", sound: "deny" }]]);
    expect(run(busy, [{ type: "said", text: "" }]).state.busy).toBe(false);
  });

  test("delete asks first, the focus on keeping it; only Delete deletes", async () => {
    const s = listed();
    const name = THREE[0]!.name;
    for (const how of [[nav("clear")], [nav("right"), nav("right"), nav("right"), nav("accept")]]) {
      const asking = run(s, how);
      expect([asking.state.modal, asked(asking.effects)]).toEqual([{ name, focus: 1 }, []]);
    }
    const asking = run(s, [nav("clear")]).state;
    expect(modalView(asking, 0)).toEqual({
      note: "Replays",
      title: "Delete this replay?",
      text: "Team Deathmatch — Dust Yard, 2 Oct 2026 · 20:30. Its file is removed for good.",
      answers: [
        { id: "confirm", label: "Delete" },
        { id: "cancel", label: "Keep it" },
      ],
      focus: 1,
      alarm: true,
    });
    // Enter on what is in focus, Escape: it is kept.
    for (const action of [nav("accept"), nav("back")]) {
      const kept = run(asking, [action]);
      expect([kept.state.modal, asked(kept.effects)]).toEqual([null, []]);
    }
    const gone = run(asking, [nav("left"), nav("accept")]);
    expect([gone.state.modal, gone.state.busy, asked(gone.effects)]).toEqual([null, true, [{ type: "remove", name }]]);
    expect(asked(run(asking, [{ type: "answer-press", answer: 0 }]).effects)).toEqual([{ type: "remove", name }]);
    expect(run(asking, [{ type: "answer-point", answer: 0 }]).state.modal?.focus).toBe(0);
    // While it asks, the list behind it takes nothing.
    expect(run(asking, [{ type: "press", row: 1 }]).state).toBe(asking);
    expect(modalView(s)).toBeNull();
  });

  test("the pointer: over a row it takes the focus, over one of its actions that one; a click watches, or does the action clicked", async () => {
    const s = listed();
    expect(run(s, [{ type: "point", row: 2 }]).state.focus).toBe(2);
    expect(run(s, [{ type: "point", row: 0, act: 2 }]).state.act).toBe(2);
    // (Still over the row, off its actions: the action walked to stays.)
    expect(run(s, [{ type: "point", row: 0, act: 2 }, { type: "point", row: 0 }]).state.act).toBe(2);
    expect(run(s, [{ type: "point", row: 0 }]).effects).toEqual([]);
    expect(asked(run(s, [{ type: "press", row: 1 }]).effects)).toEqual([{ type: "watch", name: THREE[1]!.name }]);
    expect(asked(run(s, [{ type: "press", row: 2, act: 1 }]).effects)).toEqual([{ type: "keep", name: THREE[2]!.name, kept: true }]);
    expect(run(s, [{ type: "press", row: 2, act: 3 }]).state.modal).toEqual({ name: THREE[2]!.name, focus: 1 });
    expect(asked(run(s, [{ type: "press", row: 3 }]).effects)).toEqual([{ type: "import" }]);
    for (const row of [-1, 4, 1.5]) expect(run(s, [{ type: "press", row }]).state).toBe(s);
    expect(asked(run(s, [nav("back")]).effects)).toEqual([{ type: "close" }]);
  });

  test("the list read again: the tape in focus keeps it wherever it stands now, one that is gone leaves the focus on its place, one brought in takes it", async () => {
    const s = run(listed(), [nav("down"), nav("right")]).state;
    const more = reduce(s, { type: "listed", tapes: [tape(40), ...THREE] }, APP).state;
    expect([more.focus, more.act]).toEqual([2, 1]);
    const fewer = reduce(s, { type: "listed", tapes: [THREE[0]!, THREE[2]!] }, APP).state;
    expect([fewer.focus, fewer.tapes?.[fewer.focus]?.name]).toEqual([1, THREE[2]!.name]);
    const none = reduce(s, { type: "listed", tapes: [] }, APP).state;
    expect([none.focus, none.act, rowCount(none, APP)]).toEqual([0, 0, 1]);
    // (Brought in from the way to bring one in, after the last row.)
    const brought = reduce(run(listed(), [nav("up")]).state, { type: "listed", tapes: [tape(40), ...THREE], at: tape(40).name }, APP).state;
    expect([brought.focus, brought.act]).toEqual([0, 0]);
  });

  test("a tape another build's content made is listed and cannot be watched here; its row says why", async () => {
    const foreign = tape(50, {}, "Another build's content made this replay (1.2.0).");
    const s = listed([foreign, ...THREE]);
    expect(actsOf(foreign, APP)).toEqual(["keep", "file", "delete"]);
    expect(asked(run(s, [nav("accept")]).effects)).toEqual([{ type: "keep", name: foreign.name, kept: true }]);
    expect(helpOf(s, APP)).toEqual({ text: "Another build's content made this replay (1.2.0). It would not play as it was recorded.", alarm: true });
  });

  test("a tape as print: what was played and where, how it ended, when, how long, who, how large", async () => {
    const players = [
      { id: 0, name: "Komeil", team: 0, bot: false },
      { id: 1, name: "Viper", team: 1, bot: true },
      { id: 2, name: "Hawk", team: 0, bot: true },
    ];
    expect(tapeRow(tape(13, { players, steps: 64 * 252, result: "Task Force won", kept: true }), 0)).toEqual({
      title: "Team Deathmatch — Dust Yard",
      result: "Task Force won",
      facts: ["2 Oct 2026 · 20:13", "4:12", "Komeil and 2 bots", "836 KB"],
      kept: true,
      problem: "",
    });
    // In the reader's own time: half past three ahead of UTC is the next day.
    expect([dateText("2026-10-02T20:45:00Z", 210), dateText("2026-12-31T23:59:59Z", 60), dateText("2026-01-01T00:00:00Z", -60), dateText("nonsense")]).toEqual(["3 Oct 2026 · 00:15", "1 Jan 2027 · 00:59", "31 Dec 2025 · 23:00", ""]);
    const human = (name: string): (typeof players)[number] => ({ id: 0, name, team: 0, bot: false });
    expect([playersText([]), playersText(players.slice(1)), playersText([human("A"), human("B")]), playersText([human("A"), human("B"), human("C"), human("D"), human("E"), players[1]!])]).toEqual(["Nobody", "2 bots", "A, B", "A, B, C, 2 more and 1 bot"]);
    expect([sizeText(512), sizeText(836 * 1024), sizeText(1.25 * 1048576)]).toEqual(["512 B", "836 KB", "1.3 MB"]);
  });

  test("the line under the list: what was last said, else how tapes are kept on this page", async () => {
    const s = listed();
    expect(helpOf(initialReplays(), APP).text).toBe("Reading the replays…");
    expect(helpOf(s, APP).text).toBe("The last 20 matches are kept by themselves (Settings › Game); a replay you Keep stays until you delete it.");
    expect(helpOf(s, { ...APP, bound: 0 }).text).toContain("No replays are kept by themselves");
    expect(helpOf(s, { ...WEB, fleeting: true }).text).toContain("replays last until the page is closed");
    expect([helpOf(run(s, [nav("up")]).state, APP).text, helpOf(run(s, [nav("up")]).state, WEB).text]).toEqual(["Pick a replay file: a copy of it is kept here.", "Pick a replay file from this device."]);
    const said = reduce(s, { type: "said", text: "This file is cut short.", alarm: true }, APP);
    expect([helpOf(said.state, APP), said.effects]).toEqual([{ text: "This file is cut short.", alarm: true }, [{ type: "sound", sound: "deny" }]]);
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
const texts = (root: ParentNode, selector: string): string[] => [...root.querySelectorAll(selector)].map((n) => n.textContent ?? "");

describe("the Replays page's view", () => {
  test("prints the tapes, the one in focus with what can be done with it, and reports the pointer", async () => {
    const got: ReplaysAction[] = [];
    let back = 0;
    const view = new ReplaysView(document.body, APP, { back: "Main", mark: "§ 04" }, { act: (a) => got.push(a), back: () => void back++ });
    const s = run(listed(), [nav("down"), nav("right")]).state;
    view.show(true);
    view.render(s);
    const root = view.root;
    expect([view.shown, root.classList.contains("is-still"), texts(root, ".settings-head .k-label"), root.querySelector(".settings-back")?.getAttribute("aria-label")]).toEqual([true, true, ["§ 04", "Replays"], "Back to Main"]);
    expect(texts(root, ".replays-count")).toEqual(["3 replays · 1 kept by hand · newest first"]);
    expect(texts(root, ".replays-index")).toEqual(["01", "02", "03"]);
    expect(texts(root, ".replays-title")).toEqual(["Team Deathmatch — Dust Yard", "Team Deathmatch — Dust Yard", "Team Deathmatch — Dust Yard"]);
    expect(texts(root, ".replays-result")).toEqual(["Raiders won", "Raiders won", "Raiders won"]);
    const rows = [...root.querySelectorAll(".replays-row")];
    expect(rows.map((r) => [r.classList.contains("is-focus"), r.querySelector(".replays-kept") !== null, r.getAttribute("aria-selected")])).toEqual([
      [false, false, "false"],
      [true, true, "true"],
      [false, false, "false"],
    ]);
    // The kept tape's second action is Release, and it is the one in focus.
    expect([texts(rows[1]!, ".replays-act"), texts(rows[1]!, ".replays-act.is-focus"), texts(rows[0]!, ".replays-act")]).toEqual([["Watch", "Release", "Show file", "Delete"], ["Release"], ["Watch", "Keep", "Show file", "Delete"]]);
    expect([fake(root.querySelector(".replays-empty")).hidden, fake(root.querySelector(".replays-import")).hidden, texts(root, ".settings-help")[0]]).toEqual([true, false, "The last 20 matches are kept by themselves (Settings › Game); a replay you Keep stays until you delete it."]);
    // The pointer: over a row, over one of its actions, a click on each, the way to bring one in, the way back.
    send(rows[2]!.querySelector(".replays-title"), "pointermove");
    send(rows[2]!.querySelectorAll(".replays-act")[3]!, "pointermove");
    send(rows[0]!.querySelector(".replays-title"), "click");
    send(rows[0]!.querySelectorAll(".replays-act")[1]!, "click");
    send(root.querySelector(".replays-import"), "click");
    send(root.querySelector(".settings-back"), "click");
    expect([got, back]).toEqual([[{ type: "point", row: 2 }, { type: "point", row: 2, act: 3 }, { type: "press", row: 0 }, { type: "press", row: 0, act: 1 }, { type: "press", row: 3 }], 1]);
    // The keys at the foot, for what is in focus.
    expect(texts(root, ".settings-hints .k-label")).toEqual(["Select", "Action", "Release", "Delete", "Back"]);
    view.render(run(s, [nav("clear")]).state);
    expect([root.classList.contains("is-asking"), texts(root, ".k-modal-title"), texts(root, ".k-plate"), texts(root, ".k-plate.is-focus"), texts(root, ".settings-hints .k-label")]).toEqual([true, ["Delete this replay?"], ["Delete", "Keep it"], ["Keep it"], ["Select", "Confirm", "Cancel"]]);
    view.hide();
    expect(view.shown).toBe(false);
    view.dispose();
    expect(document.querySelector(".replays")).toBeNull();
  });

  test("with no tapes it says how replays come to be; before the store has answered it says nothing of them", async () => {
    const view = new ReplaysView(document.body, { ...WEB, import: false }, { back: "Main", mark: "§ 03" }, { act: () => {}, back: () => {} });
    view.show(true);
    view.render(initialReplays());
    const root = view.root;
    expect([fake(root.querySelector(".replays-empty")).hidden, texts(root, ".replays-count"), texts(root, ".settings-help")]).toEqual([true, [""], ["Reading the replays…"]]);
    view.render(listed([], { ...WEB, import: false }));
    expect([fake(root.querySelector(".replays-empty")).hidden, texts(root, ".replays-empty-title"), texts(root, ".replays-empty-text"), texts(root, ".replays-count"), fake(root.querySelector(".replays-import")).hidden, texts(root, ".settings-hints .k-label")]).toEqual([false, [EMPTY.title], [EMPTY.text], ["None kept"], true, ["Back"]]);
    view.dispose();
  });
});

// ------------------------------------------------------------------ screen

interface Opened {
  screen: ReplaysScreen;
  store: ReplayStore;
  files: MemoryTapes;
  watched: WatchedTape[];
  closed: { n: number };
  state(): { open: boolean; tapes: string[] | null; focus: number; act: number; asking: boolean; busy: boolean; said: string };
}

/** The page over a store in memory that holds `minutes`' tapes (`back`: the store's own back, a test's). */
async function opened(minutes: readonly number[], more: { files?: TapeFiles; upload?: () => Promise<Uint8Array | null>; takes?: boolean } = {}): Promise<Opened> {
  const files = new MemoryTapes(false);
  const store = new ReplayStore(more.files ?? files, { bound: () => 20, ...(more.upload ? { upload: more.upload } : {}) });
  for (const minute of minutes) await store.save((await tapeFile(minute)), false);
  const watched: WatchedTape[] = [];
  const closed = { n: 0 };
  const screen = new ReplaysScreen(document.body, {
    store,
    sounds: new UiSounds(() => null),
    back: "Main",
    mark: "§ 04",
    still: true,
    close: () => {
      closed.n++;
      screen.hide();
    },
    watch: (t) => {
      watched.push(t);
      return more.takes !== false;
    },
  });
  screen.show();
  await settled();
  const state = (): ReturnType<Opened["state"]> => {
    const root = document.querySelector<HTMLElement>(".replays")!;
    return {
      open: screen.open,
      tapes: root.querySelector(".replays-row") || !fake(root.querySelector(".replays-empty")).hidden ? texts(root, ".replays-row").map((_, i) => root.querySelectorAll<HTMLElement>(".replays-row")[i]!.dataset.name ?? "") : null,
      focus: [...root.querySelectorAll(".replays-row")].findIndex((r) => r.classList.contains("is-focus")),
      act: [...root.querySelectorAll(".replays-row.is-focus .replays-act")].findIndex((a) => a.classList.contains("is-focus")),
      asking: root.classList.contains("is-asking"),
      busy: root.classList.contains("is-busy"),
      said: root.querySelector(".settings-help")?.textContent ?? "",
    };
  };
  return { screen, store, files, watched, closed, state };
}

describe("the Replays page over the player's store", () => {
  test("lists what the store keeps, newest first; Enter opens the tape in focus and hands it to be watched", async () => {
    const p = await opened([10, 30, 20]);
    expect(p.state()).toMatchObject({ open: true, tapes: ["20261002-203000-tdm-dust-yard.scrim-replay", "20261002-202000-tdm-dust-yard.scrim-replay", "20261002-201000-tdm-dust-yard.scrim-replay"], focus: 0, act: 0, busy: false });
    p.screen.act("down");
    p.screen.act("accept");
    expect(p.state().busy).toBe(true);
    await settled();
    expect(p.watched.map((t) => [t.name, t.replay.steps, t.header?.date])).toEqual([["20261002-202000-tdm-dust-yard.scrim-replay", 64, "2026-10-02T20:20:00Z"]]);
    // (The session takes it from there: the page waits as it is.)
    expect(p.state().busy).toBe(true);
    p.screen.dispose();
    expect(document.querySelector(".replays")).toBeNull();
  });

  test("a tape that cannot be watched now, or is gone, says so and the page goes on", async () => {
    const p = await opened([10, 20], { takes: false });
    p.screen.act("accept");
    await settled();
    expect(p.state()).toMatchObject({ busy: false, said: "It cannot be played right now." });
    await p.files.remove("20261002-201000-tdm-dust-yard.scrim-replay");
    p.screen.act("down");
    p.screen.act("accept");
    await settled();
    expect(p.state()).toMatchObject({ busy: false, said: "This replay is no longer there." });
    p.screen.dispose();
  });

  test("Keep keeps a tape by hand and Release lets it go again; Delete, once asked, removes its file", async () => {
    const p = await opened([10, 20]);
    p.screen.act("right");
    p.screen.act("accept");
    await settled();
    expect([(await p.store.list()).map((e) => e.header.kept), p.state().said, p.state().focus]).toEqual([[true, false], "Team Deathmatch — Dust Yard is kept until you delete it.", 0]);
    expect(texts(document, ".replays-row.is-focus .replays-act")).toEqual(["Watch", "Release", "Delete"]);
    p.screen.act("accept");
    await settled();
    expect([(await p.store.list()).map((e) => e.header.kept), p.state().said]).toEqual([[false, false], "Team Deathmatch — Dust Yard is one of those kept by themselves again."]);
    p.screen.act("clear");
    expect(p.state().asking).toBe(true);
    p.screen.act("accept");
    expect([p.state().asking, p.files.names.length]).toEqual([false, 2]);
    p.screen.act("clear");
    p.screen.act("left");
    p.screen.act("accept");
    await settled();
    expect([p.files.names, p.state().tapes, p.state().busy]).toEqual([["20261002-201000-tdm-dust-yard.scrim-replay"], ["20261002-201000-tdm-dust-yard.scrim-replay"], false]);
    // Escape closes the page.
    p.screen.act("back");
    expect([p.closed.n, p.screen.open]).toEqual([1, false]);
    p.screen.dispose();
  });

  test("a file brought in is kept by hand and takes the focus; one that is no replay is refused with its sentence; none picked, nothing is said", async () => {
    let next: Uint8Array | null = (await tapeFile(45, { result: "Task Force won" }));
    const p = await opened([10], { upload: async () => next });
    p.screen.act("down");
    p.screen.act("accept");
    await settled();
    expect(p.state()).toMatchObject({ tapes: ["20261002-204500-tdm-dust-yard.scrim-replay", "20261002-201000-tdm-dust-yard.scrim-replay"], focus: 0, busy: false, said: "Imported: Team Deathmatch — Dust Yard." });
    expect((await p.store.list())[0]!.header.kept).toBe(true);
    next = new TextEncoder().encode("not a replay at all");
    p.screen.act("up");
    p.screen.act("accept");
    await settled();
    expect([p.state().busy, p.state().said !== "" && !p.state().said.startsWith("Imported"), document.querySelector(".settings-help")?.classList.contains("is-alarm"), p.files.names.length]).toEqual([false, true, true, 2]);
    next = null;
    p.screen.act("accept");
    await settled();
    expect(p.state()).toMatchObject({ busy: false });
    p.screen.dispose();
  });

  test("an answer that comes for a page since taken away says nothing; shown again, it reads the store afresh", async () => {
    const p = await opened([10]);
    p.screen.act("accept");
    p.screen.hide();
    await settled();
    expect([p.watched.length, p.screen.open]).toEqual([0, false]);
    await p.store.save((await tapeFile(50)), false);
    p.screen.show();
    await settled();
    expect(p.state()).toMatchObject({ open: true, tapes: ["20261002-205000-tdm-dust-yard.scrim-replay", "20261002-201000-tdm-dust-yard.scrim-replay"], busy: false, focus: 0 });
    p.screen.dispose();
  });
});
