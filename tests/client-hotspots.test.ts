/**
 * Client CPU/GC hotspot regressions:
 *  - soldiers.ts: reused RigInput scratch object + off-screen unseen soldier IK gating with clean catch-up snap
 *  - roofs.ts: skip full w×h roof rebuild when map.version changes without roof/covered/canvas changes
 *  - grass.ts: skip full w×h grass scan when map.version changes without grass changes
 *  - props.ts: cached awning list + view-culled awning visibility checks
 */
import { describe, expect, test } from "bun:test";
import { ArmourWear } from "../src/client/armour-wear";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { FrameBuilder } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import { SoldierRig, type RigInput } from "../src/client/rig/rig";
import { DRAW_SCALE } from "../src/client/rig/space";
import { grassSystem } from "../src/client/systems/grass";
import { propsSystem } from "../src/client/systems/props";
import { roofsSystem } from "../src/client/systems/roofs";
import { soldierSystem } from "../src/client/systems/soldiers";
import { changeTile, resetTile } from "../src/sim/damage/tiles";
import { FLOOR, SOLID, SOLID_HEIGHT, TILE_FLAG, WALL, type MapDef } from "../src/sim/map-types";
import { harness } from "./effects-fixtures";

describe("client CPU/GC hotspots", () => {
  test("soldiers.ts reuses a single scratch RigInput object across soldiers and frames", () => {
    const h = harness({ fog: false });
    const sys = soldierSystem();
    sys.attach?.(h.ctx);
    const seen = new Set<RigInput>();
    const orig = SoldierRig.prototype.update;
    SoldierRig.prototype.update = function (this: SoldierRig, inp: RigInput) {
      seen.add(inp);
      return orig.call(this, inp);
    };
    try {
      for (let i = 0; i < 4; i++) {
        h.tick(1 / 60);
        sys.update?.(h.ctx, h.frame(1 / 60));
      }
      expect(seen.size).toBe(1);
    } finally {
      SoldierRig.prototype.update = orig;
      sys.dispose?.();
    }
  });

  test("soldiers.ts gates heavy IK for far off-screen unseen soldiers and snaps cleanly when entering view", () => {
    const BIG: MapDef = {
      id: "test-big-cull",
      name: "Big Cull",
      map: Array.from({ length: 60 }, (_, y) =>
        y === 0 || y === 59
          ? "#".repeat(80)
          : y === 5
            ? `#....A${".".repeat(33)}#${".".repeat(30)}B${".".repeat(8)}#`
            : `#${".".repeat(38)}#${".".repeat(39)}#`,
      ),
    };
    const h = harness({ map: BIG, fog: true });
    const sys = soldierSystem();
    sys.attach?.(h.ctx);
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    me.x = 5.5;
    me.y = 5.5;
    h.ctx.camera.snap(me.x, me.y);
    const farBot = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
    farBot.x = 70.5;
    farBot.y = 50.5;
    farBot.flashlight = false;
    // Frame 0 judges initial visibility.
    h.tick(1 / 60);
    sys.update?.(h.ctx, h.frame(1 / 60));

    let botRigUpdates = 0;
    let botArmourFollows = 0;
    let localRigUpdates = 0;
    const origRig = SoldierRig.prototype.update;
    const origArmour = ArmourWear.prototype.follow;
    SoldierRig.prototype.update = function (this: SoldierRig, inp: RigInput) {
      if (this.id === farBot.id) botRigUpdates++;
      if (this.id === me.id) localRigUpdates++;
      return origRig.call(this, inp);
    };
    ArmourWear.prototype.follow = function (this: ArmourWear, ...args: Parameters<ArmourWear["follow"]>) {
      if (args[1].id === farBot.id) botArmourFollows++;
      return origArmour.apply(this, args);
    };
    try {
      // Far off-screen unseen bot moves around for 10 frames: IK and armour follow must be skipped.
      for (let i = 0; i < 10; i++) {
        farBot.x = 70.5 - i * 0.2;
        h.tick(1 / 60);
        sys.update?.(h.ctx, h.frame(1 / 60));
      }
      expect(localRigUpdates).toBe(10);
      expect(botRigUpdates).toBe(0);
      expect(botArmourFollows).toBe(0);

      // Now bot enters player's camera view & sight: must snap cleanly to new position and resume IK.
      farBot.x = 9.5;
      farBot.y = 5.5;
      h.tick(1 / 60);
      sys.update?.(h.ctx, h.frame(1 / 60));
      expect(botRigUpdates).toBe(1);
      expect(botArmourFollows).toBe(1);
      const ext = DEBUG_EXT.soldier as { pose(id: number): { pelvis: { x: number; y: number } } | null };
      const p = ext.pose(farBot.id)!;
      expect(p.pelvis.x * DRAW_SCALE.xy).toBeCloseTo(9.5, 0);
      expect(p.pelvis.y * DRAW_SCALE.xy).toBeCloseTo(5.5, 0);
    } finally {
      SoldierRig.prototype.update = origRig;
      ArmourWear.prototype.follow = origArmour;
      sys.dispose?.();
    }
  });

  test("roofs.ts skips full roof rebuild when map.version changes on non-roof tiles, rebuilds on covered tile change", () => {
    const MAP: MapDef = {
      id: "test-roof-skip",
      name: "Roof Skip",
      map: [
        "##########",
        "#A.----.B#",
        "#..----..#",
        "#........#",
        "#........#",
        "##########",
      ],
    };
    const h = harness({ map: MAP, fog: false });
    const sys = roofsSystem();
    sys.attach?.(h.ctx);
    const builder = new FrameBuilder(createPost());
    builder.build(h.ctx, h.frame(0), [sys]);
    const ext = DEBUG_EXT.overhead as { stats(): { rects: number; drawn: number; rebuilds?: number } };
    const initialRebuilds = ext.stats().rebuilds ?? 0;
    const initialRects = ext.stats().rects;
    expect(initialRects).toBeGreaterThan(0);

    // Mutate an uncovered tile (e.g. door/sandbag): map.version increments, roof must NOT rebuild.
    changeTile(h.ctx.sim, 1, 4, { hp: 50, solid: SOLID.Low, height: SOLID_HEIGHT[SOLID.Low]!, wall: WALL.sandstone, flags: 0 });
    builder.build(h.ctx, h.frame(0), [sys]);
    expect(ext.stats().rebuilds).toBe(initialRebuilds);
    resetTile(h.ctx.sim, 1, 4);
    builder.build(h.ctx, h.frame(0), [sys]);
    expect(ext.stats().rebuilds).toBe(initialRebuilds);

    // Now add a new covered tile: roof MUST rebuild.
    changeTile(h.ctx.sim, 1, 3, { hp: 0, solid: SOLID.Floor, height: 0, wall: WALL.sandstone, flags: TILE_FLAG.Covered });
    builder.build(h.ctx, h.frame(0), [sys]);
    expect(ext.stats().rebuilds).toBe(initialRebuilds + 1);
    expect(ext.stats().rects).toBeGreaterThan(initialRects);
    sys.dispose?.();
  });

  test("grass.ts skips full map scan when map.version changes on non-grass tiles, and tracks grass changes accurately", () => {
    const MAP: MapDef = {
      id: "test-grass-skip",
      name: "Grass Skip",
      map: [
        "##########",
        "#A......B#",
        "#........#",
        "#........#",
        "#........#",
        "##########",
      ],
    };
    const h = harness({ map: MAP, fog: false });
    const sys = grassSystem();
    sys.attach?.(h.ctx);
    sys.update?.(h.ctx, h.frame(1 / 30));
    const ext = DEBUG_EXT.grass as { stats(): { any: boolean } };
    expect(ext.stats().any).toBe(false);

    // Spy on floorAt during a non-grass tile mutation: must NOT scan the full map.
    let floorReads = 0;
    const origFloorAt = h.ctx.sim.map.floorAt.bind(h.ctx.sim.map);
    h.ctx.sim.map.floorAt = (tx: number, ty: number) => {
      floorReads++;
      return origFloorAt(tx, ty);
    };
    try {
      changeTile(h.ctx.sim, 2, 2, { hp: 50, solid: SOLID.Low, height: SOLID_HEIGHT[SOLID.Low]!, wall: WALL.sandstone, flags: 0 });
      sys.update?.(h.ctx, h.frame(1 / 30));
      expect(floorReads).toBe(0);
      expect(ext.stats().any).toBe(false);

      // Turning a tile into grass updates `any` to true without a full map scan (dt=0 runs fit() without stepping press()).
      changeTile(h.ctx.sim, 3, 3, { hp: 0, solid: SOLID.Floor, height: 0, wall: WALL.sandstone, flags: 0, floor: FLOOR.grass });
      sys.update?.(h.ctx, h.frame(0));
      expect(floorReads).toBe(0);
      expect(ext.stats().any).toBe(true);

      // Another non-grass tile change while grass exists still does zero full-map scans.
      changeTile(h.ctx.sim, 4, 2, { hp: 50, solid: SOLID.Low, height: SOLID_HEIGHT[SOLID.Low]!, wall: WALL.sandstone, flags: 0 });
      sys.update?.(h.ctx, h.frame(0));
      expect(floorReads).toBe(0);
      expect(ext.stats().any).toBe(true);

      // Resetting that grass tile turns `any` back to false without a full map scan.
      resetTile(h.ctx.sim, 3, 3);
      sys.update?.(h.ctx, h.frame(0));
      expect(floorReads).toBe(0);
      expect(ext.stats().any).toBe(false);
    } finally {
      h.ctx.sim.map.floorAt = origFloorAt;
      sys.dispose?.();
    }
  });

  test("props.ts skips off-screen awnings in update() while still fading in-view awnings under visible soldiers", () => {
    const MAP: MapDef = {
      id: "test-awnings-cull",
      name: "Awnings Cull",
      map: Array.from({ length: 60 }, (_, y) =>
        y === 0 || y === 59
          ? "#".repeat(80)
          : y === 6
            ? `#.....A${".".repeat(62)}B${".".repeat(9)}#`
            : `#${".".repeat(78)}#`,
      ),
      props: [
        { prop: "awning", x: 6.5, y: 6.5, rot: 0, scale: 1 },
        { prop: "awning", x: 70.5, y: 50.5, rot: 0, scale: 1 },
        { prop: "barrel", x: 10.5, y: 10.5, rot: 0, scale: 1 },
      ],
    };
    const h = harness({ map: MAP, fog: false });
    const sys = propsSystem();
    sys.attach?.(h.ctx);
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    me.x = 6.5;
    me.y = 6.5;
    h.ctx.camera.snap(me.x, me.y);
    const farBot = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
    farBot.x = 70.5;
    farBot.y = 50.5;

    let farVisibilityChecks = 0;
    const origCanSee = h.ctx.visibility.canSeeSoldier.bind(h.ctx.visibility);
    h.ctx.visibility.canSeeSoldier = (x, y, z, id) => {
      if (x > 50) farVisibilityChecks++;
      return origCanSee(x, y, z, id);
    };
    try {
      for (let i = 0; i < 10; i++) sys.update?.(h.ctx, h.frame(1 / 60));
      expect(farVisibilityChecks).toBe(0);

      // In-view awning under local player must fade below 1.
      const builder = new FrameBuilder(createPost());
      const frame = builder.build(h.ctx, h.frame(1 / 60), [sys]);
      const inViewAwning = frame.entities.find((e) => e.shader === "awning");
      expect(inViewAwning).toBeDefined();
      expect(inViewAwning!.params[5]!).toBeLessThan(0.95);
    } finally {
      h.ctx.visibility.canSeeSoldier = origCanSee;
      sys.dispose?.();
    }
  });
});
