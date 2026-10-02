/**
 * Every match is recorded, and kept (docs/plan D23; client/replays/keeper.ts,
 * client/session/replays.ts): on the real session and its real games,
 * headless — a match that ends by its mode's own word has its tape kept as a
 * file, one that is left after half a minute too, a sitting of several
 * matches is one file; the last few are kept and the oldest go; what cannot
 * be kept is said. And a match is watched again from its results, with the
 * way back to a match like it.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { SERVERS_TAPE } from "../src/client/driver";
import type { Game } from "../src/client/game";
import { LEFT_LEAST, TapeKeeper, type TapedGame } from "../src/client/replays/keeper";
import { MemoryTapes, ReplayStore } from "../src/client/replays/store";
import { mapById } from "../src/maps";
import { TICK_RATE } from "../src/sim/types";
import { endSessions, headlessSession, type HeadlessSession } from "./session-fixtures";

afterEach(endSessions);

interface Page {
  readonly h: HeadlessSession;
  readonly files: MemoryTapes;
  readonly store: ReplayStore;
  readonly keeper: TapeKeeper;
  readonly said: string[];
  bound: number;
}

/** A page that keeps its replays in memory, its session booted on the menu. */
function page(bound = 20): Page {
  const files = new MemoryTapes();
  const said: string[] = [];
  const p = { bound } as Page;
  const store = new ReplayStore(files, { bound: () => p.bound });
  let clock = Date.parse("2026-10-02T20:00:00Z");
  // (Each match begins a minute after the one before: their files' names differ, and their order is theirs.)
  const keeper = new TapeKeeper({ store, build: "0.1.0 (test)", now: () => new Date((clock += 60_000)), note: (t) => void said.push(`note ${t}`), warn: (t) => void said.push(`warn ${t}`) });
  const h = headlessSession({ menu: true, tapes: keeper });
  h.session.boot();
  return Object.assign(p, { h, files, store, keeper, said });
}

/** `seconds` of the match that runs, a frame an eighth of a second (eight ticks). */
function play(p: Page, seconds: number): void {
  for (let f = 0; f < seconds * 8; f++) p.h.session.game.advance(1 / 8, false);
}

/** A Team Deathmatch on Dust Yard that ends on its clock after `limit` seconds. */
const timed = (limit: number) => ({ mode: "tdm", map: mapById("dust-yard"), bots: [1, 2], modeOptions: { timeLimit: limit, intermission: 3 }, spawnProtection: 0, settings: { botsAi: true } });

const kept = async (p: Page, game: Game): Promise<string[]> => {
  await p.keeper.settled(game);
  return (await p.store.list()).map((e) => `${e.header.modeName} on ${e.header.mapName} · ${e.header.result} · ${e.header.ended} · ${e.header.kept ? "by hand" : "by itself"}`);
};

