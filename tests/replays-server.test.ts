/**
 * A server's replays (docs/plan D23; server/taping.ts, server/replays.ts, server/admin/runs-replays.ts,
 * src/server/tape-send.ts): every match a dedicated server plays is recorded from its first tick and written to its
 * folder as it ends — rotated to the newest `sv.replays_keep` —; a player fetches the one it played over its link,
 * a piece at a time and never in a tick's way; a guest fetches only its own unless the operator allows any.
 */
import { describe, expect, test } from "bun:test";
import { texts, type TestClient } from "./server-console-fixtures";
import { play, queued, serverDice, shortServer, until, youOf } from "./server-replay-fixtures";
import { TapeFetches } from "../src/client/net/tape-fetch";
import { mapById } from "../src/maps";
import { toBase64 } from "../src/net/base64";
import { TAPE_PIECE, type TapeMessage } from "../src/net/protocol";
import { headerOf, headText, isTapeName, TAPE_FILE_MOST } from "../src/replay/header";
import { decodeTape } from "../src/replay/tape";
import { TAPE_RATE, TAPES_RATE, TapeSending } from "../src/server/tape-send";
import { playReplay } from "../src/sim/replay";
import { TICK_DT } from "../src/sim/types";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { replayDisk } from "../server/replay-disk";
import { ServerReplays } from "../server/replays";

/** Every piece of a replay file `client` was sent, put together. */
function fetched(client: TestClient): { readonly fetches: TapeFetches; readonly pieces: TapeMessage[] } {
  const fetches = new TapeFetches();
  const pieces = client.inbox.filter((m): m is TapeMessage => m.t === "tape");
  for (const piece of pieces) fetches.take(piece);
  return { fetches, pieces };
}

