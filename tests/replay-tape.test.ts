/**
 * A replay as a file a player keeps (src/replay/: header.ts, commands.ts,
 * tape.ts, recorder.ts; docs/plan D23): the tape a match's recorder holds —
 * its commands packed, its marks — written under a header that says what it
 * is, and read back as untrusted data: what was written comes back to the
 * bit, and anything else is refused with a sentence, never thrown on.
 */
import { describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { PackedCommands, unpackCommands } from "../src/replay/commands";
import { bodyStart, headerOf, headText, isTapeName, lengthText, sumOf, tapeName, TAPE_FILE_MOST, TAPE_FORMAT, type TapeHeader } from "../src/replay/header";
import { TapeRecorder } from "../src/replay/recorder";
import { resultOf, unfinished } from "../src/replay/result";
import { gzip } from "../src/replay/gzip";
import { decodeTape, encodeTape, headerProblems, reheadTape, replayOf, type TapeMeta } from "../src/replay/tape";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import { contentHash } from "../src/sim/content";
import { createMatch } from "../src/sim/recipe";
import { engineFingerprint, playReplay, REPLAY_FORMAT, ReplayRecorder, type CommandEntry, type ReplayRecipe } from "../src/sim/replay";
import type { CommandSet, Sim } from "../src/sim/sim";
import { TICK_RATE } from "../src/sim/types";

const NONE: CommandSet = new Map();
const META: TapeMeta = { build: "0.1.0 (test, 2026-10-02)", modeName: "Team Deathmatch", mapName: "Dust Yard", teams: ["Raiders", "Task Force"], players: [{ id: 1, name: "Ada", team: 0, bot: false }, { id: 2, name: "Viper", team: 1, bot: true }], date: "2026-10-02T20:13:45Z", ended: "time", winner: 1, result: "Task Force won", kept: false };

/** A player who runs, turns its aim every step, fires, reloads, pings and holds a plan up, by the step. */
function playerCommand(step: number): Command {
  const c: Command = { ...idleCommand(0), aimAngle: Math.atan2(Math.sin(step * 0.021), Math.cos(step * 0.017)), aimDist: 6 + 3 * Math.sin(step * 0.05), moveX: Math.cos(step * 0.013) > 0 ? 1 : -1, moveY: step % 200 < 100 ? 0 : 0.7071067811865476 };
  if (step % 64 < 20) c.buttons = BUTTON.Fire;
  if (step % 300 === 7) c.buttons = BUTTON.Reload;
  if (step % 250 === 3) c.slot = 1 + (step % 3);
  if (step % 400 === 9) c.aimZ = 1.25;
  if (step % 500 === 11) c.ping = { kind: 0, x: 12.5, y: 8.25, target: -1 };
  if (step % 700 > 650) c.build = { def: 1, turn: 3 };
  if (step % 90 === 0) c.rewind = 2.5;
  return c;
}

/** A match with a player in it, recorded by a tape recorder for `steps` steps. */
function taped(steps: number, drive: (sim: Sim, step: number, me: number) => CommandSet = (_sim, step, me) => new Map([[me, playerCommand(step)]]), limits?: { steps: number; bytes: number }): { recorder: TapeRecorder; sim: Sim; recipe: ReplayRecipe } {
  const recipe: ReplayRecipe = { mode: "tdm", map: "dust-yard", bots: [2, 3], seed: 21, options: { spawnProtection: 0, players: [{ name: "Ada", team: 0 }] } };
  const { sim, players } = createMatch({ ...recipe, map: mapById(recipe.map) });
  const recorder = new TapeRecorder(sim, recipe, limits);
  for (let step = 1; step <= steps; step++) {
    const commands = drive(sim, step, players[0]!);
    sim.step(commands);
    recorder.record(commands);
  }
  return { recorder, sim, recipe };
}

describe("a tape's commands, packed", () => {
  test("what a recorder is given comes back key for key, each number to the bit — in a fifth of the list's JSON", async () => {
    const packed = new PackedCommands();
    const entries: CommandEntry[] = [];
    const add = (step: number, soldier: number, command: Command | null): void => {
      // (As a recorder hands it over: the command's JSON image.)
      const image = command === null ? null : (JSON.parse(JSON.stringify(command)) as Command);
      entries.push([step, soldier, image]);
      packed.add(step, soldier, image);
    };
    for (let step = 1; step <= 2000; step++) {
      add(step, 3, playerCommand(step));
      if (step % 7 === 0) add(step, 9, { ...idleCommand(step * 0.1), moveX: step % 2 === 0 ? 0.25 : -1e-7 });
      if (step === 900) add(step, 9, null);
      if (step === 950) add(step, 9, idleCommand(1));
    }
    // What JSON has no word for is null in a command's image; a key of tomorrow's travels as it is.
    add(2001, 4, { ...idleCommand(0), moveX: Number.NaN, aimDist: Number.POSITIVE_INFINITY, judged: 12345678901, note: "späť", deep: { a: [1, { b: null }] } } as unknown as Command);
    add(2002, 4, { ...idleCommand(0), moveX: -0, aimDist: 2 ** 40 + 0.5 } as Command);
    const back = unpackCommands(packed.bytes(), 2002);
    expect(back).toEqual(entries);
    expect(back.map(([, , c]) => (c ? Object.keys(c).join() : ""))).toEqual(entries.map(([, , c]) => (c ? Object.keys(c).join() : "")));
    for (const [i, [, , c]] of back.entries()) if (c) expect(Object.is(c.aimAngle, entries[i]![2]!.aimAngle)).toBe(true);
    expect(packed.list()).toEqual(entries);
    expect(packed.count).toBe(entries.length);
    const json = JSON.stringify(entries).length;
    expect(packed.size).toBeLessThan(json / 4.5);
    // A soldier turning its aim is some twenty bytes a step.
    expect(packed.size / entries.length).toBeLessThan(26);
  });

  test("a command that fits no frame travels as the value it is: more keys than a mask has bits, a key that is no plain word", async () => {
    const packed = new PackedCommands();
    const wide = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, i])) as unknown as Command;
    const odd = { ...idleCommand(0), "ключ": 1, ["__proto__"]: 2 } as unknown as Command;
    packed.add(1, 1, wide);
    packed.add(2, 1, idleCommand(0.5));
    packed.add(3, 2, JSON.parse(JSON.stringify(odd)) as Command);
    packed.add(3, 1, idleCommand(0.75));
    expect(packed.list()).toEqual([[1, 1, wide], [2, 1, idleCommand(0.5)], [3, 2, JSON.parse(JSON.stringify(odd)) as Command], [3, 1, idleCommand(0.75)]]);
  });

  test("bytes that are no command log are refused, saying what is wrong: cut short, out of step, a key the tape never named", async () => {
    const packed = new PackedCommands();
    for (let step = 1; step <= 50; step++) packed.add(step, 1, playerCommand(step));
    const bytes = packed.bytes();
    expect(() => unpackCommands(bytes.subarray(0, bytes.length - 3), 50)).toThrow();
    expect(() => unpackCommands(bytes, 49)).toThrow("a command out of step");
    // (Format 2's entries come after their length, its values after them; format 1's are one stream, values among them.)
    for (const format of [1, 2] as const) {
      const framed = (entries: number[]): Uint8Array => new Uint8Array(format === 1 ? entries : [entries.length, ...entries]);
      expect(() => unpackCommands(framed([1, 1, 2, 0]), 10, format)).toThrow("a command that stands to none before it");
      expect(() => unpackCommands(framed([1, 1, 1, 1, 5]), 10, format)).toThrow("a key the tape has not named");
      expect(() => unpackCommands(framed([1, 1, 9]), 10, format)).toThrow("an entry of no kind");
      expect(() => unpackCommands(framed([0, 1, 0]), 10, format)).toThrow("a command out of step");
      expect(() => unpackCommands(framed([1, 1, 1, 0xff, 0xff, 0xff, 0x7f]), 10, format)).toThrow("too many keys");
    }
    // Format 2: a key's unit no grid has; values past the last command's.
    expect(() => unpackCommands(new Uint8Array([9, 1, 1, 1, 1, 0, 1, 0x78, 31, 1, 0]), 10, 2)).toThrow("a unit no grid has");
    expect(unpackCommands(new Uint8Array([9, 1, 1, 1, 1, 0, 1, 0x78, 0, 1, 0]), 10, 2)).toEqual([[1, 1, { x: 0 } as unknown as Command]]);
    expect(() => unpackCommands(new Uint8Array([9, 1, 1, 1, 1, 0, 1, 0x78, 0, 1, 0, 2, 4]), 10, 2)).toThrow("more values than its commands have");
    // No bytes at all: no commands (a bot match).
    expect(unpackCommands(new Uint8Array(0), 10)).toEqual([]);
    // Rubbish never loops and never reads past its end: it throws, or — by chance a log — answers entries.
    let x = 7;
    for (let round = 0; round < 300; round++) {
      const junk = new Uint8Array(1 + (round % 97));
      for (let i = 0; i < junk.length; i++) junk[i] = (x = (Math.imul(x, 1103515245) + 12345) >>> 0) >>> 24;
      try {
        expect(Array.isArray(unpackCommands(junk, 1000))).toBe(true);
      } catch (err) {
        expect((err as Error).name).toBe("WireFault");
      }
    }
  });
});

