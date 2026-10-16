/**
 * The console's commands on a running match (src/client/console; shell.md
 * SH.5): each does what the sandbox panel's own control does — by the same
 * action, through `dispatch`, or by the same setting through the page's
 * settings — and what only the page can do it asks of the session. The
 * refusals: a guest's, a mode's without the sandbox's tools, a value that is
 * none, a command that needs a match on the main menu.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { COMMANDS, type ConsoleEnv } from "../src/client/console";
import { ConsoleCore } from "../src/client/console/core";
import type { JoinPort } from "../src/client/session/session";
import { mapById } from "../src/maps";
import { heldDef } from "../src/sim/items/inventory";
import { modeById, modeHasTools } from "../src/sim/teams/modes";
import { VEHICLE } from "../src/sim/vehicles/vehicle";
import { gameConsole, sessionConsole, settled, type TestConsole } from "./console-fixtures";
import { endSessions } from "./session-fixtures";
import { withTestMode } from "./test-kinds";

const games: { dispose(): string[] }[] = [];
afterEach(() => {
  endSessions();
  for (const g of games.splice(0)) g.dispose();
});

/** A sandbox match on Dust Yard: the player against Viper. */
const yard = (): ReturnType<typeof sessionConsole> => sessionConsole({ map: mapById("dust-yard") });

/** The match's own sim: what is stepped (the game's is its replica). */
const truth = (c: ReturnType<typeof sessionConsole>) => c.game().authority;
const frames = (c: ReturnType<typeof sessionConsole>, n = 2): void => {
  for (let i = 0; i < n; i++) c.game().advance(1 / 30, false);
};

