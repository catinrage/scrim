/**
 * Host a game, in the main menu (docs/plan D2, M9; ui/shell/host.ts and the
 * menu's model that runs it), and the addresses to give in a hosted game's
 * pause menu (ui/pause/hosting.ts, ui/pause/model.ts): pure models, and the
 * views printed on the fake DOM. No app, no server.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { rulesOf } from "../src/sim/match-rules";
import { cleanHostSetup, HOST_PORT } from "../src/client/desktop-api";
import { giveAddresses } from "../src/client/join/host";
import { initialPause, pauseEntries, reducePause, type PauseAction, type PauseEffect, type PauseState } from "../src/ui/pause/model";
import { internetNote } from "../src/ui/pause/hosting";
import { PauseView } from "../src/ui/pause/view";
import { adjustHost, defaultHost, HOST_NOTES, HOST_PLAYERS, hostGames, hostName, hostSeats, hostSetup, PORT_ERROR, typePort } from "../src/ui/shell/host";
import { focusOf, hostGameOf, hostRowsOf, initialState, JOIN_HOST_HELP, joinHelp, mainEntries, reduce, rowCount, sectionOf, shellData, type ShellAction, type ShellData, type ShellEffect, type ShellState } from "../src/ui/shell/model";
import { menuGames } from "../src/ui/shell/games";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";

const data: ShellData = shellData(true, undefined, { recent: [], name: "Ada" }, true);
const nav = (action: "up" | "down" | "left" | "right" | "accept" | "back"): ShellAction => ({ type: "nav", action });

function run(state: ShellState, actions: readonly ShellAction[], d: ShellData = data): { state: ShellState; effects: ShellEffect[] } {
  const effects: ShellEffect[] = [];
  for (const a of actions) {
    const step = reduce(state, a, d);
    state = step.state;
    effects.push(...step.effects);
  }
  return { state, effects };
}
/** The menu on the list of games that can be hosted, and on the setup of Team Deathmatch to host. */
const atHosts = (): ShellState => run(initialState(), [{ type: "press", row: data.main.findIndex((e) => e.id === "host") }]).state;
const atHost = (): ShellState => run(atHosts(), [nav("down"), nav("accept")]).state;
const TDM = menuGames().find((g) => g.id === "tdm")!;

