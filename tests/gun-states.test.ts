/**
 * A gun's state where others see it (the owner's asks, 2026-10-16):
 *
 *  - "guns that have silencer mode (like usp) the default it should be off and also it should be reflected on the
 *    dropped state": every gun with a suppressor mode comes with its can off — however it comes (made fresh, a kit's,
 *    given, bought in Strike, a rack's) —, keeps its mode on the floor and in the next hands, and the floor draws it
 *    with the can or without.
 *  - "when player changes laser beam color, the color on laser gun itself should change to that too (while holding
 *    and while dropped on the ground too)": the laser rifle's mode is its colour; it reaches every client that sees
 *    the rifle, in a hand or on the floor, and each colour is drawn with a model whose glow is that colour.
 */
import { describe, expect, test } from "bun:test";
import { lookOf } from "../src/client/looks";
import { LASER_BEAMS } from "../src/client/looks/laser/looks";
import { itemModelRow } from "../src/client/looks/model-items";
import { MATERIALS, modelAt } from "../src/client/looks/models";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { LASER_RIFLE } from "../src/sim/content/laser";
import { PICKUP, type PickupEntity } from "../src/sim/drops";
import { held, newItem, type ItemInstance } from "../src/sim/items/inventory";
import { startMode } from "../src/sim/items/modes";
import { Sim } from "../src/sim/sim";
import { clonePlain } from "../src/sim/snapshot";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { serve, VIEW_YARD, WEST, type Served } from "./interest-fixtures";
import { addAt, arm, cmd, rangeSim, runTicks } from "./sim-fixtures";
import { sides, strike, strikeSim } from "./strike-fixtures";

const ticks = (seconds: number): number => Math.ceil(seconds / TICK_DT);
const silenced = (it: Pick<ItemInstance, "def" | "mode">): boolean => ITEMS.get(it.def).modes?.[it.mode]?.tags.includes("silenced") ?? false;
/** Every gun with a suppressor mode. */
const CANNED = ITEMS.all.filter((d) => d.modes?.some((m) => m.tags.includes("silenced")));

/** What player `id` holds after the last step: a sim loaded with what it was sent (a client's replica). */
function clientOf(served: Served, id: number): Sim {
  const replica = new Sim(served.sim.map.data, { mode: served.sim.state.mode.id });
  replica.loadState({ ...served.sim.snapshot(), state: clonePlain(served.frame(id).state), queued: [], seq: 0 }, true);
  return replica;
}

/** `s` tosses what it holds (G); what lies loose, once down. */
function toss(served: Served, s: Soldier): PickupEntity {
  served.step(new Map([[s.id, cmd({ buttons: BUTTON.Drop })]]));
  served.run(ticks(0.8));
  return served.sim.world.all(PICKUP).find((d) => d.rack < 0 && d.owner === s.id)!;
}

describe("a suppressor is off as a gun comes", () => {
  test("every gun with a can (the USP-S and M4A1-S among them) is made bare: one rule, from its modes' tags", () => {
    expect(CANNED.map((d) => d.id)).toEqual(expect.arrayContaining(["usp-s", "m4a1s"]));
    for (const d of CANNED) {
      const it = newItem({ nextItemUid: 1 } as never, d.id);
      expect({ id: d.id, silenced: silenced(it), mode: it.mode }).toEqual({ id: d.id, silenced: false, mode: startMode(d) });
    }
    // Anything else starts in its first mode (a FAMAS on auto, the laser emerald).
    for (const d of ITEMS.all.filter((x) => x.modes && !CANNED.includes(x))) expect({ id: d.id, mode: startMode(d) }).toEqual({ id: d.id, mode: 0 });
  });

  test("a kit's, a given one and one bought in Strike: all bare", () => {
    const sim = rangeSim();
    const kit = addAt(sim, 3.5, 4.5, { primary: "m4a1s" });
    expect(silenced(kit.items.find((it) => it.def === "m4a1s")!)).toBe(false);
    sim.give(kit.id, "usp-s");
    expect(silenced(held(kit)!)).toBe(false);
    // Strike: the defenders' own USP-S, and an M4A1-S bought in the freeze.
    const match = strikeSim({ freezeTime: 5, buyTime: 5, startMoney: 16000 });
    const [, [ct]] = sides(match);
    runTicks(match, 2);
    const usp = ct!.items.find((it) => it.def === "usp-s");
    expect(usp && silenced(usp)).toBe(false);
    expect(match.dispatch({ type: "buy", id: ct!.id, item: "m4a1s" })).toBe("");
    expect(strike(match).phase).toBe("freeze");
    expect(silenced(ct!.items.find((it) => it.def === "m4a1s")!)).toBe(false);
  });
});

