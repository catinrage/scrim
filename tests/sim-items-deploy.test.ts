/**
 * Deployables and detonators (foundation P3c.3; the `deploy` and `detonate`
 * behaviours, sim/items/deploy.ts and detonate.ts), proven with test-only
 * items and entity kinds: a mine planted on the floor where the cursor is
 * (1 s held, two out at most: a third takes the oldest's place), charges put
 * down straight ahead at once and set off together by the same item's Alt —
 * which stays in hand with none left —, a box stuck on the wall in front.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { held } from "../src/sim/items/inventory";
import type { ItemDef } from "../src/sim/items/types";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import type { Entity, EntityKindDef } from "../src/sim/world/entity";
import { addAt, cmd, hold, of, rangeSim, runTicks } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";
import { withTestKind } from "./test-kinds";

/** What the test kinds place: the definition they were given. */
interface Placed extends Entity {
  def: string;
}

const placedKind = (id: string, detonates: boolean): EntityKindDef<Placed> => {
  const kind: EntityKindDef<Placed> = {
    id,
    layers: 0,
    extent: () => 0.2,
    interpolate: false,
    roundScoped: true,
    deploy: (ctx, by, def, at) => ctx.world.spawn(kind, { x: at.x, y: at.y, z: at.z, vx: 0, vy: 0, vz: 0, angle: at.angle, owner: by.id, team: by.team, def }),
    ...(detonates ? { detonate: (ctx, e) => ctx.world.remove(e, "went-off") } : {}),
  };
  return withTestKind(kind);
};
const MINE_KIND = placedKind("test-deploy-mine", false);
const CHARGE_KIND = placedKind("test-deploy-charge", true);

const deployable = (id: string, name: string, stack: number, rest: Pick<ItemDef, "fire" | "alt" | "aim">): ItemDef => ({
  id,
  name,
  category: "deployable",
  tags: [],
  weight: 1,
  runSpeed: 4.9,
  drawTime: 0.5,
  stack,
  droppable: false,
  ...rest,
});
const MINE = deployable("test-deploy-mine-item", "Test mine", 3, {
  aim: "floor",
  fire: { kind: "deploy", entity: MINE_KIND.id, def: "test-ap", place: "floor", reach: 2, time: 1, maxOwned: 2 },
});
const CHARGE = deployable("test-deploy-charge-item", "Test charge", 2, {
  aim: "chest",
  fire: { kind: "deploy", entity: CHARGE_KIND.id, def: "test-satchel", place: "ahead", reach: 1, time: 0, maxOwned: 5 },
  alt: { kind: "detonate", entity: CHARGE_KIND.id },
});
const BOX = deployable("test-deploy-box-item", "Test wall box", 3, {
  aim: "chest",
  fire: { kind: "deploy", entity: MINE_KIND.id, def: "test-box", place: "wall", reach: 1.5, time: 0, maxOwned: 3 },
});
withTestDefs(ITEMS, MINE, CHARGE, BOX);

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const mines = (sim: Sim): readonly Placed[] => sim.world.all(MINE_KIND);

/** A soldier at (x, 4.5) on the range with a stack of `id` in hand, ready. */
function sapper(id: string, x = 5.5, n = 3): { sim: Sim; s: Soldier } {
  const sim = rangeSim();
  const s = addAt(sim, x, 4.5);
  for (let i = 0; i < n; i++) sim.give(s.id, id);
  s.drawTimer = 0;
  return { sim, s };
}

