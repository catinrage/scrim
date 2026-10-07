/**
 * A server's replay, fetched by its player (docs/plan D23; client/session/replays.ts, client/net/tape-fetch.ts,
 * ui/results.ts): the results of a match on a server that records it offer "Download the replay"; asked, the server's
 * console is sent `replay_get`, the file comes a piece at a time — the option says how far — and once whole it is in
 * the player's Replays, kept by hand. What the server refuses is said in its words. And the way on from a match's end
 * offers what fits where it is shown.
 */
import { describe, expect, test } from "bun:test";
import type { Game } from "../src/client/game";
import { ServerConsole } from "../src/client/net/server-console";
import { TapeFetches } from "../src/client/net/tape-fetch";
import { TapeKeeper } from "../src/client/replays/keeper";
import { MemoryTapes, ReplayStore } from "../src/client/replays/store";
import { SessionReplays } from "../src/client/session/replays";
import { mapById } from "../src/maps";
import { toBase64 } from "../src/net/base64";
import type { ConsoleRequest, TapeMessage } from "../src/net/protocol";
import { tapeName } from "../src/replay/header";
import { metaOf } from "../src/replay/meta";
import { TapeRecorder } from "../src/replay/recorder";
import { decodeTape, encodeTape } from "../src/replay/tape";
import { createMatch } from "../src/sim/recipe";
import type { ReplayRecipe } from "../src/sim/replay";
import { resultOptions, type ResultsEnv } from "../src/ui/results";

/** A server's replay file: a bot match of a few seconds, as a server writes one. */
async function serverFile(): Promise<Uint8Array> {
  const recipe: ReplayRecipe = { mode: "tdm", map: "dust-yard", bots: [2, 2], seed: 5 };
  const { sim } = createMatch({ ...recipe, map: mapById(recipe.map) });
  const recorder = new TapeRecorder(sim, recipe);
  for (let t = 0; t < 64 * 4; t++) {
    sim.step(new Map());
    recorder.record(new Map());
  }
  return await encodeTape(recorder.tape()!, metaOf({ sim }, "2026-10-07T20:00:00Z", "server build", 256, false, false));
}

/** A page whose match is on a server elsewhere that records it: what it sends the server, what it keeps. */
function remotePage(records = true) {
  const sent: ConsoleRequest[] = [];
  const admin = new ServerConsole((m) => void sent.push(m), { name: "Friday", mapHash: 1, players: 2, maxPlayers: 10, ...(records ? { replays: true } : {}) });
  const fetches = new TapeFetches();
  const game = { backdrop: false, remote: true, admin, driver: { fetches }, taping: () => null, tape: () => null } as unknown as Game;
  const files = new MemoryTapes();
  const store = new ReplayStore(files, { bound: () => 20 });
  const said: string[] = [];
  const keeper = new TapeKeeper({ store, build: "page build", note: (t) => void said.push(`note ${t}`), warn: (t) => void said.push(`warn ${t}`) });
  const replays = new SessionReplays(keeper, { game: () => game, plan: () => null, play: () => false });
  return { sent, admin, fetches, game, files, store, said, replays };
}

/** The pieces of `bytes` as the server sends them (transfer `id`). */
function pieces(bytes: Uint8Array, id = 1, size = 8192): TapeMessage[] {
  const name = tapeName({ date: "2026-10-07T20:00:00Z", mode: "tdm", map: "dust-yard" });
  const out: TapeMessage[] = [];
  for (let at = 0; at < bytes.length; at += size) out.push({ t: "tape", n: 0, id, name, size: bytes.length, at, data: toBase64(bytes.subarray(at, at + size)) });
  return out;
}

describe("Download the replay", () => {
  test("asked: the server is sent replay_get; the option says how far it has come; whole, it is in the player's Replays, kept by hand", async () => {
    const p = remotePage();
    expect([p.replays.canDownload, p.replays.downloaded]).toEqual([true, null]);
    expect(p.replays.download()).toBe(true);
    expect(p.sent.map((m) => m.line)).toEqual(["replay_get"]);
    expect(p.replays.downloaded).toBe("Asking the server…");
    // (Asked once while it is on its way.)
    expect(p.replays.download()).toBe(false);
    const file = await serverFile();
    const all = pieces(file, 1, Math.ceil(file.length / 2));
    p.fetches.take(all[0]!);
    expect(p.replays.downloaded).toMatch(/^Downloading… \d+ %$/);
    p.fetches.take(all[1]!);
    p.replays.frame(p.game);
    await Bun.sleep(0);
    await Bun.sleep(0);
    const [kept] = await p.store.list();
    expect(kept?.header).toMatchObject({ mode: "tdm", map: "dust-yard", kept: true, build: "server build" });
    expect((await decodeTape((await p.files.read(kept!.name))!)).refused).toBeUndefined();
    expect(p.replays.downloaded).toBe("In your Replays");
    expect(p.said).toEqual(["note Replay kept: Team Deathmatch on Dust Yard, from the server."]);
    // Kept: asking again does nothing.
    expect(p.replays.download()).toBe(false);
  });

  test("what the server refuses is said in its words, and it may be asked again; a server that keeps none offers nothing", async () => {
    const p = remotePage();
    p.replays.download();
    p.admin.take({ t: "console", n: 1, seq: 1, lines: [{ kind: "error", text: "You have not played in this match: there is nothing of yours to fetch yet." }] });
    expect(p.replays.downloaded).toBe("You have not played in this match: there is nothing of yours to fetch yet.");
    expect(p.replays.download()).toBe(true);
    // A file that came broken says so.
    p.fetches.take({ ...pieces(await serverFile())[0]!, data: "not base64!" });
    expect(p.replays.downloaded).toContain("broken");
    const none = remotePage(false);
    expect([none.replays.canDownload, none.replays.download()]).toEqual([false, false]);
  });
});

describe("the way on from a match's end", () => {
  const env = (o: Partial<ResultsEnv>): ResultsEnv => ({ remote: false, canWatch: false, watching: false, canPlayAgain: false, canDownload: false, downloaded: null, ...o });
  const labels = (o: Partial<ResultsEnv>): string[] => resultOptions(env(o)).map((x) => x.label);

  test("a match of the page's own: Play again, Watch the replay (when it has a tape), Main menu", async () => {
    expect(labels({})).toEqual(["Play again", "Main menu"]);
    expect(labels({ canWatch: true })).toEqual(["Play again", "Watch the replay", "Main menu"]);
  });

  test("a replay's own end: Watch again, Play again (a match like the one it came from), Main menu", async () => {
    expect(labels({ watching: true })).toEqual(["Watch again", "Main menu"]);
    expect(labels({ watching: true, canPlayAgain: true })).toEqual(["Watch again", "Play again", "Main menu"]);
  });

  test("a server elsewhere: its replay to download — the option says how it stands — and the way out", async () => {
    expect(labels({ remote: true })).toEqual(["Main menu"]);
    expect(labels({ remote: true, canDownload: true })).toEqual(["Download the replay", "Main menu"]);
    expect(labels({ remote: true, canDownload: true, downloaded: "Downloading… 40 %" })).toEqual(["Downloading… 40 %", "Main menu"]);
    expect(resultOptions(env({ remote: true, canDownload: true }))[0]!.id).toBe("download");
  });
});