describe("the sandbox's tools, by the panel's own actions", () => {
  test("give puts a fresh item in the player's hands; refill fills it up again", () => {
    const c = yard();
    const me = (): NonNullable<ReturnType<ReturnType<typeof truth>["soldier"]>> => truth(c).soldier(c.game().localId)!;
    expect(c.run("give ak47")).toEqual(["say AK-47 given."]);
    expect(heldDef(me()).id).toBe("ak47");
    expect(truth(c).actionLog.at(-1)?.action).toEqual({ type: "give", id: c.game().localId, item: "ak47" });
    // By its name too, as it is printed.
    expect(c.run('give "Desert Eagle"')).toEqual(["say Desert Eagle given."]);
    const gun = me().items.find((it) => it.uid === me().hand)!;
    const full = gun.mag;
    gun.mag = 1;
    gun.reserve = 0;
    c.game().sync();
    expect(c.run("refill")).toEqual(["say Ammunition refilled."]);
    expect([gun.mag, gun.reserve > 0]).toEqual([full, true]);
    expect(c.run("give tank")).toEqual(['error "tank" is no item.']);
    expect(c.run("give")).toEqual(["error give needs an item: give <item>"]);
    expect(c.run("give ak47 awp")).toEqual(["error give takes no more than 1: give <item>"]);
  });

  test("spawn puts a vehicle down ahead of the player; despawn takes them all away", () => {
    const c = yard();
    expect(c.run("spawn pickup")).toEqual(["say Pickup put down ahead of you."]);
    expect(truth(c).world.all(VEHICLE)).toHaveLength(1);
    expect(c.run("despawn")).toEqual(["say 1 vehicle removed."]);
    expect(truth(c).world.all(VEHICLE)).toHaveLength(0);
    expect(c.run("despawn")).toEqual(["say There was no vehicle to remove."]);
  });

  test("bots counts them, sets one team's, or every team's at once", () => {
    const c = yard();
    const bots = (): number[] => truth(c).state.teams.map((_, t) => truth(c).state.soldiers.filter((s) => s.isBot && s.team === t).length);
    expect(c.run("bots")).toEqual(["row Raiders | 0 bots", "row Task Force | 1 bot"]);
    expect(c.run("bots taskforce 3")).toEqual(["row Task Force | 3 bots"]);
    expect(bots()).toEqual([0, 3]);
    expect(c.run("bots 2v1")).toEqual(["row Raiders | 2 bots", "row Task Force | 1 bot"]);
    expect(bots()).toEqual([2, 1]);
    expect(c.run('bots "Task Force"')).toEqual(["row Task Force | 1 bot"]);
    expect(c.run("bots 2")).toEqual(["error 2 teams are in play: bots takes a count for each (nvn)."]);
    expect(c.run("bots militia 2")[0]).toStartWith('error "militia" is no team in play');
    expect(c.run("bots raiders 99")[0]).toStartWith("error count is 0 to");
    expect(bots()).toEqual([2, 1]);
    // A match holds 64 soldiers: the player and 63 bots at most — a side's count stops there.
    expect(c.run("bots 40v40")).toEqual(["error A match takes 63 bots at most."]);
    expect(bots()).toEqual([2, 1]);
    expect(c.run("bots raiders 63")).toEqual(["row Raiders | 62 bots", "warn bots: the match took 62, not 63."]);
    expect([bots(), truth(c).state.soldiers.length]).toEqual([[62, 1], 64]);
  });

  test("time, moonlight and weather set the match's own through the page's settings: an action each", () => {
    const c = yard();
    expect(c.run("time 21:30")).toEqual(["row env.hour | 21:30"]);
    expect(truth(c).state.env!.hour).toBe(21.5);
    expect(c.run("time night")).toEqual(["row env.hour | 00:00"]);
    expect(truth(c).state.env!.hour).toBe(0);
    expect(c.run("moonlight 30%")).toEqual(["row env.moonlight | 30 %"]);
    expect(truth(c).state.env!.moonlight).toBeCloseTo(0.3);
    expect(c.run("weather rain 80%")).toEqual(["row env.weather | Rain", "row env.weather_intensity | 80 %"]);
    frames(c);
    expect([c.game().settings.weather, c.game().settings.weatherIntensity]).toEqual(["rain", 0.8]);
    expect(truth(c).actionLog.some((l) => l.action.type === "setWeatherTarget")).toBe(true);
    // Alone, each prints what it is.
    expect(c.run("time")[0]).toStartWith("row env.hour | 00:00");
    expect(c.run("weather")).toEqual(["row env.weather | rain", "row env.weather_intensity | 80 %"]);
    expect(c.run("weather hail")).toEqual(['error "hail" is no weather: clear, windy, mist, rain, storm, snow, blizzard.']);
  });

  test("control takes another soldier's body, and home gives the player's back; slowmo is the match's clock", () => {
    const c = yard();
    const home = c.game().localId;
    const viper = truth(c).state.soldiers.find((s) => s.name === "Viper")!;
    expect(c.run("control viper")).toEqual(["say You are Viper now."]);
    expect(c.game().localId).toBe(viper.id);
    expect(c.run("control viper")).toEqual(["say You are Viper already."]);
    expect(c.run("control home")).toEqual(["say You are Player now."]);
    expect(c.game().localId).toBe(home);
    expect(c.run("control nobody")).toEqual(['error "nobody" is nobody in the match.']);
    expect(c.run("slowmo half")).toEqual(["row sandbox.slow_motion | ½×"]);
    expect(c.game().driver.timeScale).toBe(0.5);
    expect(c.run("slowmo 1")).toEqual(["row sandbox.slow_motion | 1×"]);
    expect(c.game().driver.timeScale).toBe(1);
  });

  test("on a link that takes time, bots and control wait for the match's word: a bot at a time, each once the one before is answered", () => {
    const c = yard();
    const bots = (): number[] => truth(c).state.teams.map((_, t) => truth(c).state.soldiers.filter((s) => s.isBot && s.team === t).length);
    // As on a server elsewhere: `dispatch` answers nothing, and each `request` is answered in its own time (`next`).
    const waiting: (() => void)[] = [];
    const slow = new ConsoleCore(
      {
        ...c.env,
        world: () => Object.create(c.game(), { dispatch: { value: () => undefined } }) as ReturnType<ConsoleEnv["world"]>,
        request: (action, answer) => void waiting.push(() => c.env.request(action, answer)),
      } as ConsoleEnv,
      { log: c.core.log },
    );
    const next = (): void => waiting.shift()!();
    const said = (line: string): (() => string[]) => {
      const from = c.core.log.lines.length + 1;
      slow.run(line);
      return () => c.core.log.lines.slice(from).map((l) => `${l.kind} ${l.tag ? `${l.tag} | ` : ""}${l.text}`);
    };
    const three = said("bots taskforce 3");
    expect([three(), waiting.length, bots()]).toEqual([[], 1, [0, 1]]);
    next();
    expect([three(), waiting.length, bots()]).toEqual([[], 1, [0, 2]]);
    next();
    expect([three(), waiting.length, bots()]).toEqual([["row Task Force | 3 bots"], 0, [0, 3]]);
    // Every team at once: one team after the other, and the count when the last is answered.
    const all = said("bots 1v1");
    for (let i = 0; i < 3; i++) {
      expect([all(), waiting.length]).toEqual([[], 1]);
      next();
    }
    expect([all(), waiting.length, bots()]).toEqual([["row Raiders | 1 bot", "row Task Force | 1 bot"], 0, [1, 1]]);
    expect(said("bots 1v1 3")()).toEqual(["error bots 1v1 sets every team's: it takes no count after it."]);
    // A body is the player's once the match says so.
    const home = c.game().localId;
    const viper = truth(c).state.soldiers.find((s) => s.name === "Viper")!;
    const taken = said("control viper");
    expect([taken(), c.game().localId, waiting.length]).toEqual([[], home, 1]);
    next();
    expect([taken(), c.game().localId]).toEqual([["say You are Viper now."], viper.id]);
  });

  test("the debug views switch as the panel's switches do; reset starts the yard again in place", () => {
    const c = yard();
    expect(c.run("hitboxes")).toEqual(["row debug.hitboxes | On"]);
    expect(c.game().settings.showHitboxes).toBe(true);
    expect(c.run("hitboxes off")).toEqual(["row debug.hitboxes | Off"]);
    expect(c.run("rays on")).toEqual(["row debug.rays | On"]);
    expect([c.game().settings.showHitboxes, c.game().settings.showBulletRays]).toEqual([false, true]);
    expect(c.run("stats maybe")).toEqual(['error state is on, off: not "maybe".']);
    frames(c, 4);
    expect(truth(c).state.tick).toBeGreaterThan(0);
    const game = c.game();
    expect(c.run("reset")).toEqual(["say The yard starts again."]);
    expect([truth(c).state.tick, c.game()]).toEqual([0, game]);
    expect(truth(c).actionLog.at(-1)?.action.type).toBe("reset");
  });
});