describe("a match's tape is kept as a file", () => {
  test("as it ends by its mode's own word: who played, how long, who won — and leaving its results keeps nothing more", async () => {
    const p = page();
    p.h.session.play(timed(2));
    const game = p.h.session.game;
    expect([p.h.session.screen, game.taping()?.steps, p.h.session.replays.can]).toEqual(["playing", 0, false]);
    play(p, 3);
    expect([p.h.session.screen, game.matchOver]).toEqual(["results", true]);
    const list = await kept(p, game);
    expect(list.length).toBe(1);
    expect(list[0]).toMatch(/^Team Deathmatch on Dust Yard · (Raiders won|Task Force won|A draw) · time · by itself$/);
    const [entry] = await p.store.list();
    expect(entry!.header).toMatchObject({ build: "0.1.0 (test)", mode: "tdm", map: "dust-yard", date: "2026-10-02T20:01:00Z", teams: ["Raiders", "Task Force"] });
    // Who was in it, and on which side: the player and a bot against two.
    expect(entry!.header.players.map((r) => `${r.bot ? "bot" : r.name}:${r.team}`).sort()).toEqual(["Player:0", "bot:0", "bot:1", "bot:1"]);
    expect(entry!.header.players.every((r) => r.name !== "" && game.sim.soldier(r.id)?.name === r.name)).toBe(true);
    expect(entry!.header.steps).toBeGreaterThanOrEqual(2 * TICK_RATE);
    expect(p.said).toEqual([`note Replay kept: Team Deathmatch on Dust Yard, ${entry!.header.steps >= 3 * TICK_RATE ? "0:03" : "0:02"}.`]);
    // Its file plays to the end it was kept at.
    const opened = await p.store.open(entry!.name);
    expect([opened.refused, opened.replay?.steps]).toEqual([undefined, entry!.header.steps]);
    // Left from its results: the file kept as it ended is the match.
    p.h.session.leave();
    expect(p.h.session.screen).toBe("menu");
    expect((await kept(p, game)).length).toBe(1);
  }, 60_000);

  test("a match left before its end is kept when it ran half a minute; a look round is not", async () => {
    const p = page();
    p.h.session.play({ map: mapById("dust-yard"), spawnProtection: 0 });
    const short = p.h.session.game;
    play(p, LEFT_LEAST - 5);
    p.h.session.leave();
    expect(await kept(p, short)).toEqual([]);
    p.h.session.play({ map: mapById("dust-yard"), spawnProtection: 0 });
    const long = p.h.session.game;
    play(p, LEFT_LEAST + 2);
    // Another match in its place leaves it too.
    p.h.session.restart();
    expect(await kept(p, long)).toEqual(["Sandbox on Dust Yard · Left after 0:32 · left · by itself"]);
    expect(p.said).toEqual(["note Replay kept: Sandbox on Dust Yard, 0:32."]);
  }, 60_000);

  test("a match kept by hand and left right after is one file, not two; left half a minute later, the longer tape is kept by itself too", async () => {
    const p = page();
    p.h.session.play({ map: mapById("dust-yard"), spawnProtection: 0 });
    const game = p.h.session.game;
    play(p, LEFT_LEAST + 10);
    // (Left while the file is still being written: counted as kept all the same.)
    const byHand = p.h.session.replays.keep();
    play(p, 5);
    p.h.session.leave();
    expect((await byHand).refused).toBeUndefined();
    expect(await kept(p, game)).toEqual(["Sandbox on Dust Yard · The first 0:40 ·  · by hand"]);
    p.h.session.play({ map: mapById("dust-yard"), spawnProtection: 0 });
    const longer = p.h.session.game;
    play(p, 10);
    await p.h.session.replays.keep();
    play(p, LEFT_LEAST + 1);
    p.h.session.leave();
    expect(await kept(p, longer)).toEqual(["Sandbox on Dust Yard · Left after 0:41 · left · by itself", "Sandbox on Dust Yard · The first 0:10 ·  · by hand", "Sandbox on Dust Yard · The first 0:40 ·  · by hand"]);
  }, 60_000);

  test("a sitting of several matches is one file: kept again as each ends, and when it is left in the middle of one", async () => {
    const p = page();
    p.h.session.play(timed(2));
    const game = p.h.session.game;
    play(p, 3);
    await p.keeper.settled(game);
    const first = (await p.store.list())[0]!;
    // Its pause runs out (three seconds), and the mode begins the next match by itself: play goes on in the same sitting.
    play(p, 2.5);
    expect([p.h.session.screen, game.matchOver]).toEqual(["playing", false]);
    play(p, 2);
    expect(p.h.session.screen).toBe("results");
    await p.keeper.settled(game);
    const second = await p.store.list();
    expect([second.length, second[0]!.header.steps > first.header.steps, second[0]!.header.ended]).toEqual([1, true, "time"]);
    // Left in the middle of the third, more than half a minute on: the sitting so far, and it had not ended.
    play(p, 4 + LEFT_LEAST);
    p.h.session.leave();
    await p.keeper.settled(game);
    const third = await p.store.list();
    expect([third.length, third[0]!.header.steps > second[0]!.header.steps]).toEqual([1, true]);
    expect(p.files.names.length).toBe(1);
  }, 60_000);

  test("only the last few are kept by themselves — as many as the setting says; none, and none is", async () => {
    const p = page(2);
    const games: Game[] = [];
    for (let i = 0; i < 4; i++) {
      p.h.session.play(timed(1));
      games.push(p.h.session.game);
      play(p, 2);
      await p.keeper.settled(p.h.session.game);
      p.h.session.leave();
    }
    expect((await p.store.list()).map((e) => e.header.date.slice(14, 16))).toEqual(["04", "03"]);
    p.bound = 0;
    p.said.length = 0;
    p.h.session.play(timed(1));
    const last = p.h.session.game;
    play(p, 2);
    await p.keeper.settled(last);
    expect([(await p.store.list()).length, p.said]).toEqual([2, []]);
    // By hand it is kept all the same, and stays.
    const saved = await p.h.session.replays.keep();
    expect([saved.refused, (await p.store.list()).map((e) => e.header.kept)]).toEqual([undefined, [true, false, false]]);
  }, 60_000);
});