describe("a server records its matches", () => {
  test("from its first tick, a player's commands as the server ran them: written as the match ends, it replays to the server's own state", async () => {
    const server = shortServer(6);
    const ada = server.join("Ada");
    play(server, ada, 7);
    await server.dedicated.replays.settled();
    const files = [...server.disk.files];
    expect(files).toHaveLength(1);
    const [name, bytes] = files[0]!;
    expect(isTapeName(name)).toBe(true);
    const read = await decodeTape(bytes);
    if (read.refused !== undefined) throw new Error(read.refused);
    expect(read.problems).toEqual([]);
    expect(read.header).toMatchObject({ mode: "tdm", map: "dust-yard", ended: "time", date: "2026-10-07T20:00:00Z", kept: false });
    expect(read.header.players.map((p) => p.name)).toContain("Ada");
    expect(read.marks.some((m) => m.kind === "end")).toBe(true);
    // The tape is the networked match: replayed headless, every recorded hash holds, to the state the server stood in.
    const result = playReplay(read.replay, mapById);
    expect(result).toEqual({ ok: true, differsAt: -1, steps: read.replay.steps, final: read.replay.final });
    // (And the sitting's tape as it stands now ends where the server's match stands.)
    const now = await server.dedicated.sitting.file();
    const later = now.refused === undefined ? await decodeTape(now.bytes) : null;
    if (!later || later.refused !== undefined) throw new Error("no tape of the sitting");
    expect(later.replay.final).toBe(server.dedicated.match.sim.stateHash());
    expect(playReplay(later.replay, mapById).ok).toBe(true);
    // Ada's soldier was driven by her commands (not held still): they are in the tape.
    expect(read.replay.commands.filter(([, id]) => id === youOf(ada)).length).toBeGreaterThan(100);
    expect(server.log.some((l) => l.startsWith(`replays: ${name} written`))).toBe(true);
  }, 60_000);

  test("each match is a file of its own: the next one's tape begins at its first tick, and both replay to the server's own ends", async () => {
    const server = shortServer(4);
    const ada = server.join("Ada");
    // Two matches end (the next begins after an intermission of ten seconds); the second's intermission runs on.
    play(server, ada, 4 + 10 + 4 + 3);
    await server.dedicated.replays.settled();
    const names = [...server.disk.files.keys()].sort();
    expect(names).toHaveLength(2);
    const tapes = await Promise.all(names.map(async (n) => await decodeTape(server.disk.files.get(n)!)));
    for (const read of tapes) {
      if (read.refused !== undefined) throw new Error(read.refused);
      expect(read.header.ended).toBe("time");
      expect(read.marks.filter((m) => m.kind === "end")).toHaveLength(1);
      expect(playReplay(read.replay, mapById)).toMatchObject({ ok: true, differsAt: -1 });
    }
    const [first, second] = tapes as [Extract<(typeof tapes)[number], { replay: object }>, Extract<(typeof tapes)[number], { replay: object }>];
    // The first from its recipe, with its intermission; the second from the state its match began at — its first tick.
    expect([first.replay.start, first.replay.steps]).toEqual([undefined, 14 * 64]);
    expect(second.replay.start?.state.mode.state).toMatchObject({ match: 2, phase: "play" });
    // (Written as it ended: its intermission is still being recorded, and goes in its file as the next match begins.)
    expect(second.replay.steps).toBe(4 * 64);
    expect(server.log.filter((l) => l.includes(" written again "))).toHaveLength(1);
    expect(server.dedicated.match.taping?.steps).toBe(7 * 64);
  }, 60_000);

  test("each match's spread is keyed afresh as its tape begins: a finished match's file holds its own key, never the one in play", async () => {
    const server = shortServer(4, {}, { random: serverDice() });
    const ada = server.join("Ada");
    play(server, ada, 4 + 10 + 4 + 3);
    await server.dedicated.replays.settled();
    const [first, second] = await Promise.all([...server.disk.files.keys()].sort().map(async (n) => await decodeTape(server.disk.files.get(n)!)));
    if (first!.refused !== undefined || second!.refused !== undefined) throw new Error("not a replay");
    const keys = [first!.replay.recipe.salt, second!.replay.start?.state.salt, server.dedicated.match.sim.state.salt];
    expect(keys.every((k) => Array.isArray(k) && k.length > 0)).toBe(true);
    expect(JSON.stringify(keys[0])).not.toBe(JSON.stringify(keys[1]));
    // (The second match's tape is still the one being recorded: the key in play is its own.)
    expect(keys[2]).toEqual(keys[1]);
    for (const read of [first!, second!]) expect(playReplay(read.replay, mapById)).toMatchObject({ ok: true, differsAt: -1 });
  }, 60_000);

  test("a restart writes two tapes: the match it cut short, and the one it began", async () => {
    const server = shortServer(6);
    const ada = server.join("Ada");
    play(server, ada, 3);
    expect(server.run("mp.restartgame 0").join()).toContain("restart");
    play(server, ada, 7);
    await server.dedicated.replays.settled();
    const names = [...server.disk.files.keys()].sort();
    expect(names).toHaveLength(2);
    const [cut, whole] = await Promise.all(names.map(async (n) => await decodeTape(server.disk.files.get(n)!)));
    if (cut!.refused !== undefined || whole!.refused !== undefined) throw new Error("not a replay");
    expect([cut!.header.ended, cut!.header.result]).toEqual(["restarted", "Restarted after 0:03"]);
    expect([whole!.header.ended, whole!.replay.start !== undefined]).toEqual(["time", true]);
    for (const read of [cut!, whole!]) expect(playReplay(read.replay, mapById)).toMatchObject({ ok: true, differsAt: -1 });
  }, 60_000);

  test("a server that never changes map records every match for as long as it runs: an hour and more", async () => {
    const server = shortServer(10 * 60, { bots: "1v1", idle: "run", replaysKeep: 50 });
    server.pass(65 * 60);
    await server.dedicated.replays.settled();
    // Six matches of ten minutes, each with its intermission: six files, every one a whole match.
    const reads = await Promise.all([...server.disk.files.values()].map((b) => decodeTape(b)));
    expect(reads.map((r) => r.refused ?? r.header.ended)).toEqual(Array.from({ length: 6 }, () => "time"));
    // The seventh, under way after the hour, is recorded too.
    expect(server.dedicated.match.taping).toMatchObject({ full: false, lost: null });
    expect(server.dedicated.match.taping!.steps).toBeGreaterThan(0);
    const last = reads.at(-1)!;
    if (last.refused !== undefined) throw new Error(last.refused);
    expect(playReplay(last.replay, mapById)).toMatchObject({ ok: true, differsAt: -1 });
  }, 180_000);

  test("rotated: only the newest sv.replays_keep stay; 0 writes none", async () => {
    const server = shortServer(3, { replaysKeep: 2 });
    for (let sitting = 0; sitting < 3; sitting++) {
      const p = server.join(`P${sitting}`);
      play(server, p, 3.5);
      server.run(`changelevel ${sitting % 2 === 0 ? "dust-valley" : "dust-yard"} tdm`);
    }
    await server.dedicated.replays.settled();
    const names = [...server.disk.files.keys()].sort();
    expect(names).toHaveLength(2);
    // (The oldest went: the sittings began at 20:00, 20:01 and 20:02 by the test's clock.)
    expect(names.every((n) => !n.startsWith("20261007-200000"))).toBe(true);
    expect(server.dedicated.replays.all.map((t) => t.name).sort()).toEqual(names);
    expect(server.run("sv.replays_keep 0")[0]).toContain("no replay is written");
    const p = server.join("Late");
    play(server, p, 3.5);
    await server.dedicated.replays.settled();
    expect(server.disk.files.size).toBe(2);
    expect(server.run("sv.replays_keep 1001")[0]).toContain("0 to 1000");
  }, 60_000);

  test("its console lists them; each player sees its own — any, where the operator allows it", async () => {
    const server = shortServer(3);
    const ada = server.join("Ada", { from: "10.0.0.1" });
    play(server, ada, 3.5);
    server.run("changelevel dust-valley tdm");
    const bob = server.join("Bob", { from: "10.0.0.2" });
    play(server, bob, 3.5);
    await server.dedicated.replays.settled();
    const all = server.run("replays");
    expect(all.filter((l) => l.startsWith("#"))).toHaveLength(2);
    expect(all.join("\n")).toContain("Team Deathmatch on Dust Valley");
    // Bob played only on Dust Valley: the first sitting is not his to see, or to fetch.
    const his = texts(bob.console("replays"));
    expect(his.filter((l) => l.startsWith("#"))).toEqual([expect.stringContaining("Dust Valley")]);
    const other = texts(bob.console("replay_get 2"));
    expect(other[0]).toContain('No replay of yours is "2"');
    // His own comes, a piece at a time.
    expect(texts(bob.console("replay_get 1"))[0]).toContain("Sending Team Deathmatch on Dust Valley");
    await server.dedicated.replays.settled();
    await Bun.sleep(0);
    server.pass(3);
    const got = fetched(bob);
    const whole = got.fetches.drain();
    expect(whole).toHaveLength(1);
    expect(whole[0]!.bytes).toEqual(server.disk.files.get(whole[0]!.name)!);
    // The operator lets anyone fetch any.
    expect(server.run("sv.replays_public 1")[0]).toContain("anyone may fetch any replay");
    expect(texts(bob.console("replay_get 2"))[0]).toContain("Sending Team Deathmatch on Dust Yard");
  }, 60_000);

  test("the match being played: a guest fetches it once it has ended — not while it is played —, its operator at any time", async () => {
    const server = shortServer(6);
    const ada = server.join("Ada", { from: "10.0.0.1" });
    const op = server.join("Op", { from: "10.0.0.9", token: "sesame" });
    play(server, ada, 2);
    // (In play its tape is the whole of it — where everyone is, the spread's key: not a guest's to have.)
    expect(texts(ada.console("replay_get"))[0]).toContain("still being played");
    expect(texts(ada.console("replays")).join("\n")).toContain("fetched once it ends");
    expect(texts(op.console("replay_get"))[0]).toContain("Sending the match being played (0:02");
    await until(() => queued(server), "the match's tape on its way to its operator");
    play(server, ada, 1);
    const early = fetched(op).fetches.drain();
    expect(early).toHaveLength(1);
    const read = await decodeTape(early[0]!.bytes);
    if (read.refused !== undefined) throw new Error(read.refused);
    expect(read.header.ended).toBe("");
    expect(playReplay(read.replay, mapById).ok).toBe(true);
    // Its end: the guest's turn (its results' "Download the replay").
    play(server, ada, 3.5);
    expect(texts(ada.console("replay_get"))[0]).toContain("Sending the match being played");
    await until(() => queued(server), "the match's tape on its way to its player");
    play(server, ada, 1);
    const own = fetched(ada).fetches.drain();
    expect(own).toHaveLength(1);
    expect((await decodeTape(own[0]!.bytes)).header?.ended).toBe("time");
    // The server's own terminal has no link to send a file over.
    expect(server.run("replay_get")[0]).toContain("sends a replay to a player");
  }, 60_000);
});

