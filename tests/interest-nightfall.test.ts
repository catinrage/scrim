/**
 * Who sees what of a night (docs/plan principle 6, D26: the fog shows the player's own sight; sim/nightfall/secrets.ts,
 * sim/interest/): a Hollow in the dark is not in a survivor's state until its eyes make it out, while the Hollow's own
 * eyes make the survivor out much farther; where a fallen survivor will rise is nobody's but a spectator's; the counts
 * and who turned are everyone's; a body standing up Hollow is seen where it is seen (or its side sees it).
 */
import { describe, expect, test } from "bun:test";
import { applyDamage } from "../src/sim/damage/damage";
import { nightfallOf } from "../src/sim/nightfall/state";
import { NIGHTFALL_SIDE, type NightfallState } from "../src/sim/nightfall/types";
import { blow } from "./damage-fixtures";
import { got, inFrame, serve } from "./interest-fixtures";
import { nightSim, place, STREET } from "./nightfall-fixtures";

/** A night in which nobody wakes by the dice: on the dark street, me and a mate unlit, a Hollow ten metres off, another far away; one more survivor far off. */
function scene() {
  const sim = nightSim({ survivors: 0, options: { wakeAfter: 100, timeLimit: 120, riseAfter: 3 } });
  const me = place(sim, STREET.x + 10, STREET.y, { name: "me", isBot: false, aim: 0 });
  const mate = place(sim, STREET.x + 11, STREET.y + 1, { name: "mate", isBot: false, aim: 0 });
  const husk = place(sim, STREET.x, STREET.y, { team: NIGHTFALL_SIDE.Hollow, name: "husk", isBot: false, aim: 0 });
  const far = place(sim, 58.5, 4.5, { name: "far", isBot: false });
  const served = serve(sim, [me.id, husk.id, far.id, -1]);
  // Deep into the night: the dark rule's range is a few metres.
  served.run(64 * 60);
  return { sim, served, me, mate, husk, far };
}

const stateOf = (f: { state: { mode: { state: unknown } } }): NightfallState => nightfallOf(f.state as never)!;

describe("a night's fog", () => {
  test("the Hollow make out an unlit survivor ten metres off in the dark; the survivor sees nothing of it", () => {
    const { served, me, husk } = scene();
    expect([me.flashlight, me.lit]).toEqual([false, false]);
    expect(inFrame(served.frame(me.id), husk.id)).toBeUndefined();
    expect(inFrame(served.frame(husk.id), me.id)?.x).toBe(me.x);
    // A spectator sees both.
    expect([inFrame(served.frame(-1), me.id)?.x, inFrame(served.frame(-1), husk.id)?.x]).toEqual([me.x, husk.x]);
  });

  test("the counts are everyone's; where a fallen survivor will rise is nobody's but a spectator's; who turned is told to all", () => {
    const { sim, served, me, mate, husk, far } = scene();
    applyDamage(sim, mate.id, blow({ damage: 500, attackerId: husk.id, type: "blade", source: "hollow-claws" }));
    served.step();
    const real = nightfallOf(sim.state)!;
    expect(real.waiting.map((w) => [w.id, w.x, w.y])).toEqual([[mate.id, mate.x, mate.y]]);
    for (const id of [me.id, husk.id, far.id]) {
      const st = stateOf(served.frame(id));
      expect(st.waiting.map((w) => [w.id, w.at, w.x, w.y])).toEqual([[mate.id, real.waiting[0]!.at, 0, 0]]);
      expect([st.survivors, st.hollow]).toEqual([real.survivors, real.hollow]);
    }
    expect(stateOf(served.frame(-1)).waiting).toEqual(real.waiting);
    // It rises: everyone is told who turned, and by whom.
    const told = new Map<number, string[]>();
    const rose = new Map<number, number>();
    for (let t = 0; t < 64 * 4; t++) {
      served.step();
      for (const id of [me.id, husk.id, far.id, -1]) {
        for (const e of got(served.frame(id), "nightfall")) told.set(id, [...(told.get(id) ?? []), `${e.what}:${e.soldierId}:${e.by}:${e.note}`]);
        rose.set(id, (rose.get(id) ?? 0) + got(served.frame(id), "rise").length);
      }
    }
    for (const id of [me.id, husk.id, far.id, -1]) expect(told.get(id)).toEqual([`turned:${mate.id}:${husk.id}:risen`]);
    // Seen where it stands up: by the survivor beside it (in its few metres of dark sight), by its new side — and not by
    // the far survivor, whose side's eyes put the body on its radar (D26), no more (M8b hardening: team sight is the
    // radar's); the roster tells it who turned.
    expect([rose.get(me.id), rose.get(husk.id), rose.get(-1), rose.get(far.id)]).toEqual([1, 1, 1, 0]);
    expect(inFrame(served.frame(me.id), mate.id)?.team).toBe(NIGHTFALL_SIDE.Hollow);
    expect(served.frame(far.id).state.roster?.find((r) => r.id === mate.id)?.team).toBe(NIGHTFALL_SIDE.Hollow);
  });
});