describe("Host a game, in the menu", () => {
  test("it is offered only where the page can host: inside the desktop app, beside Join a server", () => {
    expect(data.main.map((e) => e.id)).toEqual(["play", "tutorial", "join", "host", "settings", "quit"]);
    expect(mainEntries(true).map((e) => e.id)).toEqual(["play", "tutorial", "join", "settings", "quit"]);
    expect(shellData(false).main.map((e) => e.id)).toEqual(["play", "tutorial", "join", "settings"]);
    // A browser's page says how a server is started by hand instead; a page that can host needs no telling.
    expect([joinHelp(shellData(false)), joinHelp(data)]).toEqual([JOIN_HOST_HELP, ""]);
    expect(JOIN_HOST_HELP).toContain("scrim-server");
  });

  test("the games that can be played over a link — a heist is not one of them yet", () => {
    expect(hostGames(menuGames()).map((g) => g.id)).toEqual(["sandbox", "tdm", "dm", "elimination", "strike", "beacon", "nightfall", "ctf", "deadwatch", "wildcard", "shardfall", "battle-royale"]);
    expect(menuGames().find((g) => g.id === "heist")!.link).toBe(false);
    const s = atHosts();
    // Modes tab is open first (7 core modes); Scenarios & Custom tabs hold the rest.
    expect([s.level, rowCount(s, data), sectionOf(s, data)]).toEqual(["hosts", 7, { mark: "04", title: "Host a game", trail: ["Main"] }]);
  });

  test("Strike: its forms first — the match, the short one, practice —, then Dust Strike and five seats a side; each form hosted as itself", () => {
    const strike = run(atHosts(), [nav("down"), nav("down"), nav("down"), nav("down"), nav("accept")]).state;
    expect(hostGameOf(strike, data)?.id).toBe("strike");
    const rows = hostRowsOf(strike, data);
    expect(rows.map((r) => `${r.field}=${r.value}`)).toEqual(["variant=Competitive · first to 13", "map=Dust Strike", "bots:0=5 seats", "bots:1=5 seats", "difficulty=Normal", "hour=18:00 · Golden hour", "weather=Clear", "players=8", "upnp=On", `rules=${rulesOf("strike", true).length} rules`]);
    // Its own map and its forms step as Play's do; Host asks for the form's own mode and limits.
    const hosted = (s: ShellState) => (run(s, [{ type: "point", row: hostRowsOf(s, data).length + 1 }, nav("accept")]).effects.find((e) => e.type === "host") as Extract<ShellEffect, { type: "host" }>).setup;
    expect(hosted(strike)).toEqual({ mode: "strike", map: "dust-strike", bots: [5, 5], difficulty: "normal", hour: 18, weather: "clear", maxPlayers: 8, port: 4477, name: "Ada's game", upnp: true });
    const short = run(strike, [{ type: "step", row: 0, dir: 1 }]).state;
    expect(hostRowsOf(short, data)[0]!.value).toBe("Short · first to 7");
    expect(hosted(short)).toMatchObject({ mode: "strike", limit: 7 });
    const practice = run(short, [{ type: "step", row: 0, dir: 1 }]).state;
    expect(hosted(practice)).toMatchObject({ mode: "strike-practice", bots: [5, 5] });
    expect(hosted(practice).limit).toBeUndefined();
    // Another of the maps that suit it, the yard among them.
    const yard = (s: ShellState): ShellState => (hosted(s).map === "dust-yard" ? s : yard(run(s, [{ type: "step", row: 1, dir: 1 }]).state));
    const there = yard(strike);
    expect([hostRowsOf(there, data)[1]!.value, hosted(there).map]).toEqual(["Dust Yard", "dust-yard"]);
    // What the app's own check takes: the form's limits too — none past their ranges.
    for (const s of [strike, short, practice, there]) expect(cleanHostSetup(hosted(s))).toEqual(hosted(s));
    expect(cleanHostSetup({ ...hosted(short), limit: 7.5 })).toBeNull();
    expect(cleanHostSetup({ ...hosted(short), minutes: -1 })).toBeNull();
    expect(cleanHostSetup({ ...hosted(short), minutes: 7.5 })).toEqual({ ...hosted(short), minutes: 7.5 });
  });

  test("a game picked: Play's own rows as seats, the most players, the port's line — and Host in focus", () => {
    const s = atHost();
    expect([s.level, hostGameOf(s, data)?.id, sectionOf(s, data)]).toEqual(["host", "tdm", { mark: "04", title: "Host · Team Deathmatch", trail: ["Main", "Host a game"] }]);
    // (Play opens it with two bots on the player's side: hosted, that side has three seats — the host's own among them.)
    expect([TDM.bots, hostSeats(TDM), s.host]).toEqual([[2, 3], [3, 3], { ...defaultHost(TDM, data.baseline) }]);
    expect(s.host).toMatchObject({ players: HOST_PLAYERS, port: String(HOST_PORT), error: "" });
    const rows = hostRowsOf(s, data);
    expect(rows.map((r) => `${r.field}=${r.value}`)).toEqual(["map=Dust Yard", "bots:0=3 seats", "bots:1=3 seats", `difficulty=Normal`, "hour=18:00 · Golden hour", "weather=Clear", "players=8", "upnp=On", `rules=${rulesOf("tdm", true).length} rules`]);
    expect(rows.slice(1, 3).map((r) => [r.label, r.note])).toEqual([["Raiders", "seats"], ["Task Force", "seats"]]);
    // The rows, the port's line, Host: Host is in focus, so Enter again hosts.
    expect([rowCount(s, data), focusOf(s)]).toEqual([11, 10]);
    // A free-for-all has one row of seats.
    const dm = run(atHosts(), [nav("down"), nav("down"), nav("accept")]).state;
    expect(hostRowsOf(dm, data).filter((r) => r.field.startsWith("bots")).map((r) => [r.label, r.value])).toEqual([["Seats", "6 seats"]]);
  });

  test("a row steps as Play's does; the players, from one to sixty-four; the port takes digits alone", () => {
    const up = run(atHost(), [nav("up"), nav("up"), nav("up"), nav("up"), nav("right"), nav("right"), nav("up"), nav("up"), nav("up"), nav("up"), nav("up"), nav("left")]);
    expect([up.state.host!.players, up.state.host!.setup.bots, focusOf(up.state)]).toEqual([10, [2, 3], 1]);
    const draft = defaultHost(TDM);
    expect([adjustHost({ ...draft, players: 64 }, "players", 1), adjustHost({ ...draft, players: 1 }, "players", -1).players, adjustHost({ ...draft, players: 16 }, "players", 1).players]).toEqual([{ ...draft, players: 64 }, 1, 17]);
    // Seats up to a full server: 64 in all, the host's own among them (32 a side; a free-for-all's 64).
    let full = draft;
    for (let i = 0; i < 80; i++) full = adjustHost(adjustHost(full, "bots:0", 1), "bots:1", 1);
    expect(full.setup.bots).toEqual([32, 32]);
    expect(cleanHostSetup(hostSetup({ ...full, players: 64 }, "Ada").setup!)).not.toBeNull();
    expect(adjustHost(draft, "hour", 1).setup.hour).toBe(draft.setup.hour + 0.5);
    expect([typePort(draft, "44a78 9x").port, typePort(draft, "123456789").port, typePort(draft, String(HOST_PORT))]).toEqual(["44789", "12345", draft]);
    // Typed in the menu: on the port's line alone.
    const typed = run(atHost(), [{ type: "type", field: "port", text: "4500" }]);
    expect(typed.state.host!.port).toBe("4500");
    expect(run(atHosts(), [{ type: "type", field: "port", text: "4500" }]).state.host).toBeUndefined();
  });

  test("Host asks the app for exactly what the draft says, under the host's name — a setup the app's own check takes", () => {
    const hosted = run(atHost(), [nav("accept")]);
    const effect = hosted.effects.find((e) => e.type === "host") as Extract<ShellEffect, { type: "host" }>;
    expect(effect.setup).toEqual({ mode: "tdm", map: "dust-yard", bots: [3, 3], difficulty: "normal", hour: 18, weather: "clear", maxPlayers: 8, port: 4477, name: "Ada's game", upnp: true });
    expect([effect.game.id, cleanHostSetup(effect.setup)]).toEqual(["tdm", effect.setup]);
    expect(hosted.effects[0]).toEqual({ type: "sound", sound: "start" });
    // Enter on the port's line hosts too.
    expect(run(atHost(), [nav("up"), nav("accept")]).effects.some((e) => e.type === "host")).toBe(true);
    expect([hostName("Ada"), hostName("Boris"), hostName("  "), hostName("Player")]).toEqual(["Ada's game", "Boris' game", "A game of Scrim", "A game of Scrim"]);
  });

  test("a port that is none is said, the focus goes to its line, and nothing is asked", () => {
    for (const port of ["", "80", "70000", "0"]) {
      const s = run(atHost(), [{ type: "type", field: "port", text: port }, nav("accept")]);
      expect([s.effects.filter((e) => e.type === "host"), s.state.host!.error, focusOf(s.state)]).toEqual([[], PORT_ERROR, 9]);
      expect(hostSetup(s.state.host!, "Ada")).toEqual({ error: PORT_ERROR });
      // Typing again takes the words away.
      expect(run(s.state, [{ type: "type", field: "port", text: "4477" }]).state.host!.error).toBe("");
    }
  });

  test("back goes to the games, then to the main list; the same game again is as it was left, another is its own", () => {
    const changed = run(atHost(), [{ type: "type", field: "port", text: "4500" }, nav("back")]);
    expect(changed.state.level).toBe("hosts");
    const again = run(changed.state, [nav("accept")]);
    expect([again.state.level, again.state.host!.port]).toEqual(["host", "4500"]);
    const other = run(changed.state, [nav("up"), nav("accept")]);
    expect([other.state.host!.setup.mode, other.state.host!.port]).toEqual(["sandbox", "4477"]);
    expect(run(changed.state, [nav("back")]).state.level).toBe("main");
    // What a host should know stands beside the rows: the firewall's question, and where the address is shown.
    expect(HOST_NOTES.map((n) => n.title)).toEqual(["Windows will ask", "Your address"]);
    expect(HOST_NOTES[0]!.text).toContain("firewall");
    expect(HOST_NOTES[1]!.text).toContain("forwarded");
    // (Both of the port's lanes: the WebSocket's TCP and the datagrams' UDP — and what happens with only the first.)
    expect(HOST_NOTES[1]!.text).toContain("TCP and UDP");
    expect(HOST_NOTES[1]!.text).toContain("TCP alone will do");
  });
});