describe("a replay file on its way to a client", () => {
  test("in pieces on the reliable lane, at the client's share of the link — and every tick is made meanwhile", async () => {
    const server = shortServer(600);
    // (The operator: it may have the match while it is played.)
    const ada = server.join("Ada", { token: "sesame" });
    play(server, ada, 1);
    // A large file in the folder, as an earlier run of the server left it (its header the newest).
    const made = await server.dedicated.sitting.file();
    if (made.refused !== undefined) throw new Error(made.refused);
    expect(server.run("replays").some((l) => l.includes("the match being played"))).toBe(true);
    const before = ada.inbox.length;
    expect(texts(ada.console("replay_get"))[0]).toContain("Sending");
    await until(() => queued(server), "the match's tape on its way");
    const steps = server.dedicated.match.steps;
    // A second of real time: the share it may have, and not a tick fewer.
    for (let t = 0; t < 64; t++) {
      server.tick(TICK_DT * 1000);
      expect(server.dedicated.advance(TICK_DT)).toBe(1);
    }
    expect(server.dedicated.match.steps).toBe(steps + 64);
    const pieces = ada.inbox.slice(before).filter((m): m is TapeMessage => m.t === "tape");
    const size = pieces[0]?.size ?? 0;
    expect(size).toBeGreaterThan(0);
    const sent = pieces.reduce((n, p) => n + Math.ceil((p.data.length * 3) / 4), 0);
    expect(sent).toBeLessThanOrEqual(Math.max(TAPE_RATE * 1.3, size));
    expect(pieces.every((p) => p.data.length <= Math.ceil(TAPE_PIECE / 3) * 4)).toBe(true);
    // In order, each where the last ended.
    let at = 0;
    for (const p of pieces) {
      expect(p.at).toBe(at);
      at += Math.round((p.data.length * 3) / 4) - (p.data.endsWith("==") ? 2 : p.data.endsWith("=") ? 1 : 0);
    }
  }, 60_000);

  test("everyone's share is shared: three clients asking at once are sent no more than it, in turns", async () => {
    const sending = new TapeSending<string>();
    const big = new Uint8Array(400 * 1024).map((_, i) => i * 7);
    for (const who of ["a", "b", "c"]) expect(typeof sending.queue(who, "20261007-200000-tdm-dust-yard.scrim-replay", big)).toBe("number");
    expect(sending.queue("a", "x", big)).toBeTypeOf("number");
    expect(sending.queue("a", "x", big)).toEqual({ refused: expect.stringContaining("on their way") });
    const got = new Map<string, number>();
    for (let t = 0; t < 64; t++) sending.pump(TICK_DT, (seat, piece) => got.set(seat, (got.get(seat) ?? 0) + Math.floor((piece.data.length * 3) / 4)), () => true);
    const total = [...got.values()].reduce((a, b) => a + b, 0);
    expect(total).toBeLessThanOrEqual(TAPES_RATE * 1.3);
    expect(total).toBeGreaterThan(TAPES_RATE * 0.6);
    for (const who of ["a", "b", "c"]) expect(got.get(who)!).toBeGreaterThan(TAPES_RATE / 6);
    // One that has gone takes its own with it.
    sending.pump(TICK_DT, () => {}, (seat) => seat !== "a");
    expect(sending.sending("a")).toBe(false);
  });

  test("what arrives is not trusted: a piece out of order, text that is no base64, a name or a size no replay has — given up, never thrown on", async () => {
    const name = "20261007-200000-tdm-dust-yard.scrim-replay";
    const bytes = new Uint8Array(20_000).map((_, i) => i % 251);
    const piece = (at: number, size: number, more: Partial<TapeMessage> = {}): TapeMessage => ({ t: "tape", n: 1, id: 1, name, size: bytes.length, at, data: toBase64(bytes.subarray(at, at + size)), ...more });
    const ok = new TapeFetches();
    ok.take(piece(0, 8192));
    expect(ok.latest).toMatchObject({ got: 8192, done: false });
    ok.take(piece(8192, 8192));
    ok.take(piece(16384, 3616));
    expect(ok.drain()).toEqual([{ name, bytes }]);
    expect(ok.latest).toMatchObject({ done: true, got: bytes.length });
    for (const [what, pieces] of [
      ["out of order", [piece(0, 8192), piece(9000, 100)]],
      ["no base64", [piece(0, 8192), { ...piece(8192, 10), data: "!!!!" }]],
      ["more than its size", [piece(0, 8192), piece(8192, 8192), piece(16384, 3616), { ...piece(19999, 1), at: 20_000 }]],
      ["a path for a name", [{ ...piece(0, 10), name: "../../evil.scrim-replay" }]],
      ["a size no replay has", [{ ...piece(0, 10), size: TAPE_FILE_MOST + 1 }]],
    ] as const) {
      const f = new TapeFetches();
      for (const p of pieces) f.take(p as TapeMessage);
      expect({ what, whole: f.drain().filter((t) => t.bytes.length !== bytes.length).length }).toEqual({ what, whole: 0 });
      if (what !== "more than its size") expect({ what, refused: f.latest?.refused }).toEqual({ what, refused: expect.stringContaining("broken") });
    }
    const refused = new TapeFetches();
    refused.take({ t: "tape", n: 1, id: 9, name, size: 0, at: 0, data: "", refused: "The replay could not be read on the server." });
    expect(refused.latest).toEqual({ name, size: 0, got: 0, done: false, refused: "The replay could not be read on the server." });
    expect(headerOf(headText(new Uint8Array(0)))).toBeNull();
  });
});