describe("what only the session can do", () => {
  test("map and mode put another match in this one's place, restart the same again — and the console steps aside", () => {
    const c = yard();
    const first = c.game();
    expect(c.run("map dust-valley")).toEqual(["say Dust Valley."]);
    expect([c.game() === first, first.disposed, c.game().sim.map.data.def.id, c.closed]).toEqual([false, true, "dust-valley", 1]);
    expect(c.run("map dust-valley")).toEqual(["say The match is on Dust Valley already."]);
    expect(c.run("mode tdm")).toEqual(["say Team Deathmatch."]);
    expect([c.game().sim.state.mode.id, c.closed]).toEqual(["tdm", 2]);
    const before = c.game();
    expect(c.run("restart")).toEqual(["say The match starts again."]);
    expect([c.game() === before, c.game().sim.state.mode.id, c.h.session.screen]).toEqual([false, "tdm", "playing"]);
    expect(c.run("map atlantis")).toEqual(['error "atlantis" is no map.']);
    expect(c.run("mode chess")).toEqual(['error "chess" is no game mode.']);
  });

  test("menu leaves for the main menu, where map and mode start a match; quit is the desktop app's", () => {
    const c = sessionConsole({ map: mapById("dust-yard") }, { menu: true, menuFirst: false });
    expect(c.h.session.screen).toBe("playing");
    expect(c.run("menu")).toEqual([]);
    expect([c.h.session.screen, c.game().backdrop, c.closed]).toEqual(["menu", true, 1]);
    expect(c.run("menu")).toEqual(["say This is the main menu."]);
    // No match: a tool has nothing to act on, and says so; the match's own start from here.
    expect(c.run("give ak47")).toEqual(["error give needs a match: none is being played."]);
    expect(c.run("restart")).toEqual(["error restart needs a match: none is being played."]);
    expect(c.run("mode dm")).toEqual(["say Deathmatch."]);
    expect([c.h.session.screen, c.game().sim.state.mode.id]).toEqual(["playing", "dm"]);
    c.run("menu");
    // A ground one game alone is played on opens in that game.
    expect(c.run("map depot")).toEqual(["say Depot."]);
    expect([c.game().sim.state.mode.id, c.game().sim.map.data.def.id]).toEqual(["heist", "depot"]);
    expect(c.run("quit")).toEqual(["warn Only the desktop app can close itself: a browser's tab is yours to close."]);
  });

  test("record keeps the match's tape as a file, by hand; replay watches it in the page — one by its name, or the last kept", async () => {
    const c = yard();
    c.run("replay");
    await settled();
    expect(c.more()).toEqual(["error No replay is kept yet: every match you play is, as it ends — and record keeps one now."]);
    // Every match is recorded from its first tick: there is nothing to start.
    const first = c.game();
    c.game().forced = { moveX: 1 };
    frames(c, 30);
    const steps = c.game().taping()!.steps;
    expect(steps).toBeGreaterThan(30);
    expect(c.run("record")).toEqual([]);
    await settled();
    const [kept] = await c.env.replays!.list();
    const name = kept!.name.replace(".scrim-replay", "");
    expect(name).toMatch(/^\d{8}-\d{6}-sandbox-dust-yard$/);
    expect(c.more()).toEqual([`say Kept: Sandbox on Dust Yard, 0:01. replay ${name} plays it.`]);
    // (Kept while it ran: nobody left it, and its header says how much of it the tape is.)
    expect([c.game() === first, c.closed, kept!.header.kept, kept!.header.steps, kept!.header.ended, kept!.header.result, kept!.header.players.map((p) => [p.name, p.bot])]).toEqual([true, 0, true, steps, "", "The first 0:01", [["Player", false], ["Viper", true]]]);
    const end = truth(c).stateHash();
    // The tape, played: the session's own match, watched — and it comes to the state it was kept at.
    c.run(`replay ${name}`);
    await settled();
    expect(c.more()).toEqual([`say Playing ${name}: Sandbox on Dust Yard, 0:01.`]);
    expect([c.h.session.replaying, c.h.session.screen, c.closed]).toEqual([true, "playing", 1]);
    frames(c, 60);
    expect([truth(c).state.tick, truth(c).stateHash()]).toEqual([steps, end]);
    // A replay takes no tool, and has no tape of its own to keep.
    expect(c.run("give ak47")).toEqual(["error give changes the match: a replay only plays what was recorded."]);
    c.run("record");
    await settled();
    expect(c.more()).toEqual(["error This is a replay: there is nothing to record in it."]);
    expect(c.run("map dust-valley")).toEqual(["error This is a replay — a match as it was recorded: menu leaves it, restart plays it again."]);
    expect(c.game().sim.map.data.def.id).toBe("dust-yard");
    c.run("replay nothing");
    await settled();
    expect(c.more()).toEqual([`error No replay is kept as "nothing": the last is ${name}.`]);
    // Alone: the last one kept. By the start of its name: the one that begins so.
    c.run("replay");
    await settled();
    expect(c.more()).toEqual([`say Playing ${name}: Sandbox on Dust Yard, 0:01.`]);
    c.run(`replay ${name.slice(0, 8)}`);
    await settled();
    expect(c.more()).toEqual([`say Playing ${name}: Sandbox on Dust Yard, 0:01.`]);
    expect([c.h.session.replaying, c.closed]).toEqual([true, 3]);
    // (The replays watched were kept as nothing: the store holds the one tape.)
    expect(c.tapes.names).toEqual([kept!.name]);
  });

  test("a match that cannot be replayed says why when its tape is asked for: its state was written by hand", async () => {
    const c = yard();
    frames(c, 10);
    // (A scene set by hand, through the debug channel: no input says what was done.)
    truth(c).soldier(c.game().localId)!.hp = 1;
    c.run("record");
    await settled();
    expect(c.more()).toEqual(["error This match cannot be replayed: its state was written by hand (the debug API), and a replay holds only what was played."]);
    expect(c.tapes.names).toEqual([]);
    // A game on its own has no session to keep a tape, and says so.
    const alone = gameConsole({ map: mapById("dust-yard") });
    expect(alone.run("record")).toEqual(["error record is the page's session's to do: this game has none."]);
    expect(alone.run("replay")).toEqual(["error replay is the page's session's to do: this game has none."]);
  });

  test("a replay file is fetched by its address and read as untrusted data: a replay as JSON, or what is no replay at all", async () => {
    const c = yard();
    frames(c, 20);
    const replay = c.game().replay()!;
    const real = globalThis.fetch;
    const files: Record<string, string> = { "/replays/a.json": JSON.stringify(replay), "/replays/bad.json": '{"format":1}', "/x/readme.txt": "hello" };
    globalThis.fetch = (async (address: string) => (address in files ? new Response(files[address]!) : new Response("", { status: 404 }))) as typeof fetch;
    try {
      expect(c.run("replay /x/none.json")).toEqual(["say Fetching /x/none.json …"]);
      await settled();
      expect(c.more()[1]).toBe("error replay: no replay at /x/none.json (404)");
      for (const [address, said] of [["/replays/bad.json", "error This is not a replay file: it does not begin with a replay's header."], ["/x/readme.txt", "error This is not a replay file: it does not begin with a replay's header."]] as const) {
        c.run(`replay ${address}`);
        await settled();
        expect(c.more()[1]).toBe(said);
      }
      expect(c.h.session.replaying).toBe(false);
      c.run("replay /replays/a.json");
      await settled();
      expect(c.more()[1]).toBe(`say Playing /replays/a.json: Sandbox on Dust Yard, ${replay.steps < 64 ? "0:00" : "0:01"}.`);
      expect(c.h.session.replaying).toBe(true);
    } finally {
      globalThis.fetch = real;
    }
  });

  test("while a world is being made or a server asked, the session takes no other: the line says so, and the console stays", async () => {
    const asked: string[] = [];
    const port: JoinPort = { join: (request) => (asked.push(request.address), { url: null, cancel: () => {} }), show: () => {} };
    const c = sessionConsole({ map: mapById("dust-yard") }, { menu: true, menuFirst: false, join: port });
    frames(c, 4);
    c.run("record");
    await settled();
    const [kept] = await c.env.replays!.list();
    // The curtain is still coming down over the match a line asked for: the one that runs is still the yard's.
    c.h.curtain.hold = true;
    expect(c.run("map dust-valley")).toEqual(["say Dust Valley."]);
    const closed = c.closed;
    expect([c.h.session.screen, c.game().sim.map.data.def.id]).toEqual(["loading", "dust-yard"]);
    for (const line of ["mode tdm", "map depot", "restart", "menu", "connect 10.0.0.2:4433"]) expect({ line, said: c.run(line) }).toEqual({ line, said: ["error Not now: the game is loading."] });
    // (A tape is read first: its refusal comes with it.)
    c.run(`replay ${kept!.name}`);
    await settled();
    expect(c.more()).toEqual(["error Not now: the game is loading."]);
    expect([c.h.session.screen, c.closed, asked]).toEqual(["loading", closed, []]);
    c.h.curtain.hold = false;
    c.h.curtain.finish();
    expect([c.h.session.screen, c.game().sim.map.data.def.id, c.h.session.replaying]).toEqual(["playing", "dust-valley", false]);
    // A server is being asked, over the main menu: no second one, and no match — until it is given up.
    c.run("menu");
    expect(c.run("connect 10.0.0.2:4433")).toEqual(["say Joining 10.0.0.2:4433 …"]);
    expect(c.h.session.screen).toBe("connecting");
    expect(c.run("connect 10.0.0.3:4433")).toEqual(["error Not now: a server is being asked."]);
    expect(c.run("mode dm")).toEqual(["error Not now: a server is being asked."]);
    c.run(`replay ${kept!.name}`);
    await settled();
    expect(c.more()).toEqual(["error Not now: a server is being asked."]);
    expect([c.h.session.screen, asked]).toEqual(["connecting", ["10.0.0.2:4433"]]);
    // `menu` is the way back from it, as the join screen's own is: the menu again, the server let go.
    const before = c.closed;
    expect(c.run("menu")).toEqual([]);
    expect([c.h.session.screen, c.h.session.server, c.closed]).toEqual(["menu", null, before + 1]);
    expect(c.run("menu")).toEqual(["say This is the main menu."]);
  });

  test("connect asks the session to join the server at that address, disconnect to leave it; a game on its own has no session", () => {
    // (The page's way to a server, as its session is given it: here it only says who was asked.)
    const asked: string[] = [];
    const port: JoinPort = { join: (request) => (asked.push(request.address), { url: null, cancel: () => {} }), show: () => {} };
    const c = sessionConsole({ map: mapById("dust-yard") }, { menu: true, menuFirst: false, join: port });
    expect(c.run("disconnect")).toEqual(["error Not on a server."]);
    expect(c.run("connect 10.0.0.2:4433")).toEqual(["say Joining 10.0.0.2:4433 …"]);
    expect([c.h.session.screen, c.h.session.server, asked]).toEqual(["connecting", "10.0.0.2:4433", ["10.0.0.2:4433"]]);
    // Leaving it is the session's `leave`: the menu is the way back, and the server is let go.
    expect(c.run("disconnect")).toEqual([]);
    expect([c.h.session.screen, c.h.session.server]).toEqual(["menu", null]);
    const alone = gameConsole({ map: mapById("dust-yard") });
    expect(alone.run("connect 10.0.0.2:4433")).toEqual(["error connect is not available in this build."]);
    expect(alone.run("disconnect")).toEqual(["error disconnect is not available in this build."]);
    games.push(alone.game);
    expect(alone.run("map dust-valley")).toEqual(["error map is the page's session's to do: this game has none."]);
    expect(alone.run("give ak47")).toEqual(["say AK-47 given."]);
  });
});

