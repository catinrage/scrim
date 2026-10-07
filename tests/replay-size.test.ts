/**
 * What a tape costs, and that it costs it to the bit (docs/plan D23; src/replay/command-grid.ts, commands.ts, gzip.ts,
 * sim/command.ts's grids): ten people at the controls of a five-a-side for ten minutes — each turning, wobbling and
 * firing every tick, each command carrying the age of its player's picture as a networked one does — come to a file of
 * about a megabyte, which replays to every recorded hash. The grids the sim holds a command's aim and move to are too
 * fine to tell, and taking a command twice changes nothing; a file of the first format is still read.
 */
import { describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { PackedCommands } from "../src/replay/commands";
import { metaOf } from "../src/replay/meta";
import { TapeRecorder } from "../src/replay/recorder";
import { decodeTape, encodeTape, type Tape } from "../src/replay/tape";
import { headerLine, sumOf, TAPE_FORMATS, type TapeHeader } from "../src/replay/header";
import { Writer, TEXT } from "../src/net/wire/bytes";
import { AIM_REACH_GRID, AIM_TURN_GRID, BUTTON, idleCommand, MOVE_GRID, REWIND_GRID, sanitizeCommand, type Command } from "../src/sim/command";
import { MatchTapes, type TapeEnd } from "../src/server/match-tapes";
import { createMatch } from "../src/sim/recipe";
import { playReplay, ReplayRecorder, type ReplayRecipe } from "../src/sim/replay";
import { TICK_RATE } from "../src/sim/types";

/** The dice of a hand: the same every run. */
function dice(seed: number): () => number {
  let x = seed >>> 0;
  return () => (x = (Math.imul(x, 1103515245) + 12345) >>> 0) / 2 ** 32;
}

/** Player `i`'s command at tick `t`: a steady turn and a wobble, a jitter of the hand, runs, bursts — and its picture's age, as a link's. */
function handCommand(i: number, t: number, rand: () => number): Command {
  const c: Command = { ...idleCommand(Math.atan2(Math.sin(t * 0.0213 + i), Math.cos(t * 0.0171 + i)) + (rand() - 0.5) * 0.004), aimDist: 7 + 3 * Math.sin(t * 0.0531 + i) + (rand() - 0.5) * 0.02, moveX: Math.cos(t * 0.004 + i) > 0 ? 1 : -1, moveY: Math.sin(t * 0.003 + i) > 0 ? 0.7071067811865476 : 0 };
  if ((t + i * 13) % 96 < 30) c.buttons = BUTTON.Fire;
  c.rewind = Math.round((6 + (rand() - 0.5) * 0.8) * 256) / 256;
  return c;
}

describe("what a tape costs", () => {
  test("ten people at the controls of a five-a-side, ten minutes: about a megabyte, replaying to every recorded hash", async () => {
    const players = Array.from({ length: 10 }, (_, i) => ({ name: `P${i}`, team: i % 2 }));
    const recipe: ReplayRecipe = { mode: "tdm", map: "dust-yard", bots: [0, 0], seed: 3, options: { players, spawnProtection: 0, modeOptions: { scoreLimit: 0, timeLimit: 0 } } };
    const { sim, players: ids } = createMatch({ ...recipe, map: mapById(recipe.map) });
    const recorder = new TapeRecorder(sim, recipe);
    const rand = dice(7);
    const steps = 10 * 60 * TICK_RATE;
    const given = new Map<number, Command>();
    for (let t = 1; t <= steps; t++) {
      ids.forEach((id, i) => given.set(id, handCommand(i, t, rand)));
      sim.step(given);
      recorder.record(given);
    }
    const tape = recorder.tape()!;
    const file = await encodeTape(tape, metaOf({ sim }, "2026-10-07T20:00:00Z", "test", steps, false, false));
    console.log(`ten people, ten minutes: ${(file.length / 1048576).toFixed(2)} MB (${((file.length * 8) / (steps * 10)).toFixed(1)} bits a command; packed before gzip ${(tape.packed.length / 1048576).toFixed(2)} MB)`);
    expect(file.length).toBeLessThan(1.5 * 1048576);
    const read = await decodeTape(file);
    if (read.refused !== undefined) throw new Error(read.refused);
    expect(playReplay(read.replay, mapById)).toEqual({ ok: true, differsAt: -1, steps, final: sim.stateHash() });
  }, 180_000);

  test("the grids are too fine to tell: under a millimetre across at 30 m, and of a reach; a move's length never grows", () => {
    expect((30 * 0.5) / AIM_TURN_GRID).toBeLessThan(0.001);
    expect(0.5 / AIM_REACH_GRID).toBeLessThan(0.001);
    expect(1 / MOVE_GRID).toBeLessThan(1e-4);
    expect(1 / REWIND_GRID / TICK_RATE).toBeLessThan(0.002);
    const rand = dice(11);
    for (let n = 0; n < 20_000; n++) {
      const raw: Command = { ...idleCommand((rand() - 0.5) * 20), aimDist: rand() * 600, moveX: (rand() - 0.5) * 3, moveY: (rand() - 0.5) * 3, aimZ: rand() * 25, rewind: rand() * 20 };
      if (n % 7 === 0) raw.moveX = -0;
      const once = sanitizeCommand(raw);
      // Taken again, the same to the bit: a tape keeps commands as the sim took them.
      const twice = sanitizeCommand(once);
      for (const key of Object.keys(once) as (keyof Command)[]) expect(Object.is(twice[key], once[key])).toBe(true);
      expect(Math.hypot(once.moveX, once.moveY)).toBeLessThanOrEqual(1);
      expect(Math.abs(once.aimAngle - raw.aimAngle)).toBeLessThanOrEqual(0.5 / AIM_TURN_GRID);
      expect(Number.isInteger(once.aimAngle * AIM_TURN_GRID) && Number.isInteger(once.aimDist * AIM_REACH_GRID) && Number.isInteger(once.moveX * MOVE_GRID)).toBe(true);
    }
  });

  test("a server's tape a match: one that fills goes on in the next, and each replays", () => {
    const recipe: ReplayRecipe = { mode: "sandbox", map: "dust-yard", bots: [1, 1], seed: 4 };
    const { sim, players } = createMatch({ ...recipe, map: mapById(recipe.map), options: { players: [{ name: "Ada", team: 0 }] } });
    const ended: [Tape, TapeEnd][] = [];
    const tapes = new MatchTapes(sim, { ...recipe, options: { players: [{ name: "Ada", team: 0 }] } }, { steps: 5 * TICK_RATE, bytes: 1e9 }, (tape, why) => void ended.push([tape, why]));
    const rand = dice(3);
    for (let t = 1; t <= 12 * TICK_RATE; t++) {
      tapes.beforeStep();
      const given = new Map([[players[0]!, handCommand(0, t, rand)]]);
      sim.step(given);
      tapes.record(given);
    }
    expect(ended.map(([tape, why]) => [tape.steps, why])).toEqual([
      [5 * TICK_RATE, "full"],
      [5 * TICK_RATE, "full"],
    ]);
    expect([ended[0]![0].start, ended[1]![0].start !== undefined, tapes.status.steps]).toEqual([undefined, true, 2 * TICK_RATE]);
  });
});

describe("a file of the first format", () => {
  test("is still read: its body as it was, its commands packed as they were", async () => {
    const recipe: ReplayRecipe = { mode: "tdm", map: "dust-yard", bots: [1, 1], seed: 9, options: { players: [{ name: "Ada", team: 0 }] } };
    const { sim, players } = createMatch({ ...recipe, map: mapById(recipe.map) });
    const packed = new PackedCommands(1);
    const recorder = new ReplayRecorder(sim, recipe, packed);
    const rand = dice(5);
    for (let t = 1; t <= 4 * TICK_RATE; t++) {
      const given = new Map([[players[0]!, handCommand(0, t, rand)]]);
      sim.step(given);
      recorder.record(given);
    }
    const parts = { ...recorder.parts(), format: 1 };
    // The first build's file: a header of format 1, then the body unzipped.
    const w = new Writer(4096);
    const text = JSON.stringify({ recipe: parts.recipe, actions: parts.actions, marks: [], hashEvery: parts.hashEvery });
    w.varuint(Writer.textSize(text, TEXT.Ascii));
    w.text(text, TEXT.Ascii);
    w.varuint(parts.hashes.length);
    for (const h of parts.hashes) w.u32(h);
    w.u32(parts.final);
    const commands = packed.bytes();
    w.varuint(commands.length);
    const lead = w.take();
    const body = new Uint8Array(lead.length + commands.length);
    body.set(lead);
    body.set(commands, lead.length);
    const header: TapeHeader = { scrim: "replay", format: 1, tape: 1, build: "0.1.0 (old)", engine: parts.engine, content: parts.content, mode: "tdm", modeName: "Team Deathmatch", map: "dust-yard", mapName: "Dust Yard", teams: [], players: [], date: "2026-10-02T20:00:00Z", steps: parts.steps, ended: "", winner: -1, result: "", kept: true, bytes: body.length, sum: sumOf(body) };
    const line = new TextEncoder().encode(`${headerLine(header)}\n`);
    const file = new Uint8Array(line.length + body.length);
    file.set(line);
    file.set(body, line.length);
    expect(TAPE_FORMATS).toContain(1);
    const read = await decodeTape(file);
    if (read.refused !== undefined) throw new Error(read.refused);
    expect(read.problems).toEqual([]);
    expect(playReplay(read.replay, mapById)).toMatchObject({ ok: true, differsAt: -1, steps: 4 * TICK_RATE });
  });
});
