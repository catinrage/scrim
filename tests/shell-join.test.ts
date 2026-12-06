/**
 * Join a server, in the main menu (ui/shell/model.ts; docs/plan M8a): its
 * level — two lines to type on, Connect, the addresses remembered —, what is
 * typed checked before anything is asked, and what the page remembers of
 * servers (client/join/recent.ts); the join screen's words
 * (ui/shell/join-screen.ts `joinView`); the kit's text line's keys
 * (ui/kit/input.ts). Pure: no DOM, no socket.
 */
import { afterEach, describe, expect, test } from "bun:test";
import type { LanServerInfo } from "../src/client/desktop-api";
import { NAME_KEY, RECENT_KEY, RECENT_MAX, RecentServers } from "../src/client/join/recent";
import type { SettingStorage } from "../src/client/config/store";
import type { JoinView } from "../src/client/session/session";
import { optionsFromQuery } from "../src/client/url-options";
import { DEFAULT_PORT } from "../src/net/address";
import { inputKey } from "../src/ui/kit/input";
import { menuRequested } from "../src/ui/shell/gate";
import { joinView } from "../src/ui/shell/join-screen";
import { LanServerList } from "../src/ui/shell/lan-view";
import { blurbOf, draftOf, focusOf, initialState, JOIN_HINT, JOIN_ROW, joinName, lanOf, reduce, rowCount, sectionOf, shellData, type ShellAction, type ShellData, type ShellEffect, type ShellState } from "../src/ui/shell/model";
import { withoutSetup } from "../src/ui/shell/setup";
import { ShellView } from "../src/ui/shell/view";
import { rowHtml } from "../src/ui/killfeed";
import { UiEvents, type Listener } from "../src/ui/ui-events";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { addAt, rangeSim } from "./sim-fixtures";

const RECENT = ["ws://192.168.1.20:4477", "ws://scrim.example.org:4500"];
const data: ShellData = shellData(true, undefined, { recent: RECENT, name: "Ada" });
const nav = (action: "up" | "down" | "left" | "right" | "accept" | "back"): ShellAction => ({ type: "nav", action });
const type = (field: "address" | "name" | "password", text: string): ShellAction => ({ type: "type", field, text });

function run(state: ShellState, actions: readonly ShellAction[], d: ShellData = data): { state: ShellState; effects: ShellEffect[] } {
  const effects: ShellEffect[] = [];
  for (const a of actions) {
    const step = reduce(state, a, d);
    state = step.state;
    effects.push(...step.effects);
  }
  return { state, effects };
}
const joins = (effects: readonly ShellEffect[]): ShellEffect[] => effects.filter((e) => e.type === "join");
/** The menu on Join a server. */
const atJoin = (d: ShellData = data): ShellState => {
  const row = d.main.findIndex((e) => e.id === "join");
  return run(initialState(), [{ type: "press", row }], d).state;
};