describe("what is refused", () => {
  /** The same console, its player a guest of the match: not its operator. */
  const asGuest = (c: TestConsole): ConsoleCore => new ConsoleCore({ ...c.env, operator: () => false } as ConsoleEnv, { log: c.core.log });

  test("a guest of the match runs no tool, sets no rule of the match and asks for no other match: nothing is dispatched", () => {
    const c = yard();
    const guest = asGuest(c);
    const actions = truth(c).actionLog.length;
    const said = (line: string): string => {
      guest.run(line);
      const last = c.core.log.lines.at(-1)!;
      return `${last.kind} ${last.text}`;
    };
    expect(said("give ak47")).toBe("error give is for whoever runs the match: you are a guest in it.");
    expect(said("time 12")).toBe("error time is for whoever runs the match: you are a guest in it.");
    expect(said("hitboxes")).toBe("error hitboxes is for whoever runs the match: you are a guest in it.");
    expect(said("rules.god on")).toBe("error rules.god is a rule of the match: only who runs the match sets it.");
    expect(said("rules.fog off")).toBe("error rules.fog is a rule of the match: only who runs the match sets it.");
    expect(said("debug.stats on")).toBe("error debug.stats is one of the sandbox's tools: only who runs the match sets it.");
    expect(said("map dust-valley")).toBe("error map is for whoever runs the match: you are a guest in it.");
    expect([truth(c).actionLog.length, c.game().settings.godMode, c.game().settings.showStats, c.game().sim.map.data.def.id]).toEqual([actions, false, false, "dust-yard"]);
    // Its own preferences are its own.
    expect(said("audio.master 50%")).toBe("row 50 %");
    expect(c.game().settings.volumeMaster).toBe(0.5);
  });

  test("a match on a server elsewhere is that server's to start again or to change, whoever runs it", () => {
    const c = yard();
    // (The same match, as the console would see it on a server elsewhere.)
    const elsewhere = new ConsoleCore({ ...c.env, world: () => Object.create(c.game(), { remote: { value: true } }) as ReturnType<ConsoleEnv["world"]> } as ConsoleEnv, { log: c.core.log });
    const game = c.game();
    // (Its tape is the server's too: `record` says so through the match's own recorder — tests/replays-keeper.test.ts.)
    // (`map` names the server's `changelevel` there: it goes to the server — tests/console-server.test.ts.)
    for (const line of ["restart", "mode tdm"]) {
      elsewhere.run(line);
      expect(c.core.log.lines.at(-1)?.text).toBe(`${line.split(" ")[0]} is the match's server's to do: this match is not the page's own.`);
    }
    expect([c.game(), c.closed]).toEqual([game, 0]);
    // What the match's operator asks of the match itself still goes to it.
    elsewhere.run("give ak47");
    expect(c.core.log.lines.at(-1)?.text).toBe("AK-47 given.");
  });

  describe("in a mode without the sandbox's tools", () => {
    const STRICT = withTestMode({ ...modeById("sandbox"), id: "test-strict", name: "Strict", tools: false });

    test("the tools are absent — no command of them runs, help does not list them, no variable of them is there —, and the rest is as ever", () => {
      const c = sessionConsole({ map: mapById("dust-yard"), mode: STRICT.id });
      expect([modeHasTools(STRICT.id), modeHasTools("sandbox"), modeHasTools("heist"), modeHasTools("nobody-knows-it")]).toEqual([false, true, true, true]);
      const actions = truth(c).actionLog.length;
      expect(c.run("give ak47")).toEqual(["error give is not part of Strict: it has no sandbox tools."]);
      expect(c.run("hitboxes")).toEqual(["error hitboxes is not part of Strict: it has no sandbox tools."]);
      expect(c.run("env.hour 3")).toEqual(["error env.hour is not part of Strict: it has no sandbox tools."]);
      expect(c.run("rules.god")).toEqual(["error rules.god is not part of Strict: it has no sandbox tools."]);
      expect(truth(c).actionLog.length).toBe(actions);
      const help = c.run("help").join("\n");
      for (const d of COMMANDS.all) expect({ id: d.id, listed: help.includes(`row ${d.id}`) }).toEqual({ id: d.id, listed: d.group !== "sandbox" && d.group !== "debug" && !d.id.startsWith("test-") });
      expect(c.run("find hour")).toEqual(['warn Nothing mentions "hour".']);
      expect(c.run("audio.master 0.25")).toEqual(["row audio.master | 25 %"]);
      expect(c.run("restart")).toEqual(["say The match starts again."]);
    });
  });

  test("a line that names nothing is said so, with the nearest name; a quote left open runs nothing", () => {
    const c = yard();
    expect(c.run("giv ak47")).toEqual(['error "giv" is no command and no variable. The nearest is give.']);
    expect(c.run("zzz")).toEqual(['error "zzz" is no command and no variable. help lists them.']);
    expect(c.run('give "ak47')).toEqual(["error A quote is opened and never closed."]);
    expect(c.run("   ")).toEqual([]);
  });
});