describe("a gun keeps its state on the floor and in the next hands", () => {
  test("a USP-S tossed with its can on lies with it — to the enemy's client too — and comes up with it; one without, without", () => {
    for (const can of [0, 1]) {
      const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
      const me = addAt(sim, WEST.x, WEST.y);
      const foe = addAt(sim, WEST.x + 1.2, WEST.y, { team: 1, aim: Math.PI });
      arm(sim, me, "usp-s").mode = can;
      const served = serve(sim, [me.id, foe.id]);
      const drop = toss(served, me);
      expect(drop.item.mode).toBe(can);
      const seen = clientOf(served, foe.id).world.all(PICKUP).find((d) => d.id === drop.id)!;
      expect(seen.item.mode).toBe(can);
      // The floor draws it as it lies: the can or the bare barrel.
      expect(lookOf("usp-s", seen.item.mode)!.model).toBe(can === 0 ? "usp-s" : "usp-s-bare");
      expect(itemModelRow("usp-s", seen.item.mode)).not.toBe(itemModelRow("usp-s", 1 - can));
      // Taken up by the foe (E over it): in its hands as it lay.
      Object.assign(foe, { x: drop.x + 0.3, y: drop.y });
      served.run(ticks(0.3), (i) => new Map([[foe.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
      expect(held(foe)?.def).toBe("usp-s");
      expect(held(foe)!.mode).toBe(can);
    }
  });
});

describe("the laser rifle's colour, in the hand and on the floor", () => {
  test("each colour is drawn with its own model, its glow in the beam's hue; emerald the rifle as it was", () => {
    const models = LASER_RIFLE.modes!.map((_, i) => lookOf(LASER_RIFLE.id, i)!.model);
    expect(models[0]).toBe("laser-rifle");
    expect(new Set(models).size).toBe(6);
    const rows = LASER_RIFLE.modes!.map((_, i) => itemModelRow(LASER_RIFLE.id, i));
    expect(new Set(rows).size).toBe(6);
    LASER_RIFLE.modes!.forEach((m, i) => {
      const model = modelAt(rows[i]!)!;
      // Its glowing parts (lens, coils, conduit, telltale) share one emissive material: brightest where its beam is.
      const glows = [...new Set(model.parts.map((p) => p.mat).filter((id) => MATERIALS.get(id).finish === "emissive"))];
      expect({ mode: m.id, glows: glows.length }).toEqual({ mode: m.id, glows: 1 });
      const glow = MATERIALS.get(glows[0]!).glow;
      const beam = LASER_BEAMS[m.id]!.color;
      const top = (c: readonly number[]): number => c.indexOf(Math.max(...c));
      expect({ mode: m.id, top: top(glow) }).toEqual({ mode: m.id, top: top(beam) });
      // The spare cell in a hand is the colour too.
      expect(top(model.held!.color)).toBe(top(beam));
    });
  });

  test("its colour reaches a client that sees it: in its holder's hands, and lying where it was tossed; taken up, it keeps it", () => {
    const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
    const me = addAt(sim, WEST.x, WEST.y);
    // (Far enough off that the rifle does not land at its feet: walked over, it would be taken up at once.)
    const foe = addAt(sim, WEST.x + 4, WEST.y, { team: 1, aim: Math.PI });
    arm(sim, me, LASER_RIFLE.id).mode = 3;
    const served = serve(sim, [me.id, foe.id]);
    // Right click: the next colour (amber), at once.
    served.run(2, (i) => new Map([[me.id, cmd({ buttons: i === 0 ? BUTTON.Alt : 0 })]]));
    expect(held(me)!.mode).toBe(4);
    const inHands = held(clientOf(served, foe.id).soldier(me.id)!);
    expect([inHands?.def, inHands?.mode]).toEqual([LASER_RIFLE.id, 4]);
    const drop = toss(served, me);
    const seen = clientOf(served, foe.id).world.all(PICKUP).find((d) => d.id === drop.id)!;
    expect(seen.item.mode).toBe(4);
    expect(lookOf(LASER_RIFLE.id, seen.item.mode)!.model).toBe("laser-rifle-amber");
    Object.assign(foe, { x: drop.x + 0.3, y: drop.y });
    served.run(ticks(0.3), (i) => new Map([[foe.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect([held(foe)?.def, held(foe)?.mode]).toEqual([LASER_RIFLE.id, 4]);
  });
});
