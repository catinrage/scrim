/**
 * Who knows what of the bomb (docs/plan principle 6; sim/interest/kinds.ts, event-classes.ts, sim/field-groups.ts):
 * a carried bomb is an item in its carrier's inventory — known as his items are: to his side, and to anyone else who
 * sees him (it is on his back, as in CS) —; a dropped one is its side's and whoever sees the place's; a planted one —
 * and a defused one — is everyone's, wherever it is. What happens to it is told the same way: who has it, its side's;
 * where it fell, whoever sees the place; its planting and its end, everyone.
 */
import { describe, expect, test } from "bun:test";
import { entityFieldGroup } from "../src/sim/field-groups";
import type { Served } from "./interest-fixtures";
import { got, serve } from "./interest-fixtures";
import { BOMB_KIND, BOMB_STATE, type BombEntity } from "../src/sim/strike/bomb-types";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { BUTTON } from "../src/sim/command";
import { BOMB_ITEM } from "../src/sim/content/strike-bomb";
import { addAt, cmd } from "./sim-fixtures";
import { BOMB_SLOT, bombOf, carrierOf, FUSE, PLANT, stand, ticks } from "./strike-bomb-fixtures";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import { goLive, kill, QUICK, SPOT, strike, strikeSim } from "./strike-fixtures";

/** Where each stands in these scenes: west of the yard's block, east of it (out of each other's sight), and in plain sight beside the block's west face. */
const WEST = { x: 10.5, y: 5.5 };
const EAST = { x: 23.5, y: 5.5 };

/** The bombs a player's frame holds of the world. */
const bombIn = (served: Served, id: number): BombEntity | undefined => served.frame(id).state.entities.find((e) => e.kind === BOMB_KIND) as BombEntity | undefined;

/** Does player `id`'s frame have soldier `of` carrying the bomb (its item among his)? Undefined: it knows nothing of him. */
const carryingIn = (served: Served, id: number, of: number): boolean | undefined => served.frame(id).state.soldiers.find((s) => s.id === of)?.items.some((it) => it.def === BOMB_ITEM.id);

/** `s` takes the bomb in hand (key 8, the draw waited out) and holds Fire for `seconds`, served. */
function plantServed(served: Served, s: Soldier, seconds: number, each?: () => void): void {
  served.step(new Map([[s.id, cmd({ aimAngle: s.aim, slot: BOMB_SLOT })]]));
  for (let i = 0; i < ticks(BOMB_ITEM.drawTime + 0.05); i++) served.step();
  for (let i = 0; i < ticks(seconds); i++) {
    served.step(new Map([[s.id, cmd({ aimAngle: s.aim, buttons: BUTTON.Fire })]]));
    each?.();
  }
}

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
  const carrier: Soldier = carrierOf(sim);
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
    const groups = Object.fromEntries(["def", "state", "by", "site", "plantedAt", "until", "defuser", "beepAt", "droppedAt"].map((k) => [k, entityFieldGroup(BOMB_KIND, k)]));
    expect(groups).toEqual({ def: "presence", state: "presence", by: "presence", site: "presence", plantedAt: "presence", until: "presence", defuser: "presence", beepAt: "server", droppedAt: "server" });
  });
});