describe("help and find", () => {
  test("help lists every command under its group's heading, and says what one command or variable does", () => {
    const c = yard();
    const all = c.run("help");
    expect(all.filter((l) => l.startsWith("head "))).toEqual(["head Console", "head Controls", "head Match", "head Sandbox", "head Debug views", "head Network", "head Variables"]);
    expect(all).toContain("row give <item> | A fresh item into your hands.");
    expect(all).toContain("row weather [kind] [amount] | The sky's preset, with its own wind — and how much of it: weather rain 80%.");
    expect(c.run("help give")).toEqual(["row give <item> | A fresh item into your hands."]);
    expect(c.run("help audio.master")).toEqual(["row audio.master | 80 % (0.8)  ·  default 80 %  ·  0 % to 100 %", "row  | Everything."]);
    expect(c.run("help nothing")).toEqual(['error "nothing" is no command and no variable.']);
  });

  test("find lists what mentions a word: commands by their help, variables with what they are now", () => {
    const c = yard();
    expect(c.run("find moon")).toEqual(["row moonlight [share] | The moon's light at night: 0 to 1, or 0% to 100%.", "row env.moonlight | 100 %  ·  The moon's light at night: none, and only lamps and fires show the world."]);
    expect(c.run("find xyzzy")).toEqual(['warn Nothing mentions "xyzzy".']);
    expect(c.run("clear")).toEqual([]);
    expect(c.core.log.lines).toHaveLength(0);
  });
});