describe("what cannot be kept is said", () => {
  test("a match whose state was written by hand has no tape: said once, as it would have been kept", async () => {
    const p = page();
    p.h.session.play(timed(2));
    const game = p.h.session.game;
    play(p, 1);
    expect(p.h.session.replays.can).toBe(true);
    // (A scene set through the debug channel: no input says what was done.)
    game.authority.soldier(game.localId)!.hp = 50;
    expect([p.h.session.replays.can, p.h.session.replays.watch(), game.tape()]).toEqual([false, false, null]);
    play(p, 2);
    expect(p.h.session.screen).toBe("results");
    p.h.session.leave();
    expect(await kept(p, game)).toEqual([]);
    expect(p.said).toEqual(["note This match cannot be replayed: its state was written by hand (the debug API), and a replay holds only what was played."]);
    expect((await p.h.session.replays.keep()).refused).toBe("No match is being played.");
  }, 60_000);

  test("a guest of a server elsewhere is told the tape is the server's; a tape that fills says so once", async () => {
    const p = page();
    const state = p.h.session.game.sim;
    const guest: TapedGame = { sim: state, tape: () => null, taping: () => ({ steps: 0, bytes: 0, full: false, lost: SERVERS_TAPE }) };
    p.keeper.began(guest);
    p.keeper.ended(guest);
    p.keeper.left(guest);
    expect(p.said).toEqual(["note This match is a server's: the server has its tape, not this page."]);
    expect(p.keeper.file(guest, true)).toEqual({ refused: SERVERS_TAPE });
    p.said.length = 0;
    let full = false;
    const long: TapedGame = { sim: state, tape: () => null, taping: () => ({ steps: 64 * 3600, bytes: 1, full, lost: null }) };
    p.keeper.began(long);
    p.keeper.frame(long);
    full = true;
    p.keeper.frame(long);
    p.keeper.frame(long);
    expect(p.said).toEqual(["warn This match's tape is full (1:00:00): what follows is not recorded."]);
    // A match that is not recorded at all (the menu's backdrop) has nothing to say.
    const none: TapedGame = { sim: state, tape: () => null, taping: () => null };
    p.keeper.began(none);
    p.keeper.ended(none);
    p.keeper.left(none);
    expect([p.said.length, p.keeper.file(none, true)]).toEqual([1, { refused: "This match is not recorded." }]);
    expect(await kept(p, p.h.session.game)).toEqual([]);
  });
});

describe("a match watched again", () => {
  test("from its results: its tape played in its place from its first tick — then that match again, or the menu", async () => {
    const p = page();
    p.h.session.play(timed(2));
    const match = p.h.session.game;
    play(p, 3);
    expect([p.h.session.screen, p.h.session.replays.can, p.h.session.replays.canPlayAgain]).toEqual(["results", true, false]);
    const steps = match.taping()!.steps;
    const kills = match.tape()!.marks.length;
    expect(p.h.session.replays.watch()).toBe(true);
    const replay = p.h.session.game;
    expect([match.disposed, replay === match, p.h.session.replaying, p.h.session.screen, replay.watching !== null, replay.watch?.length, replay.watch?.marks.length]).toEqual([true, false, true, "playing", true, steps, kills]);
    // A replay is recorded as nothing, and kept as nothing.
    expect([replay.taping(), p.h.session.replays.can, (await p.h.session.replays.keep()).refused]).toEqual([null, false, "This is a replay: there is nothing to record in it."]);
    play(p, 3);
    expect([replay.driver.playback!()!.over, replay.driver.playback!()!.differsAt, p.h.session.screen]).toEqual([true, -1, "results"]);
    expect((await kept(p, match)).length).toBe(1);
    // Again from its first tick; then a match like the one it came from.
    p.h.session.restart();
    expect([p.h.session.replaying, p.h.session.replays.canPlayAgain, p.h.session.game.driver.playback!()!.step]).toEqual([true, true, 0]);
    expect(p.h.session.replays.playAgain()).toBe(true);
    const again = p.h.session.game;
    expect([p.h.session.replaying, p.h.session.replays.canPlayAgain, again.sim.state.mode.id, again.sim.map.data.def.id, again.taping()?.steps, again.watching]).toEqual([false, false, "tdm", "dust-yard", 0, null]);
    // A tape of the store, watched from the menu: there is no match to go back to.
    p.h.session.leave();
    const [entry] = await p.store.list();
    const opened = await p.store.open(entry!.name);
    if (opened.refused !== undefined) throw new Error(opened.refused);
    expect(p.h.session.replays.watchTape(opened)).toBe(true);
    expect([p.h.session.replaying, p.h.session.replays.canPlayAgain, p.h.session.replays.playAgain(), p.h.session.game.watch?.marks.length]).toEqual([true, false, false, opened.marks.length]);
    p.h.session.leave();
    expect([p.h.session.screen, p.h.session.replaying, (await p.store.list()).length]).toEqual(["menu", false, 1]);
  }, 60_000);
});
