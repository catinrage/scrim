/**
 * The fog of war as a rule of the match (`rules.fogOfWar`; docs/plan D26 otherwise): off, every player is sent every
 * body — the one behind a wall too — as the server's interest filter and the client's drawing both read the one rule
 * (sim/perception/player.ts `all`).
 */
import { describe, expect, test } from "bun:test";
import { Sim } from "../src/sim/sim";
import { EAST, inFrame, serve, VIEW_YARD, WEST } from "./interest-fixtures";
import { addAt } from "./sim-fixtures";

const yard = (fogOfWar: boolean) => {
  const sim = new Sim(VIEW_YARD, { seed: 2, rules: { botsAi: false, fogOfWar } });
  const me = addAt(sim, WEST.x, WEST.y, { aim: 0 });
  const foe = addAt(sim, EAST.x, EAST.y, { team: 1, aim: Math.PI });
  const served = serve(sim, [me.id]);
  served.step();
  return { served, me, foe };
};

describe("fog of war off: everyone is sent and sees everything", () => {
  test("on (the default): an enemy behind the wall is not sent", () => {
    const { served, me, foe } = yard(true);
    expect(served.view(me.id).all).toBe(false);
    expect(inFrame(served.frame(me.id), foe.id)).toBeUndefined();
  });

  test("off: the same enemy is sent, where it is", () => {
    const { served, me, foe } = yard(false);
    expect(served.view(me.id).all).toBe(true);
    const sent = inFrame(served.frame(me.id), foe.id);
    expect(sent).toBeDefined();
    expect([sent!.x, sent!.y]).toEqual([foe.x, foe.y]);
  });
});