describe("a replay file", () => {
  test("a recorded match written and read: the header says what it is, the replay is the recorder's own, and it plays to every hash", async () => {
    const { recorder, sim } = taped(64 * 12);
    const tape = recorder.tape()!;
    const bytes = await encodeTape(tape, META);
    const header = headerOf(headText(bytes))!;
    expect(header).toEqual({
      scrim: "replay",
      format: TAPE_FORMAT,
      tape: REPLAY_FORMAT,
      build: META.build,
      engine: engineFingerprint(),
      content: (contentHash() >>> 0).toString(16).padStart(8, "0"),
      mode: "tdm",
      modeName: "Team Deathmatch",
      map: "dust-yard",
      mapName: "Dust Yard",
      teams: META.teams,
      players: META.players,
      date: META.date,
      steps: 64 * 12,
      ended: "time",
      winner: 1,
      result: "Task Force won",
      kept: false,
      bytes: bytes.length - bodyStart(bytes),
      sum: header.sum,
    });
    // The header is the file's first line, as text anyone can read.
    expect(new TextDecoder().decode(bytes.subarray(0, 18))).toBe('{"scrim":"replay",');
    const read = await decodeTape(bytes);
    if (read.refused !== undefined) throw new Error(read.refused);
    expect(read.header).toEqual(header);
    expect(read.problems).toEqual([]);
    expect(read.replay).toEqual(recorder.replay()!);
    expect(read.replay).toEqual(replayOf(tape));
    expect(read.marks).toEqual([...tape.marks]);
    expect(read.replay.final).toBe(sim.stateHash());
    expect(playReplay(read.replay, mapById)).toEqual({ ok: true, differsAt: -1, steps: 64 * 12, final: sim.stateHash() });
    // Twelve seconds of a player who never rests its aim: about twenty bytes a step, and nothing for the five bots.
    expect(read.replay.commands.length).toBe(64 * 12);
    expect(bytes.length).toBeLessThan(64 * 12 * 26 + 2500);
    // The same match recorded the plain way (a list of commands) is the same replay.
    const plain = (() => {
      const made = createMatch({ ...tape.recipe, map: mapById(tape.recipe.map) });
      const list = new ReplayRecorder(made.sim, tape.recipe);
      for (let step = 1; step <= 64 * 12; step++) {
        const commands = new Map([[made.players[0]!, playerCommand(step)]]);
        made.sim.step(commands);
        list.record(commands);
      }
      return list.replay();
    })();
    expect(read.replay).toEqual(plain);
  }, 60_000);

  test("a bot match is its recipe, its hashes and its marks: a few kilobytes for minutes of five against five", async () => {
    const recipe: ReplayRecipe = { mode: "tdm", map: "dust-yard", bots: [5, 5], seed: 4, options: { spawnProtection: 0 } };
    const { sim } = createMatch({ ...recipe, map: mapById(recipe.map) });
    const recorder = new TapeRecorder(sim, recipe);
    for (let step = 1; step <= 64 * 40; step++) {
      sim.step(NONE);
      recorder.record(NONE);
    }
    const tape = recorder.tape()!;
    expect(tape.packed.length).toBe(0);
    // Its kills are marked, each at its step, in order; the dead and their killers are soldiers of the match.
    const kills = tape.marks.filter((m) => m.kind === "kill");
    expect(kills.length).toBeGreaterThan(2);
    expect(kills.every((m, i) => m.step >= 1 && m.step <= 64 * 40 && (i === 0 || m.step >= kills[i - 1]!.step) && sim.soldier(m.b) !== undefined)).toBe(true);
    const bytes = await encodeTape(tape, { ...META, ended: "", winner: -1, result: "" });
    expect(bytes.length).toBeLessThan(2500);
    const read = await decodeTape(bytes);
    expect(read.refused).toBeUndefined();
    expect(playReplay(read.replay!, mapById).ok).toBe(true);
  }, 60_000);

  test("what is no replay is refused with a sentence: another format, a file cut short, changed bytes, rubbish, an absurd size", async () => {
    const { recorder } = taped(64 * 3);
    const bytes = await encodeTape(recorder.tape()!, META);
    const start = bodyStart(bytes);
    const header = headerOf(headText(bytes))!;
    const withHeader = (change: Partial<TapeHeader> | Record<string, unknown>, body = bytes.subarray(start)): Uint8Array => {
      const line = new TextEncoder().encode(`${JSON.stringify({ ...header, ...change })}\n`);
      const out = new Uint8Array(line.length + body.length);
      out.set(line);
      out.set(body, line.length);
      return out;
    };
    const refusal = async (file: Uint8Array): Promise<string> => {
      const read = await decodeTape(file);
      if (read.refused === undefined) throw new Error("it was read as a replay");
      return read.refused;
    };
    expect(await refusal(new Uint8Array(0))).toBe("This is not a replay file: it does not begin with a replay's header.");
    expect(await refusal(new TextEncoder().encode("{}\n"))).toContain("not a replay file");
    expect(await refusal(new TextEncoder().encode(JSON.stringify(recorder.replay())))).toContain("not a replay file");
    expect(await refusal(new Uint8Array(TAPE_FILE_MOST + 1))).toBe("This file is 32 MB: a replay is 32 MB at most.");
    expect(await refusal(withHeader({ format: 9 }))).toBe(`It is a replay file of format 9; this build reads format ${TAPE_FORMAT}.`);
    expect(await refusal(withHeader({ tape: 7 }))).toBe(`Its tape is of format 7; this build plays format ${REPLAY_FORMAT}.`);
    expect(await refusal(bytes.subarray(0, bytes.length - 100))).toBe(`This replay file is cut short: ${header.bytes - 100} of its ${header.bytes} bytes are there.`);
    expect(await refusal(bytes.subarray(0, start))).toContain("cut short: 0 of");
    expect(await refusal(new Uint8Array([...bytes, 0]))).toContain("holds more than its header says");
    const flipped = bytes.slice();
    flipped[start + 40] = flipped[start + 40]! ^ 0x55;
    expect(await refusal(flipped)).toBe("This replay file is damaged: its bytes are not the ones that were written.");
    // A header that is not one: a field of another shape, a name with a path in it, a line longer than a header's.
    for (const bad of [{ steps: -1 }, { mode: "../x" }, { map: "A" }, { engine: "xyz" }, { players: "all" }, { date: "yesterday" }, { kept: "yes" }, { teams: Array.from({ length: 90 }, () => "x") }, { build: 3 }]) expect(await refusal(withHeader(bad))).toContain("not a replay file");
    expect(await refusal(withHeader({ result: "x".repeat(5000) }))).toContain("not a replay file");
    // A body that is not the tape its header says, with a sum that is right: refused where it is read, not thrown on.
    for (const body of [new Uint8Array([0]), new Uint8Array([4, 110, 117, 108, 108, 0, 0, 0, 0, 0, 0]), new Uint8Array(64).fill(0xff), new TextEncoder().encode("\u0002{}\u0000\u0000\u0000\u0000\u0000\u0000")]) {
      // (Not gzipped: it does not inflate. Gzipped: its parts are read, and refused.)
      expect(await refusal(withHeader({ bytes: body.length, sum: sumOf(body) }, body))).toBe("This replay file is damaged: its body does not inflate to a replay.");
      const zipped = await gzip(body);
      expect(await refusal(withHeader({ bytes: zipped.length, sum: sumOf(zipped) }, zipped))).toMatch(/^This replay file is damaged \(/);
    }
    // The header names another match than the tape holds.
    expect(await refusal(withHeader({ map: "depot" }))).toBe("This replay file is damaged (its header names another match than its tape).");
    // Every cut of it, and every byte of it changed: refused or — the header's print alone changed — read; never thrown on.
    for (let cut = 0; cut < bytes.length; cut += 37) expect(typeof (await decodeTape(bytes.subarray(0, cut))).refused).toBe("string");
    for (let at = 0; at < bytes.length; at += 53) {
      const changed = bytes.slice();
      changed[at] = changed[at]! ^ 0x21;
      const read = await decodeTape(changed);
      if (at >= start) expect(read.refused).toBe("This replay file is damaged: its bytes are not the ones that were written.");
      else expect(read.refused === undefined || typeof read.refused === "string").toBe(true);
    }
  }, 60_000);

  test("a tape another build's sim or other content made is named as such, from its header alone", async () => {
    const { recorder } = taped(64);
    const tape = recorder.tape()!;
    const other = await decodeTape(await encodeTape({ ...tape, content: "0badf00d" }, { ...META, build: "0.0.9 (old)" }));
    if (other.refused !== undefined) throw new Error(other.refused);
    expect(other.problems).toEqual([expect.stringContaining("It was recorded by build 0.0.9 (old) with other content (0badf00d; this build has ")]);
    expect(headerProblems({ ...other.header, content: tape.content, engine: "00000000" })).toEqual([expect.stringContaining("whose match plays out differently (00000000; this build is ")]);
    expect(headerProblems((await decodeTape(await encodeTape(tape, META))).header!)).toEqual([]);
  });

  test("kept by hand: the header says so, and the body is the one that was written", async () => {
    const { recorder } = taped(64 * 2);
    const bytes = await encodeTape(recorder.tape()!, META);
    const kept = reheadTape(bytes, { kept: true })!;
    const read = await decodeTape(kept);
    expect([read.refused, read.header?.kept, (await decodeTape(bytes)).header?.kept]).toEqual([undefined, true, false]);
    expect(read.replay).toEqual((await decodeTape(bytes)).replay!);
    expect(reheadTape(new Uint8Array([1, 2, 3]), { kept: true })).toBeNull();
  });

  test("a file's name is made of its header: a date, a mode and a map — and nothing else is a store's name", async () => {
    expect(tapeName(META.date === "" ? { date: "", mode: "", map: "" } : { date: "2026-10-02T20:13:45Z", mode: "tdm", map: "dust-yard" })).toBe("20261002-201345-tdm-dust-yard.scrim-replay");
    expect(tapeName({ date: "2026-10-02T20:13:45.123Z", mode: "heist", map: "depot" }, 3)).toBe("20261002-201345-heist-depot-3.scrim-replay");
    expect(isTapeName("20261002-201345-tdm-dust-yard.scrim-replay")).toBe(true);
    for (const bad of ["", "x.scrim-replay", "../20261002-201345-tdm-dust-yard.scrim-replay", "20261002-201345-tdm/dust.scrim-replay", "20261002-201345-tdm\\dust.scrim-replay", "20261002-201345-TDM-yard.scrim-replay", "20261002-201345-tdm-dust-yard.scrim-replay.exe", "20261002-201345-tdm..scrim-replay", `20261002-201345-${"a".repeat(90)}.scrim-replay`, 7, null]) expect(isTapeName(bad)).toBe(false);
    expect([lengthText(0), lengthText(64 * 252), lengthText(64 * 3727)]).toEqual(["0:00", "4:12", "1:02:07"]);
  });
});

describe("a match's tape", () => {
  test("it stops when it is full, and stays the match up to there: a file of it plays to its last hash", async () => {
    const { recorder, sim } = taped(64 * 6, undefined, { steps: 64 * 4, bytes: 1 << 30 });
    expect(recorder.status).toMatchObject({ steps: 64 * 4, full: true, lost: null });
    const tape = recorder.tape()!;
    expect(tape.steps).toBe(64 * 4);
    // (The match went on: its state now is not the tape's last.)
    expect(tape.final).not.toBe(sim.stateHash());
    const read = await decodeTape(await encodeTape(tape, { ...META, ...unfinished(tape.steps, "full") }));
    expect(read.header).toMatchObject({ ended: "full", result: "The first 0:04", steps: 64 * 4 });
    expect(playReplay(read.replay!, mapById)).toMatchObject({ ok: true, steps: 64 * 4, final: tape.final });
    // By its bytes too: a few hundred, and it is full within the second.
    const small = taped(64 * 3, undefined, { steps: 1 << 30, bytes: 600 });
    expect(small.recorder.status.full).toBe(true);
    expect(small.recorder.status.steps).toBeLessThan(64);
    expect(playReplay(small.recorder.replay()!, mapById).ok).toBe(true);
  }, 60_000);

  test("a match whose state was written by hand has no tape, and says why", async () => {
    const { recorder } = taped(64);
    expect(recorder.tape()).not.toBeNull();
    recorder.spoil("Its state was written by hand.");
    recorder.spoil("Another reason.");
    expect([recorder.tape(), recorder.replay(), recorder.status.lost]).toEqual([null, null, "Its state was written by hand."]);
    const steps = recorder.status.steps;
    recorder.record(NONE);
    expect(recorder.status.steps).toBe(steps);
  });

  test("how it ended is read off the mode's own state: who won on the score or the clock, a draw, a heist's end — and that it was left", async () => {
    const recipe: ReplayRecipe = { mode: "tdm", map: "dust-yard", bots: [3, 3], seed: 9, options: { spawnProtection: 0, modeOptions: { timeLimit: 6 } } };
    const { sim } = createMatch({ ...recipe, map: mapById(recipe.map) });
    expect(resultOf(sim.state)).toBeNull();
    for (let step = 0; step < 64 * 7; step++) sim.step(NONE);
    const result = resultOf(sim.state)!;
    expect(result.ended).toBe("time");
    const scores = sim.state.teams.map((t) => t.score);
    if (scores[0] === scores[1]) expect(result).toEqual({ ended: "time", winner: -1, result: "A draw" });
    else expect(result).toEqual({ ended: "time", winner: scores[0]! > scores[1]! ? 0 : 1, result: `${scores[0]! > scores[1]! ? "Raiders" : "Task Force"} won` });
    // Everyone for themselves: the winner is a soldier, by name.
    const dm = createMatch({ mode: "dm", map: mapById("dust-yard"), bots: [4], seed: 2, options: { spawnProtection: 0, modeOptions: { scoreLimit: 1 } } }).sim;
    for (let step = 0; step < 64 * 60 && !resultOf(dm.state); step++) dm.step(NONE);
    const won = resultOf(dm.state)!;
    expect(won).toEqual({ ended: "score", winner: won.winner, result: `${dm.soldier(won.winner)!.name} won` });
    // A sandbox has no end; a match left before its end says so.
    expect(resultOf(createMatch({ map: mapById("dust-yard") }).sim.state)).toBeNull();
    expect(unfinished(TICK_RATE * 95, "left")).toEqual({ ended: "left", winner: -1, result: "Left after 1:35" });
    // (Kept by hand while the match ran: nobody left, and nothing filled.)
    expect(unfinished(TICK_RATE * 95, "")).toEqual({ ended: "", winner: -1, result: "The first 1:35" });
  }, 60_000);
});