describe("the addresses to give, in a hosted game's pause menu", () => {
  let dom: FakeDom | null = null;
  afterEach(() => {
    dom?.restore();
    dom = null;
  });

  const ENTRIES = pauseEntries({ menu: true, quit: true, restart: false });
  const nav2 = (action: "up" | "down" | "accept" | "back"): PauseAction => ({ type: "nav", action });
  function pause(state: PauseState, actions: readonly PauseAction[], extras: number): { state: PauseState; effects: PauseEffect[] } {
    const effects: PauseEffect[] = [];
    for (const action of actions) {
      const step = reducePause(state, action, ENTRIES, extras);
      state = step.state;
      effects.push(...step.effects);
    }
    return { state, effects };
  }

  test("each address with the port, as a friend types it", () => {
    expect(giveAddresses({ port: 4477, addresses: ["192.168.1.20", "10.0.0.7", "fe80::1"] })).toEqual(["192.168.1.20:4477", "10.0.0.7:4477", "[fe80::1]:4477"]);
    expect(internetNote(4477)).toBe("Over the internet, friends need your public address, and port 4477 (TCP and UDP) forwarded to this PC on your router. With TCP alone the game still plays.");
  });

  test("they take the focus after the entries, round the whole; accept on one copies it, as a click does", () => {
    expect(ENTRIES.map((e) => e.id)).toEqual(["resume", "settings", "leave", "quit"]);
    expect(pause(initialPause(), [nav2("up")], 2).state.focus).toBe(5);
    const down = pause({ focus: 3 }, [nav2("down"), nav2("accept"), nav2("down"), nav2("accept"), nav2("down")], 2);
    expect(down.effects.filter((e) => e.type === "copy")).toEqual([{ type: "copy", index: 0 }, { type: "copy", index: 1 }]);
    expect(down.state.focus).toBe(0);
    expect(pause(initialPause(), [{ type: "press", row: 5 }], 2)).toEqual({ state: { focus: 5 }, effects: [{ type: "sound", sound: "confirm" }, { type: "copy", index: 1 }] });
    // Escape is Resume wherever the focus is; a row that is not there is nothing; a game that is not hosted has none.
    expect(pause({ focus: 4 }, [nav2("back")], 2).effects.at(-1)).toEqual({ type: "choose", entry: "resume" });
    expect(pause(initialPause(), [{ type: "press", row: 6 }, { type: "point", row: 6 }], 2)).toEqual({ state: { focus: 0 }, effects: [] });
    expect(pause({ focus: 3 }, [nav2("down")], 0).state.focus).toBe(0);
  });

  test("the pause menu prints them at its side with the one sentence on the internet, and says what was copied", () => {
    dom = installFakeDom();
    const heard: PauseAction[] = [];
    const parent = dom.document.createElement("div");
    const view = new PauseView(parent as unknown as HTMLElement, ENTRIES, { place: "Dust Yard", game: "Team Deathmatch", hosting: { addresses: ["192.168.1.20:4477", "10.0.0.7:4477"], port: 4477 } }, (a) => heard.push(a));
    const root = view.root as unknown as FakeElement;
    const block = root.querySelector('[data-ui="hosting"]')!;
    const rows = block.querySelectorAll(".pause-host-row") as unknown as FakeElement[];
    expect([view.extras, rows.map((r) => r.dataset.address), rows.map((r) => r.textContent)]).toEqual([2, ["192.168.1.20:4477", "10.0.0.7:4477"], ["192.168.1.20:4477Copy", "10.0.0.7:4477Copy"]]);
    expect(block.querySelector(".pause-host-note")!.textContent).toBe(internetNote(4477));
    expect(block.querySelector(".pause-host-title")!.textContent).toBe("Give a friend one of these addresses");
    view.show(true);
    // The focus on the second address: its row is lit, no entry is, and the foot says what Enter does there.
    view.render({ focus: 5 });
    expect([rows.map((r) => r.classList.contains("is-focus")), (root.querySelectorAll(".k-entry") as unknown as FakeElement[]).some((e) => e.classList.contains("is-focus")), root.classList.contains("is-away")]).toEqual([[false, true], false, true]);
    expect(root.querySelector(".pause-hints")!.textContent).toContain("Copy");
    view.copied(1, true);
    expect(rows.map((r) => r.textContent)).toEqual(["192.168.1.20:4477Copy", "10.0.0.7:4477Copied"]);
    view.copied(0, false);
    expect(rows.map((r) => r.textContent)).toEqual(["192.168.1.20:4477Not copied", "10.0.0.7:4477Copy"]);
    // It reports the pointer, as the entries do: the rows come after them.
    rows[0]!.dispatchEvent(fakeEvent("pointermove", { target: rows[0] }));
    rows[1]!.dispatchEvent(fakeEvent("click", { target: rows[1] }));
    expect(heard).toEqual([{ type: "point", row: 4 }, { type: "press", row: 5 }]);
    // Back on an entry, and shown again later: nothing says "copied" any more.
    view.render({ focus: 0 });
    expect(root.classList.contains("is-away")).toBe(false);
    view.hide();
    view.show(true);
    expect(rows.map((r) => r.textContent)).toEqual(["192.168.1.20:4477Copy", "10.0.0.7:4477Copy"]);
    // A game that is not hosted has no such block.
    const plain = new PauseView(dom.document.createElement("div") as unknown as HTMLElement, ENTRIES, { place: "Dust Yard", game: "Team Deathmatch" }, () => {});
    expect([plain.extras, (plain.root as unknown as FakeElement).querySelector('[data-ui="hosting"]')]).toEqual([0, null]);
  });
});
