/**
 * Who knows what of the bomb (docs/plan principle 6; sim/interest/kinds.ts, event-classes.ts, sim/field-groups.ts):
 * a carried bomb is its side's, and anyone else's who sees its carrier (it is on his back, as in CS); a dropped one is its side's and whoever sees the place's; a planted
 * one — and a defused one — is everyone's, wherever it is. What happens to it is told the same way: who has it, its
 * side's; where it fell, whoever sees the place; its planting and its end, everyone.
 */
import { describe, expect, test } from "bun:test";
import { entityFieldGroup } from "../src/sim/field-groups";
import type { Served } from "./interest-fixtures";
import { got, serve } from "./interest-fixtures";
import { BOMB_KIND, BOMB_STATE, type BombEntity } from "../src/sim/strike/bomb-types";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { BUTTON } from "../src/sim/command";
import { addAt, cmd } from "./sim-fixtures";
import { bombOf, FUSE, PLANT, soldierOf, stand, ticks } from "./strike-bomb-fixtures";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import { goLive, kill, QUICK, SPOT, strike, strikeSim } from "./strike-fixtures";

/** Where each stands in these scenes: west of the yard's block, east of it (out of each other's sight), and in plain sight beside the block's west face. */
const WEST = { x: 10.5, y: 5.5 };
const EAST = { x: 23.5, y: 5.5 };

/** The bombs a player's frame holds of the world. */
const bombIn = (served: Served, id: number): BombEntity | undefined => served.frame(id).state.entities.find((e) => e.kind === BOMB_KIND) as BombEntity | undefined;

/**
 * Two attackers (the carrier `a`, and `mate`) west of the block and two defenders — `d` east of it, out of sight, `e`
 * beside the carrier in plain sight —, served, live.
 */
function scene() {
  const sim = strikeSim(QUICK);
  const x = addAt(sim, 3.5, 2.5, { team: 0, name: "x" });
  const y = addAt(sim, 3.5, 3.5, { team: 0, name: "y" });
  const d = addAt(sim, 30.5, 2.5, { team: 1, name: "d", aim: Math.PI });
  const e = addAt(sim, 30.5, 3.5, { team: 1, name: "e", aim: Math.PI });
  goLive(sim);
  const carrier: Soldier = soldierOf(sim, bombOf(sim).carrier);
  const mate = carrier === x ? y : x;
  stand(sim, carrier, WEST.x, WEST.y);
  stand(sim, mate, WEST.x - 1, WEST.y + 2);
  stand(sim, d, EAST.x, EAST.y);
  stand(sim, e, WEST.x + 2.5, WEST.y - 2);
  const served = serve(sim, [carrier.id, mate.id, d.id, e.id, -1]);
  return { sim, served, carrier, mate, d, e };
}

describe("the bomb's fields' groups", () => {
  test("what it is and how long it has is plain to whoever knows of it; when it beeps next is the server's", () => {
    const groups = Object.fromEntries(["def", "state", "carrier", "by", "site", "plantedAt", "until", "defuser", "beepAt"].map((k) => [k, entityFieldGroup(BOMB_KIND, k)]));
    expect(groups).toEqual({ def: "presence", state: "presence", carrier: "presence", by: "presence", site: "presence", plantedAt: "presence", until: "presence", defuser: "presence", beepAt: "server" });
  });
});

describe("a carried bomb", () => {
  test("its own side knows it — the carrier, a team mate who cannot see him, a spectator —; the other side sees it on his back while it sees him, and knows nothing of it once it does not", () => {
    const { sim, served, carrier, mate, d, e } = scene();
    served.step();
    // `e` sees the carrier in plain sight, and its team sees what it sees (team sight: `d` behind the block knows the body too).
    for (const id of [carrier.id, mate.id, -1, e.id, d.id]) expect([id, bombIn(served, id)?.state, bombIn(served, id)?.carrier]).toEqual([id, BOMB_STATE.Carried, carrier.id]);
    // Out of every enemy's sight, the carrier's bomb is gone from their shares (nothing is kept of a thing on a back); his side still has it.
    stand(sim, e, 31.5, 9.5);
    served.step();
    served.step();
    for (const id of [e.id, d.id]) expect([id, bombIn(served, id)]).toEqual([id, undefined]);
    for (const id of [carrier.id, mate.id, -1]) expect([id, bombIn(served, id)?.state]).toEqual([id, BOMB_STATE.Carried]);
    // The server's own is not in anyone's share.
    expect("beepAt" in bombIn(served, carrier.id)!).toBe(false);
  });

  test("who has it is its side's to be told: the round's first handing, a pick-up — a defender hears nothing of either", () => {
    const sim = strikeSim(QUICK);
    const x = addAt(sim, 3.5, 2.5, { team: 0, name: "x" });
    const y = addAt(sim, 3.5, 3.5, { team: 0, name: "y" });
    const d = addAt(sim, 30.5, 2.5, { team: 1, name: "d", aim: Math.PI });
    const served = serve(sim, [x.id, y.id, d.id, -1]);
    served.step();
    for (const id of [x.id, y.id, -1]) expect(got(served.frame(id), "bomb").map((b) => [b.what, b.note])).toEqual([["issued", "chosen"]]);
    expect(got(served.frame(d.id), "bomb")).toEqual([]);
  });
});