describe("a carried bomb", () => {
  test("its own side knows it — the carrier, a team mate who cannot see him, a spectator —; the other side sees it on his back while it sees him, and knows nothing of it once it does not", () => {
    const { sim, served, carrier, mate, d, e } = scene();
    served.step();
    // Nothing lies in the world: it is an item.
    for (const id of [carrier.id, mate.id, -1, e.id, d.id]) expect([id, bombIn(served, id)]).toEqual([id, undefined]);
    // `e` sees the carrier in plain sight; its team sees where he is (team sight: `d` behind the block has him on its
    // radar), not what is on his back — what the radar needs, no more (M8b hardening).
    for (const id of [carrier.id, mate.id, -1, e.id]) expect([id, carryingIn(served, id, carrier.id)]).toEqual([id, true]);
    expect(served.frame(d.id).state.soldiers.some((s) => s.id === carrier.id)).toBe(true);
    expect([d.id, carryingIn(served, d.id, carrier.id)]).toEqual([d.id, false]);
    // Out of every enemy's sight, the carrier — and the bomb on him — is gone from their shares; his side still has it.
    stand(sim, e, 31.5, 9.5);
    served.step();
    served.step();
    for (const id of [e.id, d.id]) expect([id, carryingIn(served, id, carrier.id)]).toEqual([id, undefined]);
    for (const id of [carrier.id, mate.id, -1]) expect([id, carryingIn(served, id, carrier.id)]).toEqual([id, true]);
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
  function planted(moveDefendersAway = false) {
    const s = scene();
    const { sim, served, carrier, d, e } = s;
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    if (moveDefendersAway) {
      stand(sim, d, WEST.x - 4, WEST.y);
      stand(sim, e, WEST.x - 4, WEST.y + 3);
    }
    served.step();
    plantServed(served, carrier, PLANT + 0.1);
    return { ...s, bomb: bombOf(sim) };
  }

  test("CS rules: attackers and spectators know the planted bomb everywhere; defenders must spot it in LOS (and remember it once spotted), and neither side gets objective.until", () => {
    const { served, bomb, carrier, mate, d, e, sim } = planted(true);
    expect(bomb.state).toBe(BOMB_STATE.Planted);
    served.step();
    // Attackers and spectators know where the planted bomb is; defenders far out of sight do not yet.
    for (const id of [carrier.id, mate.id, -1]) {
      const known = bombIn(served, id);
      expect([id, known?.state, known?.x, known?.y, known?.by, known?.site]).toEqual([id, BOMB_STATE.Planted, bomb.x, bomb.y, carrier.id, "A"]);
    }
    expect(bombIn(served, d.id)).toBeUndefined();
    expect(bombIn(served, e.id)).toBeUndefined();
    // Neither side receives the exact fuse timestamp in StrikeState.objective; spectators keep it.
    expect((served.frame(carrier.id).state.mode.state as { objective: { what: string; until: number } }).objective).toMatchObject({ what: "planted", until: -1 });
    expect((served.frame(d.id).state.mode.state as { objective: { what: string; until: number } }).objective).toMatchObject({ what: "planted", until: -1 });
    expect((served.frame(-1).state.mode.state as { objective: { what: string; until: number } }).objective.until).toBeCloseTo(bomb.until, 6);

    // Once defender d spots the planted bomb in line of sight, d learns its site/position and remembers it after walking away.
    stand(sim, d, bomb.x - 1, bomb.y);
    served.step();
    expect(bombIn(served, d.id)).toMatchObject({ state: BOMB_STATE.Planted, x: bomb.x, y: bomb.y, site: "A" });
    expect(bombIn(served, e.id)).toBeUndefined();
    stand(sim, d, WEST.x - 4, WEST.y);
    served.step();
    expect(bombIn(served, d.id)).toMatchObject({ state: BOMB_STATE.Planted, x: bomb.x, y: bomb.y, site: "A" });
    expect(strike(sim).objective).toMatchObject({ what: "planted", by: carrier.id });
  });

  test("its planting is told to everyone (site/spot veiled from defenders); a defender hears its beeps from where he is; explosion clears remembered bomb", () => {
    const sim = strikeSim(QUICK);
    const x = addAt(sim, 3.5, 2.5, { team: 0, name: "x" });
    const d = addAt(sim, 30.5, 2.5, { team: 1, name: "d", aim: Math.PI });
    goLive(sim);
    expect(carrierOf(sim)).toBe(x);
    stand(sim, x, SPOT.site.x, SPOT.site.y);
    const served = serve(sim, [x.id, d.id, -1]);
    const told: string[] = [];
    let heard = 0;
    plantServed(served, x, PLANT + 0.1, () => {
      for (const id of [x.id, d.id, -1]) {
        for (const b of got(served.frame(id), "bomb")) {
          told.push(`${id}:${b.what}:${b.note}`);
          if (id === d.id && b.what === "planted") expect([b.by, b.x, b.y]).toEqual([-1, 0, 0]);
        }
      }
    });
    expect(told.sort()).toEqual([`${x.id}:planted:A`, `${d.id}:planted:`, "-1:planted:A"].sort());
    // The defender, nine metres off in the open and in sight of nothing, still hears it beep.
    for (let i = 0; i < ticks(3); i++) {
      served.step();
      heard += got(served.frame(d.id), "noise").length + got(served.frame(d.id), "heard").filter((h) => h.of === "noise").length;
    }
    expect(heard).toBeGreaterThan(2);
    // Let d spot the planted bomb, then walk away and let it explode: no phantom bomb lingers after detonation.
    const bomb = bombOf(sim);
    stand(sim, d, bomb.x - 1, bomb.y);
    served.step();
    expect(bombIn(served, d.id)?.state).toBe(BOMB_STATE.Planted);
    stand(sim, d, 30.5, 2.5);
    // Run it out: the end is told to all.
    const ends: string[] = [];
    for (let i = 0; i < ticks(FUSE) && strike(sim).phase === STRIKE_PHASE.Live; i++) {
      served.step();
      for (const id of [x.id, d.id, -1]) ends.push(...got(served.frame(id), "bomb").map((b) => `${id}:${b.what}`));
    }
    expect(ends.sort()).toEqual([`${x.id}:exploded`, `${d.id}:exploded`, "-1:exploded"].sort());
    served.step();
    expect(bombIn(served, d.id)).toBeUndefined();
    expect(TICK_DT).toBeGreaterThan(0);
  });
});
