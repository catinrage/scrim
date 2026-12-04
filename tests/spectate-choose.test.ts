/**
 * Choosing to spectate, the CS way (server/team-change.ts, client/team-port.ts, ui/team-menu.ts): in a match against
 * bots on the player's own machine — its server in the page, with seats of its own (server/own-seats.ts) — the player
 * watches the bots play and comes back by the path a server's guest takes; the pick offers Spectate to a host and in
 * Strike; the pause menu has Team; the team menu shows the same choice, the player's place marked, and goes once the
 * server has done what was asked — or says why not; the console's spectate and jointeam ask the same.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import type { Game } from "../src/client/game";
import { SidePick, type PickedGame, type PickView } from "../src/client/session/pick";
import { mapById } from "../src/maps";
import { applyDamage } from "../src/sim/damage/damage";
import { STRIKE_MODE, STRIKE_PHASE, STRIKE_PRACTICE_MODE } from "../src/sim/strike/types";
import { teamDef, teamStates, versus } from "../src/sim/teams/teams";
import { pauseEntries } from "../src/ui/pause/model";
import { pickModal, pickNote, pickOptions, TEAM_TEXT } from "../src/ui/shell/pick-screen";
import { TeamMenu } from "../src/ui/team-menu";
import { gameConsole } from "./console-fixtures";
import { blow } from "./damage-fixtures";
import { installFakeDom, type FakeDom } from "./fake-dom";
import { gamesToEnd } from "./game-fixtures";
import { QUICK, strike, STRIKE_YARD_DEF } from "./strike-fixtures";

const games = gamesToEnd();
let dom: FakeDom | null = null;
afterEach(() => {
  games.end();
  dom?.restore();
  dom = null;
});

const frames = (game: Game, n = 2): void => {
  for (let i = 0; i < n; i++) game.advance(1 / 60, false);
};
/** Team Deathmatch on the yard against bots, on the player's own machine: the player and two friends, three foes. */
const tdm = (): Game => games.make({ map: mapById("dust-yard"), mode: "tdm", bots: [2, 3], settings: { botsAi: false } }).game;
/** Whom the spectate system may follow now (client/systems/spectate.ts). */
const mates = (): number[] => (DEBUG_EXT.spectate!.state as unknown as () => { mates: number[] })().mates;

describe("in a match against bots on one's own machine", () => {
  test("the player watches the bots play — a bot of its side's roster keeps its place — and comes back on the side it asks for", () => {
    const game = tdm();
    const truth = game.authority;
    frames(game);
    const me = game.localId;
    const players = (): number => truth.state.soldiers.filter((s) => !s.summon).length;
    const n = players();
    game.team!.choose(null, true);
    frames(game);
    // Its body is a bot's now, under the next name of its side's roster; the player watches, everyone to follow.
    const body = truth.soldier(me);
    expect([game.localId, game.watcher, body?.isBot, body?.alive, body?.name === "Player", players()]).toEqual([-1, { side: -1, waits: false }, true, true, false, n]);
    expect([truth.state.watchers, mates().length]).toEqual([[{ id: -2, name: "Player", team: -1 }], n]);
    game.team!.choose(1, false);
    frames(game);
    const now = truth.soldier(game.localId);
    expect([game.localId >= 0, now?.team, now?.isBot, now?.name, game.watcher, players(), truth.state.watchers]).toEqual([true, 1, false, "Player", null, n, undefined]);
  });

  test("a side that is the player's alone (the sandbox's) keeps nobody's place: its body goes, and the side grows again as the player comes back", () => {
    const { game } = games.make({ map: mapById("dust-yard"), bots: [0, 1], settings: { botsAi: false } });
    const truth = game.authority;
    frames(game);
    const team = truth.soldier(game.localId)!.team;
    const side = (): number => truth.state.soldiers.filter((s) => s.team === team).length;
    game.team!.choose(null, true);
    frames(game);
    expect([game.localId, side()]).toEqual([-1, 0]);
    game.team!.choose(team, false);
    frames(game);
    expect([truth.soldier(game.localId)?.team, truth.soldier(game.localId)?.isBot, side()]).toEqual([team, false, 1]);
  });

  test("in Strike Practice: mid-round the spectator follows either side and takes the free camera, and plays again from the next freeze (competitive Strike refuses by default)", () => {
    // Competitive Strike turns spectators off by default so players cannot drop out for omniscient FoW.
    const comp = games.make({ map: STRIKE_YARD_DEF, mode: STRIKE_MODE, modeOptions: { ...QUICK, roundTime: 60 }, bots: [2, 2], settings: { botsAi: false } }).game;
    while (strike(comp.authority).phase !== STRIKE_PHASE.Live) frames(comp, 1);
    comp.team!.choose(null, true);
    frames(comp);
    expect(comp.watcher).toBeNull();
    // Strike Practice keeps free spectating enabled.
    const { game, input } = games.make({ map: STRIKE_YARD_DEF, mode: STRIKE_PRACTICE_MODE, modeOptions: { ...QUICK, roundTime: 60 }, bots: [2, 2], settings: { botsAi: false } });
    const truth = game.authority;
    while (strike(truth).phase !== STRIKE_PHASE.Live) frames(game, 1);
    game.team!.choose(null, true);
    frames(game);
    const living = truth.state.soldiers.filter((s) => s.alive).length;
    expect([game.watcher, mates().length]).toEqual([{ side: -1, waits: false }, living]);
    // Space: the free camera, which Strike's own dead never have.
    input.pressedNow.add("spectateMode");
    frames(game, 1);
    expect(game.deadWatch.now.free).toBe(true);
    // To play: mid-round it watches with the side it asked for, then plays from the next freeze.
    game.team!.choose(1, false);
    frames(game);
    expect(game.watcher).toEqual({ side: 1, waits: true });
    for (const s of truth.state.soldiers) if (s.team === 0 && s.alive) applyDamage(truth, s.id, blow({ damage: 500, source: "ak47" }));
    for (let i = 0; i < 60 * 10 && game.localId < 0; i++) frames(game, 1);
    expect([strike(truth).phase, truth.soldier(game.localId)?.team, truth.soldier(game.localId)?.isBot, game.watcher]).toEqual([STRIKE_PHASE.Freeze, 1, false, null]);
  });
});