describe("the server's folder", () => {
  test("only a name the server makes is ever a path; a file that is no replay is not listed, whatever its name", async () => {
    const dir = await mkdtemp(join(tmpdir(), "scrim-server-replays-"));
    try {
      const disk = replayDisk(dir);
      expect(await disk.write("../evil.scrim-replay", new Uint8Array(3))).toBe(false);
      expect(await disk.write("notes.txt", new Uint8Array(3))).toBe(false);
      expect([disk.remove("../replays"), disk.size("/etc/passwd"), await disk.read("..\\x.scrim-replay")]).toEqual([false, null, null]);
      // What lies in the folder already: a stray file, a replay's name over no replay, and a replay.
      await writeFile(join(dir, "notes.txt"), "hello");
      await writeFile(join(dir, "20261001-120000-dm-dust-yard.scrim-replay"), "no header here");
      const server = shortServer(3);
      play(server, server.join("Ada"), 3.5);
      await server.dedicated.replays.settled();
      const [name, bytes] = [...server.disk.files][0]!;
      await writeFile(join(dir, name!), bytes!);
      const replays = new ServerReplays(disk, { keep: () => 5, log: () => {} });
      expect(replays.all.map((t) => t.name)).toEqual([name]);
      expect([replays.find("../../etc/passwd"), replays.find("notes"), replays.find("1")?.name]).toEqual([null, null, name]);
      expect(await replays.read(replays.all[0]!)).toEqual(bytes!);
      // Written by the server: a name of its own making, in the folder and nowhere else.
      const header = replays.all[0]!.header;
      const made = replays.write(bytes!, { ...header, date: "2026-10-07T21:00:00Z" }, null, new Set(["a"]));
      await replays.settled();
      expect(made).toBe("20261007-210000-tdm-dust-yard.scrim-replay");
      expect((await readdir(dir)).sort()).toEqual([made!, name, "20261001-120000-dm-dust-yard.scrim-replay", "notes.txt"].sort());
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