describe("Join a server, in the menu", () => {
  test("its level: the address line in focus, the name the page remembers, the password, Connect, then the addresses remembered", () => {
    const s = atJoin();
    expect([s.level, focusOf(s), rowCount(s, data)]).toEqual(["join", JOIN_ROW.address, 6]);
    expect(sectionOf(s, data)).toEqual({ mark: "03", title: "Join a server", trail: ["Main"] });
    expect([draftOf(s), joinName(s, data), blurbOf(s, data)]).toEqual([{ address: "", name: null, error: "" }, "Ada", JOIN_HINT]);
    // With nothing remembered: the three lines and Connect.
    expect(rowCount(atJoin(shellData(false)), shellData(false))).toBe(4);
    // Back is the main list, where it was left; in again, what was typed is still on its line.
    const typed = run(s, [type("address", "my-host"), nav("back")]);
    expect([typed.state.level, focusOf(typed.state)]).toEqual(["main", 2]);
    expect(draftOf(run(typed.state, [nav("accept")]).state).address).toBe("my-host");
  });

  test("Connect, or Enter on a line: the address as a socket takes it, under the name typed — or the one remembered", () => {
    const typed = run(atJoin(), [type("address", " my-host:4500 "), nav("accept")]);
    expect(joins(typed.effects)).toEqual([{ type: "join", address: "ws://my-host:4500", name: "Ada" }]);
    expect(typed.effects[0]).toEqual({ type: "sound", sound: "start" });
    // The level stays as it is: a server that does not answer brings the player back to what was typed.
    expect([typed.state.level, draftOf(typed.state).address]).toEqual(["join", " my-host:4500 "]);
    // A bare host: the usual port. Another name: that one. From the Connect row as from a line.
    const named = run(atJoin(), [type("address", "192.168.1.9"), type("name", "Grace"), nav("down"), nav("down"), nav("down"), nav("accept")]);
    expect(focusOf(named.state)).toBe(JOIN_ROW.connect);
    expect(joins(named.effects)).toEqual([{ type: "join", address: `ws://192.168.1.9:${DEFAULT_PORT}`, name: "Grace" }]);
    // A password typed goes with the join (the server asks for it: sv.password); none typed, none is sent.
    const locked = run(atJoin(), [type("address", "my-host"), type("password", "hunter2"), nav("accept")]);
    expect(joins(locked.effects)).toEqual([{ type: "join", address: `ws://my-host:${DEFAULT_PORT}`, name: "Ada", password: "hunter2" }]);
  });

  test("what is no address is said under the lines, and nothing is asked; typing again takes the words away", () => {
    const empty = run(atJoin(), [nav("down"), nav("down"), nav("down"), nav("accept")]);
    expect([joins(empty.effects), empty.effects.at(-1), focusOf(empty.state)]).toEqual([[], { type: "sound", sound: "deny" }, JOIN_ROW.address]);
    expect(blurbOf(empty.state, data)).toBe("Type the server's address first.");
    const bad = run(atJoin(), [type("address", "two words"), nav("accept")]);
    expect(joins(bad.effects)).toEqual([]);
    expect(blurbOf(bad.state, data)).toContain('"two words" is not an address');
    const again = run(bad.state, [type("address", "two")]);
    expect(blurbOf(again.state, data)).toBe(JOIN_HINT);
  });

  test("an address remembered connects at once, by the keyboard or a click, and stands on the line", () => {
    const keys = run(atJoin(), [nav("down"), nav("down"), nav("down"), nav("down"), nav("down"), nav("accept")]);
    expect(joins(keys.effects)).toEqual([{ type: "join", address: RECENT[1]!, name: "Ada" }]);
    expect(draftOf(keys.state).address).toBe("scrim.example.org:4500");
    const click = run(atJoin(), [{ type: "press", row: JOIN_ROW.recent }]);
    expect(joins(click.effects)).toEqual([{ type: "join", address: RECENT[0]!, name: "Ada" }]);
    // A click on a line to type on is the caret's: it takes the focus, and connects nothing.
    const line = run(atJoin(), [type("address", "my-host"), { type: "press", row: JOIN_ROW.name }]);
    expect([joins(line.effects), focusOf(line.state)]).toEqual([[], JOIN_ROW.name]);
    // Left and right step nothing here; what is typed elsewhere than on this level is nothing.
    expect(run(atJoin(), [nav("left"), nav("right")]).effects).toEqual([]);
    expect(run(initialState(), [type("address", "x")])).toEqual({ state: initialState(), effects: [] });
  });
});