describe("the pick", () => {
  /** What the pick shows a player who joins (`hosting`: who hosts) a match of `mode` with sides, where spectators are allowed or not. */
  function picked(mode: string, hosting: boolean, allow = true): PickView {
    let shown: PickView | null = null;
    const game: PickedGame = {
      driver: { waiting: true, sides: { pick: true, sides: [0, 1].map((team) => ({ team, people: 0, bots: 2, seats: 5 })) }, sidesSaid: 1, you: -1, watcher: null },
      sim: { state: { teams: teamStates(["raiders", "taskforce"]), relations: versus(2), mode: { id: mode }, rules: { allowSpectators: allow } } },
      enter: () => {},
    };
    new SidePick(game, "my-host:4500", () => {}, { show: (v) => void (shown = v), held: () => {} }, hosting).start(undefined);
    return shown!;
  }

  test("offers Spectate to the host and in Strike — wherever the match allows spectators", () => {
    expect(pickOptions(picked(STRIKE_MODE, true)).map((o) => [o.title, o.watch === true])).toEqual([
      ["Auto", false],
      ["Raiders", false],
      ["Task Force", false],
      ["Spectate", true],
    ]);
    expect(pickOptions(picked("tdm", false)).at(-1)?.title).toBe("Spectate");
    expect(pickOptions(picked(STRIKE_MODE, true, false)).some((o) => o.watch)).toBe(false);
  });
});

describe("the team menu", () => {
  test("the pause menu has Team where the player may change sides, after Resume", () => {
    expect(pauseEntries({ menu: true, quit: true, team: true }).map((e) => e.id)).toEqual(["resume", "team", "settings", "restart", "leave", "quit"]);
    expect(pauseEntries({ menu: true, quit: true }).some((e) => e.id === "team")).toBe(false);
  });

  test("shows the pick's choice over the match, where the player is marked; a tile asks the server — refused, it says why and stays; done, it goes", () => {
    dom = installFakeDom();
    const game = tdm();
    frames(game);
    const st = game.sim.state;
    const heard = { back: 0, done: 0 };
    const menu = new TeamMenu(dom.document.createElement("div") as unknown as HTMLElement, game, { back: () => void heard.back++, done: () => void heard.done++, sound: () => {} });
    expect(menu.view()).toBeNull();
    menu.show();
    const view = menu.view()!;
    expect(pickOptions(view).map((o) => [o.title, o.current === true])).toEqual([
      ["Auto", false],
      [teamDef(st, 0).name, true],
      [teamDef(st, 1).name, false],
      ["Spectate", false],
    ]);
    expect([pickNote(view), pickModal(view, 0).text]).toEqual([`Team · you play for ${teamDef(st, 0).name}`, TEAM_TEXT]);
    // Its focus is where the player is: the server says it plays there already, and the menu stays.
    menu.act("accept");
    menu.update();
    expect([heard.done, menu.view()!.refused]).toEqual([0, `You are playing for ${teamDef(st, 0).name} already.`]);
    menu.act("right");
    menu.act("right");
    menu.act("accept");
    menu.update();
    expect([heard.done, game.watcher]).toEqual([1, { side: -1, waits: false }]);
    menu.hide();
    frames(game);
    menu.show();
    // Opened again: the spectator's tile is marked, and no refusal of before is said.
    expect([pickOptions(menu.view()!).at(-1)?.current, menu.view()!.refused, pickNote(menu.view()!)]).toEqual([true, null, "Team · you are spectating"]);
    menu.act("back");
    expect(heard.back).toBe(1);
  });

  test("the console's spectate and jointeam ask the same, and say the server's word", () => {
    const c = gameConsole({ map: mapById("dust-yard"), mode: "tdm", bots: [2, 3], settings: { botsAi: false } });
    frames(c.game);
    const st = c.game.sim.state;
    expect(c.run("spectate")).toEqual(["say You are spectating: the whole match is yours to watch. jointeam brings you back."]);
    frames(c.game);
    expect([c.run("spectate"), c.game.watcher]).toEqual([["error You are spectating already."], { side: -1, waits: false }]);
    expect(c.run("jointeam 2")).toEqual([`say You play for ${teamDef(st, 1).name}.`]);
    frames(c.game);
    expect(c.run(`jointeam ${teamDef(st, 1).id}`)).toEqual([`error You are playing for ${teamDef(st, 1).name} already.`]);
    expect(c.run("jointeam 9")).toEqual(["error side is auto (0), or a side by its place (1 to 2), its name or its id: 9 is none."]);
    // Auto counts the player out: its side, a bot fewer, is the smaller one — it stays.
    expect(c.run("jointeam auto")).toEqual([`error You are playing for ${teamDef(st, 1).name} already.`]);
    expect(c.run(`jointeam ${teamDef(st, 0).name}`)).toEqual([`say You play for ${teamDef(st, 0).name}.`]);
  });
});