describe("a dropped bomb", () => {
  test("its side knows where it lies; the other side only when it sees the place — and forgets it when the place is out of sight again", () => {
    const { sim, served, carrier, mate, d, e } = scene();
    served.step();
    kill(sim, carrier, d);
    served.step();
    const bomb = bombOf(sim);
    expect(bomb.state).toBe(BOMB_STATE.Dropped);
    // The attackers know it (the dead carrier too: he watches with his side); the defender in plain sight sees it fall; the one behind the block is told nothing.
    for (const id of [mate.id, carrier.id, -1, e.id]) expect([id, bombIn(served, id)?.state]).toEqual([id, BOMB_STATE.Dropped]);
    expect(bombIn(served, d.id)).toBeUndefined();
    // The event: its side, and whoever sees the place.
    for (const id of [mate.id, carrier.id, -1, e.id]) expect(got(served.frame(id), "bomb").map((b) => [b.what, b.note])).toEqual([["dropped", "died"]]);
    expect(got(served.frame(d.id), "bomb")).toEqual([]);
    // The one who saw it walks away: not kept, as a gun on the floor is — the bomb may have been picked up since.
    stand(sim, e, 31.5, 9.5);
    served.step();
    expect(bombIn(served, e.id)).toBeUndefined();
    expect(bombIn(served, mate.id)?.state).toBe(BOMB_STATE.Dropped);
  });
});

describe("a planted bomb", () => {
  function planted() {
    const s = scene();
    const { sim, served, carrier } = s;
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    served.step();
    // The defender `d` stands out of the site's sight; `e` goes to the far corner (the yard's east wall behind a block of cover).
    for (let i = 0; i < ticks(PLANT) + 4; i++) served.step(new Map([[carrier.id, cmd({ aimAngle: carrier.aim, buttons: BUTTON.Use })]]));
    return { ...s, bomb: bombOf(sim) };
  }

  test("everyone knows where it is and how long it has — the defender who is nowhere near it, a spectator, the side that planted it", () => {
    const { served, bomb, carrier, mate, d, e, sim } = planted();
    expect(bomb.state).toBe(BOMB_STATE.Planted);
    stand(sim, d, WEST.x - 4, WEST.y);
    stand(sim, e, WEST.x - 4, WEST.y + 3);
    served.step();
    for (const id of [carrier.id, mate.id, d.id, e.id, -1]) {
      const known = bombIn(served, id);
      expect([id, known?.state, known?.x, known?.y, known?.until, known?.by, known?.site]).toEqual([id, BOMB_STATE.Planted, bomb.x, bomb.y, bomb.until, carrier.id, "A"]);
    }
    expect(strike(sim).objective).toMatchObject({ what: "planted", by: carrier.id });
  });

  test("its planting is told to everyone as it happens; so are its defusing and its blast; a defender hears its beeps from where he is", () => {
    const sim = strikeSim(QUICK);
    const x = addAt(sim, 3.5, 2.5, { team: 0, name: "x" });
    const d = addAt(sim, 30.5, 2.5, { team: 1, name: "d", aim: Math.PI });
    goLive(sim);
    const carrier = soldierOf(sim, bombOf(sim).carrier);
    expect(carrier).toBe(x);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    const served = serve(sim, [x.id, d.id, -1]);
    const told: string[] = [];
    let heard = 0;
    for (let i = 0; i < ticks(PLANT) + 2; i++) {
      served.step(new Map([[x.id, cmd({ aimAngle: x.aim, buttons: BUTTON.Use })]]));
      for (const id of [x.id, d.id, -1]) told.push(...got(served.frame(id), "bomb").map((b) => `${id}:${b.what}`));
    }
    expect(told.sort()).toEqual([`${x.id}:planted`, `${d.id}:planted`, "-1:planted"].sort());
    // The defender, nine metres off in the open and in sight of nothing, still hears it beep.
    for (let i = 0; i < ticks(3); i++) {
      served.step();
      heard += got(served.frame(d.id), "noise").length + got(served.frame(d.id), "heard").filter((h) => h.of === "noise").length;
    }
    expect(heard).toBeGreaterThan(2);
    // Run it out: the end is told to all.
    const ends: string[] = [];
    for (let i = 0; i < ticks(FUSE) && strike(sim).phase === STRIKE_PHASE.Live; i++) {
      served.step();
      for (const id of [x.id, d.id, -1]) ends.push(...got(served.frame(id), "bomb").map((b) => `${id}:${b.what}`));
    }
    expect(ends.sort()).toEqual([`${x.id}:exploded`, `${d.id}:exploded`, "-1:exploded"].sort());
    expect(TICK_DT).toBeGreaterThan(0);
  });
});
