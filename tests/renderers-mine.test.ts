/**
 * The mine renderer (client/renderers/mine.ts, mine-beam.ts) through the
 * `entities` client system, headless: a mine is its look's model sunk into
 * the dirt, ringed for its own side; an enemy's hidden mine is drawn only
 * once the local player's team knows where it is (and then with a warning
 * ring); a tripwire stands on its wall, and its beam — once armed — is a
 * chain of glow streaks from its lens to the far wall; what it keeps per
 * mine goes with the mine.
 */
import { describe, expect, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { GLOW_KIND } from "../src/client/particles";
import type { EntityDraw, FrameView } from "../src/render/frame";
import { MINES } from "../src/sim/content";
import { MINE, type MineEntity } from "../src/sim/deployables/mine";
import { teamBit } from "../src/sim/deployables/spotting";
import { WALL_Z } from "../src/sim/items/deploy";
import { harness } from "./effects-fixtures";
import { aimAtMine } from "../src/client/aim-deployed";
import { RANGE_DEF } from "./sim-fixtures";

/** The model draws standing at (x, y) (uP[3].xy: where a model lies; the range's rack holds a gun of its own). */
const modelsAt = (list: readonly EntityDraw[], x: number, y: number) => {
  const [fx, fy] = new Float32Array([x, y]);
  return list.filter((e) => e.shader === "model" && e.params[12] === fx && e.params[13] === fy);
};
const stats = () => DEBUG_EXT.entities!.stats!() as { drawn: Record<string, number>; hidden: number; held: Record<string, number> };

/** Glow particles of `kind` in the frame. */
function glows(view: FrameView, kind: number): number {
  let n = 0;
  for (let i = 0; i < view.glow.count; i++) if (Math.floor(view.glow.data[i * 12 + 11]! + 1e-4) === kind) n++;
  return n;
}

/** A harness on the test range, and a mine of `def` planted at (x, y) (a wall mine: z WALL_Z, facing `angle`) by soldier `owner`. */
function planted(def: string, x: number, y: number, o: { enemy?: boolean; angle?: number; armed?: boolean } = {}) {
  const h = harness({ entities: true, fog: true, map: RANGE_DEF });
  const sim = h.ctx.sim;
  const me = sim.soldier(h.ctx.localId)!;
  const them = sim.state.soldiers.find((s) => s.team === 1)!;
  me.x = x - 3;
  me.y = y;
  them.x = 40;
  them.y = 2;
  const wall = def === "tripwire";
  const m = MINE.deploy!(sim, o.enemy ? them : me, def, { x, y, z: wall ? WALL_Z : 0, angle: o.angle ?? 0 });
  if (o.armed !== false) m.armIn = 0;
  h.ctx.camera.snap(x, y);
  return { h, m };
}

describe("the mine renderer", () => {
  test("its own side's mine: the model sunk into the dirt at the floor's order, and its ring", () => {
    const { h, m } = planted("ap-mine", 10.5, 4.5);
    const view = h.build();
    const drawn = modelsAt(view.entities, m.x, m.y);
    expect(drawn).toHaveLength(1);
    // Below the floor: only its top shows.
    expect(drawn[0]!.params[2]!).toBeLessThan(0);
    expect(drawn[0]!.order).toBe(2);
    expect(glows(view, GLOW_KIND.Ring)).toBe(1);
    expect(stats().drawn.mine).toBe(1);
  });

  test("an enemy's ground mine stays hidden even if spotted, then glows as it triggers", () => {
    const { h, m } = planted("ap-mine", 10.5, 4.5, { enemy: true });
    expect(modelsAt(h.build().entities, m.x, m.y)).toHaveLength(0);
    m.seen |= teamBit(0);
    expect(modelsAt(h.build().entities, m.x, m.y)).toHaveLength(0);
    m.fuse = 0.25;
    const view = h.build();
    expect(modelsAt(view.entities, m.x, m.y)).toHaveLength(1);
    expect(glows(view, GLOW_KIND.Ring)).toBe(1);
  });

  test("a tripwire on its wall: its box over the floor's things, and once armed its beam across to the far wall", () => {
    // The range's south wall's face is at y = 8: a box there facing north (-y) has its beam run 7 m to the north wall.
    const { h, m } = planted("tripwire", 12.5, 7.98, { angle: -Math.PI / 2, armed: false });
    expect(m.beam).toBeCloseTo(6.98, 6);
    const unarmed = h.build();
    expect(modelsAt(unarmed.entities, m.x, m.y).map((e) => e.order)).toEqual([3]);
    expect(glows(unarmed, GLOW_KIND.Streak)).toBe(0);
    m.armIn = 0;
    const armed = h.build();
    // The core and its glow: each a chain of streaks from the lens to the wall.
    expect(glows(armed, GLOW_KIND.Streak)).toBeGreaterThanOrEqual(2 * 12);
  });

  test("a tripwire's beam stops at whoever stands in it", () => {
    const { h, m } = planted("tripwire", 12.5, 7.98, { angle: -Math.PI / 2 });
    const whole = glows(h.build(), GLOW_KIND.Streak);
    // The player steps into it 2 m out from the wall: the beam is drawn to them, no further.
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    me.x = m.x;
    me.y = m.y - 2;
    const cut = glows(h.build(), GLOW_KIND.Streak);
    expect(cut).toBeGreaterThan(0);
    expect(cut).toBeLessThan(whole / 2);
  });

  test("what it keeps for a mine goes with the mine", () => {
    const { h, m } = planted("ap-mine", 10.5, 4.5, { armed: false });
    const sim = h.ctx.sim;
    sim.events.emit("mineArmed", { entityId: m.id, def: m.def, item: m.item, owner: m.owner, x: m.x, y: m.y, z: m.z });
    h.build();
    expect(stats().held.mine).toBe(1);
    sim.world.remove(m as MineEntity, "removed");
    h.build();
    expect(stats().held.mine ?? 0).toBe(0);
  });
});

describe("aiming at a mine (client/aim-deployed.ts)", () => {
  /** The cursor over (x, y) at height z, in screen units. */
  const cursor = (h: ReturnType<typeof harness>, x: number, y: number, z: number) => h.ctx.camera.worldToScreen(x, y, 16 / 9, z);

  test("a gun with the cursor on a tripwire's box the player sees: aimed at it, to its middle; off it, nothing", () => {
    const { h, m } = planted("tripwire", 10.5, 4.5);
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    h.ctx.sim.give(me.id, "carbine");
    const mid = m.z + (MINES.get("tripwire").body.z0 + MINES.get("tripwire").body.z1) / 2;
    const c = cursor(h, m.x, m.y, mid);
    const aim = aimAtMine(h.ctx, h.ctx.camera, me, c.x, c.y, 16 / 9);
    expect(aim).not.toBeNull();
    expect(aim!.angle).toBeCloseTo(Math.atan2(m.y - me.y, m.x - me.x), 9);
    expect(aim!.dist).toBeCloseTo(Math.hypot(m.x - me.x, m.y - me.y), 9);
    expect(aim!.z).toBeCloseTo(mid, 9);
    const off = cursor(h, m.x + 1.5, m.y, mid);
    expect(aimAtMine(h.ctx, h.ctx.camera, me, off.x, off.y, 16 / 9)).toBeNull();
    // Not with a grenade in hand.
    h.ctx.sim.give(me.id, "he");
    me.hand = me.items.find((i) => i.def === "he")!.uid;
    expect(aimAtMine(h.ctx, h.ctx.camera, me, c.x, c.y, 16 / 9)).toBeNull();
  });

  test("never at a land mine (the playtest: rounds pass it by), AP or AT, its own side's or an enemy's it knows", () => {
    for (const def of ["ap-mine", "at-mine"]) {
      for (const enemy of [false, true]) {
        const { h, m } = planted(def, 10.5, 4.5, { enemy });
        const me = h.ctx.sim.soldier(h.ctx.localId)!;
        h.ctx.sim.give(me.id, "carbine");
        m.seen |= teamBit(0);
        const c = cursor(h, m.x, m.y, 0.03);
        expect(aimAtMine(h.ctx, h.ctx.camera, me, c.x, c.y, 16 / 9)).toBeNull();
      }
    }
  });
});
