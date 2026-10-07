/**
 * A server's replays (docs/plan D23; server/taping.ts, server/replays.ts, server/admin/runs-replays.ts,
 * src/server/tape-send.ts): every match a dedicated server plays is recorded from its first tick and written to its
 * folder as it ends — rotated to the newest `sv.replays_keep` —; a player fetches the one it played over its link,
 * a piece at a time and never in a tick's way; a guest fetches only its own unless the operator allows any.
 */
import { describe, expect, test } from "bun:test";
import { consoleServer, texts, type TestClient } from "./server-console-fixtures";
import type { ReplayDisk } from "../server/replays";
import { TapeFetches } from "../src/client/net/tape-fetch";
import { mapById } from "../src/maps";
import { toBase64 } from "../src/net/base64";
import { TAPE_PIECE, type TapeMessage } from "../src/net/protocol";
import { headerOf, headText, isTapeName, TAPE_FILE_MOST } from "../src/replay/header";
import { decodeTape } from "../src/replay/tape";
import { TAPE_RATE, TAPES_RATE, TapeSending } from "../src/server/tape-send";
import { idleCommand, type Command } from "../src/sim/command";
import { playReplay } from "../src/sim/replay";
import { TICK_DT } from "../src/sim/types";

/** A folder of replays in memory: what a server writes and removes, as the disk would hold it. */
class MemoryDisk implements ReplayDisk {
  readonly files = new Map<string, Uint8Array>();
  names(): string[] {
    return [...this.files.keys()];
  }
  head(name: string, most: number): Uint8Array | null {
    return this.files.get(name)?.slice(0, most) ?? null;
  }
  size(name: string): number | null {
    return this.files.get(name)?.length ?? null;
  }
  async read(name: string): Promise<Uint8Array | null> {
    return this.files.get(name)?.slice() ?? null;
  }
  async write(name: string, bytes: Uint8Array): Promise<boolean> {
    this.files.set(name, bytes.slice());
    return true;
  }
  remove(name: string): boolean {
    return this.files.delete(name);
  }
}

/** A clock of dates that moves a minute a call: every sitting's file has a name of its own. */
function minutes(): () => Date {
  let n = 0;
  return () => new Date(Date.UTC(2026, 9, 7, 20, n++, 0));
}

/** The soldier the server says `client` is (its first state that names one). */
function youOf(client: TestClient): number {
  const said = client.inbox.find((m) => m.t === "state" && m.you !== undefined);
  if (!said || said.t !== "state") throw new Error("the server never said who the client is");
  return said.you!;
}

/** A player who runs, turns and fires, by the tick — and says how old its picture was (lag compensation's rewind). */
function playerCommand(step: number): Command {
  return { ...idleCommand(Math.atan2(Math.sin(step * 0.02), Math.cos(step * 0.015))), moveX: Math.cos(step * 0.011) > 0 ? 1 : -1, moveY: step % 180 < 90 ? 0 : 0.7, buttons: step % 50 < 12 ? 1 : 0 };
}

/** A server whose matches are short (`seconds` of Team Deathmatch), its folder in memory. */
function shortServer(seconds = 6, config: Record<string, unknown> = {}) {
  const disk = new MemoryDisk();
  const server = consoleServer({ mode: "tdm", map: "dust-yard", bots: "2v2", minutes: seconds / 60, ...config }, { replayDisk: () => disk, date: minutes() });
  return { ...server, disk };
}

