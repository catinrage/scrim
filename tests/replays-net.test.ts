/**
 * A networked match's tape is the match the server ran (docs/plan D23; src/replay/recorder.ts, server/command-buffer.ts):
 * on one stream that loses 2 % at ping 250, a busy player's commands come in bursts and the server runs the late ones
 * as they come — several steps in a tick (`Command.steps`), or none while it waits — and lag compensation judges each
 * by the picture it was given by. The tape keeps every command as the sim took it, steps and all: written as a file and
 * read back, it replays to every recorded hash and to the server's own end.
 */
import { describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { DUST_YARD } from "../src/maps/dust-yard";
import { metaOf } from "../src/replay/meta";
import { decodeTape, encodeTape } from "../src/replay/tape";
import type { MatchRecipe } from "../src/sim/recipe";
import { playReplay } from "../src/sim/replay";
import type { CommandSet } from "../src/sim/sim";
import { busy } from "./hands-fixtures";
import { NetWorld } from "./lag-fixtures";

describe("a networked match's tape", () => {
  test("late commands run in bursts, several steps a tick or none: the tape keeps them as the server ran them, and replays to its end", async () => {
    const recipe: MatchRecipe = { mode: "tdm", map: DUST_YARD, bots: [2, 3], seed: 8, options: { players: [{ name: "P", team: 0 }], rules: { botsAi: true, godMode: true } } };
    const world = new NetWorld(recipe, { record: { ...recipe, map: DUST_YARD.id } });
    const client = world.join({ lag: { seed: 41, ping: 250, jitter: 20, loss: 0.02 }, play: (tick) => busy(tick) });
    let carried = 0;
    const step = world.server.sim.step.bind(world.server.sim);
    world.server.sim.step = (commands: CommandSet, actions) => {
      if (commands.get(client.you)?.steps) carried++;
      step(commands, actions);
    };
    world.run(20_000);
    const tape = world.server.tape()!;
    const final = world.server.sim.stateHash();
    const file = await encodeTape(tape, metaOf(world.server, "2026-10-07T20:00:00Z", "test", tape.steps, false, false));
    world.close();
    expect(carried).toBeGreaterThan(5);
    const read = await decodeTape(file);
    if (read.refused !== undefined) throw new Error(read.refused);
    expect(read.replay.commands.filter(([, , c]) => c?.steps !== undefined).length).toBeGreaterThan(5);
    expect(read.replay.commands.some(([, , c]) => c?.rewind !== undefined)).toBe(true);
    expect(playReplay(read.replay, mapById)).toEqual({ ok: true, differsAt: -1, steps: tape.steps, final });
  }, 120_000);
});