describe("what the page remembers of servers", () => {
  function storage(): SettingStorage & { readonly kept: Map<string, string> } {
    const kept = new Map<string, string>();
    return { kept, getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) };
  }

  test("the last few addresses, newest first, each once; the name the player goes by", () => {
    const s = storage();
    const recent = new RecentServers(s);
    expect([recent.list(), recent.name]).toEqual([[], "Player"]);
    for (let i = 1; i <= RECENT_MAX + 2; i++) recent.add(`ws://host-${i}:4477`);
    recent.add("ws://host-5:4477");
    expect(recent.list()).toEqual(["ws://host-5:4477", "ws://host-7:4477", "ws://host-6:4477", "ws://host-4:4477", "ws://host-3:4477"]);
    recent.add("not an address at all");
    expect(recent.list()).toHaveLength(RECENT_MAX);
    recent.name = "  Grace   Hopper  ";
    expect([recent.name, s.kept.get(NAME_KEY)]).toEqual(["Grace Hopper", "Grace Hopper"]);
    recent.name = "";
    expect(recent.name).toBe("Player");
  });

  test("what storage holds is not trusted, and storage may be missing or throw", () => {
    const s = storage();
    s.kept.set(RECENT_KEY, JSON.stringify(["ws://ok:4477", 7, "two words", "ok", null, "ws://ok:4477"]));
    expect(new RecentServers(s).list()).toEqual(["ws://ok:4477"]);
    s.kept.set(RECENT_KEY, "{not json");
    expect(new RecentServers(s).list()).toEqual([]);
    const none = new RecentServers(null);
    none.add("ws://a:1");
    none.name = "x";
    expect([none.list(), none.name]).toEqual([[], "Player"]);
    const broken = new RecentServers({ getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    broken.add("ws://a:1");
    expect([broken.list(), broken.name]).toEqual([[], "Player"]);
  });
});

describe("the page's address", () => {
  test("`?join=ws://host:port` names a match: the page opens on it, not on the menu — and a match started from the menu keeps none of it", () => {
    const params = new URLSearchParams("join=ws://my-host:4500&name=Ada&admin=sesame");
    expect(optionsFromQuery(params).join).toEqual({ address: "ws://my-host:4500", name: "Ada", token: "sesame" });
    expect(optionsFromQuery(new URLSearchParams("join=my-host")).join).toEqual({ address: "my-host" });
    expect([menuRequested(params), menuRequested(new URLSearchParams("")), menuRequested(new URLSearchParams("join=x&menu=1"))]).toEqual([false, true, true]);
    expect(optionsFromQuery(withoutSetup(params)).join).toBeUndefined();
    expect(optionsFromQuery(new URLSearchParams("map=dust-yard")).join).toBeUndefined();
  });
});

describe("the join screen's words", () => {
  const nothing = (): void => {};
  test("connecting: the address, and the way to give up", () => {
    const view: JoinView = { kind: "connecting", address: "my-host:4500", cancel: nothing };
    expect(joinView(view, 0)).toEqual({ note: "Join a server", title: "Connecting", text: "Asking my-host:4500 for its match.", answers: [{ id: "cancel", label: "Cancel" }], focus: 0 });
    expect(joinView(null, 0)).toBeNull();
    expect(joinView({ ...view, message: "Downloading map: doghouse" }, 0)?.text).toBe("Downloading map: doghouse");
  });

  test("failed: what went wrong, why, and the ways on — the menu only where the page has one", () => {
    const failure = { kind: "refused", title: "Server full", message: "The server is full." } as const;
    const full = joinView({ kind: "failed", address: "my-host:4500", failure, retry: nothing, leave: nothing }, 1);
    expect(full).toEqual({ note: "Join a server · my-host:4500", title: "Server full", text: "The server is full.", answers: [{ id: "retry", label: "Try again" }, { id: "leave", label: "Main menu" }], focus: 1, alarm: true });
    const alone = joinView({ kind: "failed", address: "my-host:4500", failure, retry: nothing, leave: null }, 1)!;
    expect([alone.answers.map((a) => a.id), alone.focus]).toEqual([["retry"], 0]);
  });
});

describe("a line to type on", () => {
  test("up, down (Tab too), Enter and Escape are the screen's; every other key is the text's", () => {
    expect([inputKey("Enter"), inputKey("NumpadEnter"), inputKey("Escape"), inputKey("ArrowUp"), inputKey("ArrowDown"), inputKey("Tab"), inputKey("Tab", true)]).toEqual(["accept", "accept", "back", "up", "down", "down", "up"]);
    for (const code of ["KeyW", "KeyA", "KeyS", "KeyD", "KeyE", "KeyQ", "KeyR", "Space", "Backspace", "Delete", "ArrowLeft", "ArrowRight", "Period", "Digit4"]) expect(inputKey(code)).toBeNull();
  });
});

describe("who came into a server's match, and who went", () => {
  /** A match's UI memory with a listener that is on a server elsewhere (`joins`), or in a match of its own. */
  function feedOf(joins: boolean) {
    const sim = rangeSim({ rules: { botsAi: false } });
    const me = addAt(sim, 5.5, 4.5, { name: "Ada" });
    addAt(sim, 9.5, 4.5, { team: 1, name: "Viper", isBot: true });
    const listener: Listener = { localId: me.id, soundPings: false, ear: () => null, canSee: () => true, canSeeSoldier: () => true, ...(joins ? { joins: true } : {}) };
    const ui = new UiEvents(sim, listener);
    const notes = (): string[] => ui.feed.map((r) => `${r.victim} ${r.note ?? "?"}`);
    return { sim, ui, notes };
  }

  test("a player's row that is new, or gone, is a line of the feed — never one's own, never a bot's, never those there from the start", () => {
    const { sim, ui, notes } = feedOf(true);
    ui.update(0.1);
    expect(notes()).toEqual([]);
    const bo = sim.addSoldier({ name: "Bo", team: 1 });
    sim.addSoldier({ name: "Hawk", team: 0, isBot: true });
    ui.update(0.1);
    expect(notes()).toEqual(["Bo joined"]);
    expect(ui.feed[0]).toMatchObject({ victim: "Bo", victimTeam: 1, killer: "", local: false, note: "joined" });
    ui.update(0.1);
    sim.removeSoldier(bo.id);
    ui.update(0.1);
    expect(notes()).toEqual(["Bo joined", "Bo left"]);
    // The row: the name in its team's colour, and the word.
    expect(rowHtml(ui.feed[0]!, () => "#f00")).toBe('<span class="feed-name" style="--team:#f00">Bo</span><span class="feed-note">joined</span>');
    // A restart takes the feed with it and deals the soldiers again: nobody came, nobody went.
    sim.reset();
    ui.update(0.1);
    ui.update(0.1);
    expect(notes()).toEqual([]);
  });

  test("a match of the page's own says none of it: its roster is the player's to change", () => {
    const { sim, ui, notes } = feedOf(false);
    ui.update(0.1);
    const bo = sim.addSoldier({ name: "Bo", team: 1 });
    ui.update(0.1);
    sim.removeSoldier(bo.id);
    ui.update(0.1);
    expect(notes()).toEqual([]);
  });
});

describe("Local Network (LAN) servers on the Join screen", () => {
  const LAN_SERVERS: readonly LanServerInfo[] = [
    {
      id: "192.168.1.50:4477",
      address: "192.168.1.50",
      port: 4477,
      name: "Living Room TDM",
      mode: "tdm",
      map: "dust-yard",
      players: 3,
      maxPlayers: 10,
      version: "0.3.0",
      passworded: false,
    },
    {
      id: "192.168.1.61:4500",
      address: "192.168.1.61",
      port: 4500,
      name: "Locked Strike",
      mode: "strike",
      map: "dust-strike",
      players: 6,
      maxPlayers: 10,
      version: "0.3.0",
      passworded: true,
    },
  ];

  let dom: FakeDom | null = null;
  afterEach(() => {
    dom?.restore();
    dom = null;
  });

  test("model appends LAN servers after recent servers and connects immediately on click or Enter", () => {
    const withLan: ShellData = { ...data, canLan: true, lan: LAN_SERVERS };
    const s = atJoin(withLan);
    expect(lanOf(withLan)).toHaveLength(2);
    // 4 base rows + 2 recent + 2 LAN = 8 rows.
    expect(rowCount(s, withLan)).toBe(8);
    // One-click press on the first LAN server row joins it directly.
    const firstLanRow = JOIN_ROW.recent + RECENT.length;
    const clicked = run(s, [{ type: "press", row: firstLanRow }], withLan);
    expect(joins(clicked.effects)).toEqual([{ type: "join", address: "ws://192.168.1.50:4477", name: "Ada" }]);
    expect(draftOf(clicked.state).address).toBe("192.168.1.50:4477");
    // Second LAN server with password typed passes password through.
    const second = run(s, [type("password", "lanpw"), { type: "press", row: firstLanRow + 1 }], withLan);
    expect(joins(second.effects)).toEqual([{ type: "join", address: "ws://192.168.1.61:4500", name: "Ada", password: "lanpw" }]);
  });

  test("LAN section renders server info, supports click-to-join, and stays hidden in browser builds", () => {
    dom = installFakeDom();
    const pressed: number[] = [];
    const list = new LanServerList({ point: () => {}, press: (i) => pressed.push(i) });

    // Browser build (`available = false`): section hidden.
    list.render(false, LAN_SERVERS);
    expect((list.root as unknown as FakeElement).hidden).toBe(true);

    // Desktop build with no servers yet: section visible with searching message.
    list.render(true, []);
    expect((list.root as unknown as FakeElement).hidden).toBe(false);
    expect(list.count).toBe(0);
    expect((list.root.querySelector(".shell-lan-empty") as unknown as FakeElement).hidden).toBe(false);

    // Discovered servers render name, mode, map, players/max, address, lock indicator, and one-click Join.
    list.render(true, LAN_SERVERS);
    expect(list.count).toBe(2);
    expect((list.root.querySelector(".shell-lan-empty") as unknown as FakeElement).hidden).toBe(true);
    const rows = list.root.querySelectorAll(".shell-lan-row") as unknown as FakeElement[];
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("Living Room TDM");
    expect(rows[0]!.textContent).toContain("3/10");
    expect(rows[0]!.textContent).toContain("Team Deathmatch");
    expect(rows[0]!.textContent).toContain("Dust Yard");
    expect(rows[0]!.textContent).toContain("192.168.1.50:4477");
    expect(rows[0]!.textContent).toContain("Join");
    expect(rows[0]!.textContent).not.toContain("Locked");
    expect(rows[1]!.textContent).toContain("Locked Strike");
    expect(rows[1]!.textContent).toContain("Locked");
    expect(rows[1]!.textContent).toContain("6/10");
    expect(rows[1]!.textContent).toContain("192.168.1.61:4500");

    // Clicking a discovered server triggers press with its index.
    rows[1]!.dispatchEvent(fakeEvent("click", { target: rows[1] }));
    expect(pressed).toEqual([1]);

    // End-to-end ShellView wiring: clicking the LAN row dispatches a press action for row JOIN_ROW.recent + recents.length + index.
    const parent = dom.document.createElement("div") as unknown as HTMLElement;
    const actions: ShellAction[] = [];
    const withLan: ShellData = { ...data, canLan: true, lan: LAN_SERVERS };
    const view = new ShellView(parent, withLan, { logo: null, version: "Scrim 0.3.0 · Desktop" }, { act: (a) => actions.push(a), back: () => {} });
    view.render(atJoin(withLan));
    const viewLanRows = view.root.querySelectorAll(".shell-lan-row") as unknown as FakeElement[];
    expect(viewLanRows).toHaveLength(2);
    viewLanRows[0]!.dispatchEvent(fakeEvent("click", { target: viewLanRows[0] }));
    expect(actions).toContainEqual({ type: "press", row: JOIN_ROW.recent + RECENT.length });

    // Update badge in footer shows when setUpdate is given a notice.
    const badge = view.root.querySelector(".shell-update") as unknown as FakeElement;
    expect(badge.hidden).toBe(true);
    view.setUpdate({ version: "0.4.0", url: "https://github.com/catinrage/scrim/releases/tag/v0.4.0" });
    expect(badge.hidden).toBe(false);
    expect(badge.textContent).toBe("v0.4.0 available");
    view.dispose();
  });
});
