/**
 * A round's world reset behind the interest filter (sim/interest/frame.ts; sim/round-reset.ts): everyone knows a new
 * round begins on the map as its match began — a door a player saw open and walked away from is shut in its state,
 * as is its tile —, and no body of the round before lies anywhere to be told of (`remains`) when a player comes to see
 * where it fell. `roundReset` reaches every player.
 */
import { describe, expect, test } from "bun:test";
import { ANNEX, TEST_ANNEX } from "../src/maps/test-annex";
import { applyDamage } from "../src/sim/damage/damage";
import { doorAt, openDoor } from "../src/sim/doors/door";
import type { DoorEntity } from "../src/sim/doors/types";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { MATCH, type MatchState } from "../src/sim/teams/match";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { EAST, got, serve, VIEW_YARD, WEST } from "./interest-fixtures";
import { addAt } from "./sim-fixtures";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const phase = (sim: Sim): string => (sim.state.mode.state as MatchState).phase;

describe("a new match of the deathmatches, behind the filter", () => {
  test("a door a player saw open and walked away from is shut again in its state, its tile wall; every player is told", () => {
    const sim = new Sim(parseMap(TEST_ANNEX), { seed: 3, rules: { botsAi: false }, mode: "dm", modeOptions: { scoreLimit: 1, intermission: 1 } });
    const watcher = addAt(sim, ANNEX.yard.x, ANNEX.yard.y, { team: 0, name: "watcher" });
    const hand = addAt(sim, ANNEX.inside.x, ANNEX.inside.y, { team: 0, name: "hand" });
    const served = serve(sim, [watcher.id, hand.id]);
    const door = doorAt(sim, ANNEX.woodDoor.tx, ANNEX.woodDoor.ty)!;
    const tile = ANNEX.woodDoor.ty * sim.map.w + ANNEX.woodDoor.tx;
    served.step();
    openDoor(sim, hand, door);
    served.run(ticks(1));
    // The watcher saw it open, then went where it sees neither the door nor the porch.
    const doorIn = (id: number) => served.frame(id).state.entities.find((e) => e.id === door.id) as DoorEntity;
    expect(doorIn(watcher.id).open).toBe(true);
    Object.assign(watcher, { x: 25.5, y: 2.5 });
    served.run(5);
    // The match ends (the watcher kills the hand), and the next begins.
    applyDamage(sim, hand.id, blow({ damage: 500, attackerId: watcher.id }));
    served.step();
    expect(phase(sim)).toBe(MATCH.Over);
    let said = 0;
    const told: { tx: number; ty: number; height: number }[] = [];
    for (let i = 0; i < ticks(1.2); i++) {
      served.step();
      said += got(served.frame(watcher.id), "roundReset").length;
      told.push(...got(served.frame(watcher.id), "tile"));
    }
    expect(said).toBe(1);
    // Its client is told the doorway's tile as it is now, though it does not see it (its level is rebuilt round it).
    const doorway = told.filter((e) => e.tx === ANNEX.woodDoor.tx && e.ty === ANNEX.woodDoor.ty);
    expect(doorway.length).toBeGreaterThan(0);
    expect(doorway.at(-1)!.height).toBeGreaterThan(2);
    // Wherever the watcher stands now, it knows the door as the map placed it: shut, its tile wall.
    const f = served.frame(watcher.id);
    expect(doorIn(watcher.id)).toMatchObject({ open: false, swing: 0 });
    expect(f.state.tiles.find((c) => c.i === tile)!.height).toBeGreaterThan(2);
  });

  test("a body of the match before is never told of where it fell: no `remains` once the next match has begun", () => {
    const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false }, mode: "tdm", modeOptions: { scoreLimit: 1, intermission: 1 } });
    const me = addAt(sim, WEST.x, WEST.y, { team: 0, name: "me" });
    const foe = addAt(sim, EAST.x, EAST.y, { team: 1, name: "foe" });
    const served = serve(sim, [me.id]);
    served.step();
    // The foe falls behind the wall, out of my sight: the match is mine; the next begins with everyone at the spawns.
    applyDamage(sim, foe.id, blow({ damage: 500, attackerId: me.id, x: foe.x, y: foe.y }));
    served.run(ticks(1.5));
    expect([(sim.state.mode.state as MatchState).match, foe.alive, foe.fell]).toEqual([2, true, null]);
    // Round the wall's end, looking at where the foe fell: nothing lies there to be told of.
    const told: unknown[] = [];
    Object.assign(me, { x: EAST.x - 2, y: EAST.y + 8, aim: -Math.PI / 2 });
    for (let i = 0; i < 20; i++) {
      served.step();
      told.push(...got(served.frame(me.id), "remains"));
    }
    expect(told).toEqual([]);
    expect(served.knowledge(me.id).remains).toEqual([]);
  });
});