/** Real seconds pass while `client` drives its soldier: its commands stamped for each tick the server makes next. */
function play(server: ReturnType<typeof shortServer>, client: TestClient, seconds: number): void {
  const me = youOf(client);
  const match = server.dedicated.match;
  for (let t = 0; t < seconds - 1e-9; t += TICK_DT) {
    const tick = match.steps + 1;
    client.send({ t: "cmd", tick, commands: [[me, playerCommand(tick)]], seen: tick - 3 });
    server.tick(TICK_DT * 1000);
    server.dedicated.advance(TICK_DT);
  }
}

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
    const read = decodeTape(bytes);
    if (read.refused !== undefined) throw new Error(read.refused);
    expect(read.problems).toEqual([]);
    expect(read.header).toMatchObject({ mode: "tdm", map: "dust-yard", ended: "time", date: "2026-10-07T20:00:00Z", kept: false });
    expect(read.header.players.map((p) => p.name)).toContain("Ada");
    expect(read.marks.some((m) => m.kind === "end")).toBe(true);
    // The tape is the networked match: replayed headless, every recorded hash holds, to the state the server stood in.
    const result = playReplay(read.replay, mapById);
    expect(result).toEqual({ ok: true, differsAt: -1, steps: read.replay.steps, final: read.replay.final });
    // (And the sitting's tape as it stands now ends where the server's match stands.)
    const now = server.dedicated.sitting.file();
    const later = now.refused === undefined ? decodeTape(now.bytes) : null;
    if (!later || later.refused !== undefined) throw new Error("no tape of the sitting");
    expect(later.replay.final).toBe(server.dedicated.match.sim.stateHash());
    expect(playReplay(later.replay, mapById).ok).toBe(true);
    // Ada's soldier was driven by her commands (not held still): they are in the tape.
    expect(read.replay.commands.filter(([, id]) => id === youOf(ada)).length).toBeGreaterThan(100);
    expect(server.log.some((l) => l.startsWith(`replays: ${name} written`))).toBe(true);
  }, 60_000);

  test("a sitting of several matches is one file, written again as each ends; a change of map begins another", async () => {
    const server = shortServer(4);
    const ada = server.join("Ada");
    // Two matches end (and the next begins after its intermission of ten seconds).
    play(server, ada, 4.5 + 10 + 4.5);
    await server.dedicated.replays.settled();
    expect(server.disk.files.size).toBe(1);
    const [first] = [...server.disk.files.keys()];
    expect(server.log.filter((l) => l.startsWith(`replays: ${first} written again`))).toHaveLength(1);
    const twice = decodeTape(server.disk.files.get(first!)!);
    expect(twice.refused === undefined && twice.marks.filter((m) => m.kind === "end").length).toBe(2);
    expect(server.run("changelevel dust-valley")[0]).toContain("Changing to");
    expect(server.dedicated.match.taping?.steps).toBe(0);
    await server.dedicated.replays.settled();
    // (The sitting that ended had been written as its last match ended: nothing more of it to write.)
    expect(server.disk.files.size).toBe(1);
  }, 60_000);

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

  test("the match being played is fetched as it stands — by whoever plays in it", async () => {
    const server = shortServer(60);
    const ada = server.join("Ada", { from: "10.0.0.1" });
    play(server, ada, 2);
    expect(texts(ada.console("replay_get"))[0]).toContain("Sending the match being played (0:02");
    play(server, ada, 2);
    const whole = fetched(ada).fetches.drain();
    expect(whole).toHaveLength(1);
    const read = decodeTape(whole[0]!.bytes);
    if (read.refused !== undefined) throw new Error(read.refused);
    expect(read.header.ended).toBe("");
    expect(playReplay(read.replay, mapById).ok).toBe(true);
    // (Nothing was written: no match has ended yet.)
    expect(server.disk.files.size).toBe(0);
    // The server's own terminal has no link to send a file over.
    expect(server.run("replay_get")[0]).toContain("sends a replay to a player");
  }, 60_000);
});

describe("a replay file on its way to a client", () => {
  test("in pieces on the reliable lane, at the client's share of the link — and every tick is made meanwhile", async () => {
    const server = shortServer(600);
    const ada = server.join("Ada");
    play(server, ada, 1);
    // A large file in the folder, as an earlier run of the server left it (its header the newest).
    const made = server.dedicated.sitting.file();
    if (made.refused !== undefined) throw new Error(made.refused);
    expect(server.run("replays").some((l) => l.includes("the match being played"))).toBe(true);
    const before = ada.inbox.length;
    expect(texts(ada.console("replay_get"))[0]).toContain("Sending");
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

  test("everyone's share is shared: three clients asking at once are sent no more than it, in turns", () => {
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

  test("what arrives is not trusted: a piece out of order, text that is no base64, a name or a size no replay has — given up, never thrown on", () => {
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