describe("deploying", () => {
  test("held for its time, a mine goes down at the soldier's feet, its reach ahead (not at the cursor): its kind's entity, the soldier's, one fewer", () => {
    const { sim, s } = sapper(MINE.id);
    const log = hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 1.5, buttons: BUTTON.Fire }), 1.1);
    expect(of(log, "busy").map((e) => [e.what, e.state])).toEqual([
      ["deploy", "start"],
      ["deploy", "done"],
    ]);
    const [m] = mines(sim);
    expect(m).toMatchObject({ kind: MINE_KIND.id, x: 7.5, y: 4.5, z: 0, owner: s.id, team: 0, def: "test-ap" });
    expect(of(log, "entity").map((e) => e.entityId)).toEqual([m!.id]);
    expect(of(log, "deploy")).toEqual([expect.objectContaining({ soldierId: s.id, item: MINE.id, entityId: m!.id, kind: MINE_KIND.id, x: 7.5, y: 4.5 })]);
    expect(held(s)!.count).toBe(2);
  });

  test("wherever the cursor is; a spot in a wall is pulled back to the soldier's side of it; let go early, nothing is placed", () => {
    const far = sapper(MINE.id);
    hold(far.sim, far.s.id, cmd({ aimAngle: 0, aimDist: 9, buttons: BUTTON.Fire }), 1.1);
    expect(mines(far.sim)[0]).toMatchObject({ x: 7.5, y: 4.5 });

    // Facing the range's west wall (its face at x = 1) from 1.5 m: its reach would be in the wall, so it goes short of it.
    const walled = sapper(MINE.id, 2.5);
    hold(walled.sim, walled.s.id, cmd({ aimAngle: Math.PI, aimDist: 1.5, buttons: BUTTON.Fire }), 1.1);
    const [short] = mines(walled.sim);
    expect(short!.x).toBeGreaterThanOrEqual(1);
    expect(short!.x).toBeLessThan(2.5);

    const early = sapper(MINE.id);
    const log = runTicks(early.sim, ticks(1.5), (i) => new Map([[early.s.id, cmd({ aimAngle: 0, aimDist: 1.5, buttons: i < ticks(0.5) ? BUTTON.Fire : 0 })]]));
    expect(of(log, "busy").map((e) => e.state)).toEqual(["start", "cancel"]);
    expect(mines(early.sim)).toHaveLength(0);
    expect(held(early.s)!.count).toBe(3);
  });

  test("at most `maxOwned` out: another takes the oldest's place", () => {
    const { sim, s } = sapper(MINE.id);
    const ids: number[] = [];
    for (const x of [5, 6, 7]) {
      s.x = x;
      hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 1, buttons: BUTTON.Fire }), 1.1);
      ids.push(mines(sim).at(-1)!.id);
      hold(sim, s.id, cmd(), 0.6);
    }
    expect(mines(sim).map((m) => m.id)).toEqual(ids.slice(1));
    expect(mines(sim).map((m) => m.x)).toEqual([8, 9]);
  });

  test("on the wall in front: on its face, low, facing out of it", () => {
    // (1.4 m from the wall's face, its reach 1.5: within it — an aim on the grid the sim holds it to is a hair off west.)
    const { sim, s } = sapper(BOX.id, 2.4);
    const log = hold(sim, s.id, cmd({ aimAngle: Math.PI, buttons: BUTTON.Fire }), TICK_DT);
    expect(of(log, "deploy")).toHaveLength(1);
    const [box] = mines(sim);
    expect(box!.x).toBeCloseTo(1.02, 9);
    expect(box).toMatchObject({ y: expect.closeTo(4.5, 4), z: 0.3, angle: 0, def: "test-box" });
    // Nothing within reach the other way: nothing placed.
    expect(of(hold(sim, s.id, cmd({ aimAngle: 0, buttons: BUTTON.Fire }), 0.6), "deploy")).toHaveLength(0);
  });
});

describe("detonating", () => {
  test("charges go down ahead at once; with none left the detonator stays in hand, and Alt sets off all of the soldier's", () => {
    const { sim, s } = sapper(CHARGE.id, 5.5, 2);
    const other = addAt(sim, 5.5, 6.5);
    sim.give(other.id, CHARGE.id);
    other.drawTimer = 0;
    hold(sim, other.id, cmd({ aimAngle: 0, buttons: BUTTON.Fire }), TICK_DT);
    runTicks(sim, ticks(1.2), (i) => new Map([[s.id, cmd({ aimAngle: 0, buttons: i === 0 || i === ticks(0.6) ? BUTTON.Fire : 0 })]]));
    const charges = sim.world.all(CHARGE_KIND);
    expect(charges.map((c) => c.owner)).toEqual([other.id, s.id, s.id]);
    expect(charges.filter((c) => c.owner === s.id).every((c) => c.x === 6.5 && c.y === 4.5)).toBe(true);
    const detonator = held(s)!;
    expect(detonator).toMatchObject({ def: CHARGE.id, count: 0 });
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), TICK_DT);
    expect(of(log, "detonate")).toEqual([expect.objectContaining({ soldierId: s.id, item: CHARGE.id, kind: CHARGE_KIND.id, count: 2 })]);
    expect(of(log, "entityEnd").map((e) => e.reason)).toEqual(["went-off", "went-off"]);
    // The other soldier's charge is not his to set off.
    expect(sim.world.all(CHARGE_KIND).map((c) => c.owner)).toEqual([other.id]);
    // With none left, Fire places nothing.
    expect(of(hold(sim, s.id, cmd({ aimAngle: 0, buttons: BUTTON.Fire }), 0.6), "deploy")).toHaveLength(0);
  });
});
