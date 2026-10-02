/**
 * A soldier's ghosts (client/rig/ghosts.ts; the soldier system leaves them for a jump that says the way it came — a
 * rewind — whose item's look has them): where they stand along the way, how solid each is and how they fade one after
 * another toward the soldier, that they cast no shadow and show only where the local eye sees.
 */
import { describe, expect, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { FrameBuilder } from "../src/client/frame-builder";
import { lookOf } from "../src/client/looks";
import type { GhostLook } from "../src/client/looks/types";
import { createPost } from "../src/client/post";
import { GHOST_CLEAR, ghostSpots } from "../src/client/rig/ghosts";
import { soldierSystem } from "../src/client/systems/soldiers";
import { BACKSTEP_HOURGLASS } from "../src/sim/content/arcana/space";
import type { SimEventMap } from "../src/sim/events";
import type { MapDef } from "../src/sim/map-types";
import { harness } from "./effects-fixtures";

const GLASS = BACKSTEP_HOURGLASS.id;
const G: GhostLook = { count: 7, gap: 0.9, alpha: 0.5, fade: 0.5, sweep: 0.4 };

/** A way from (x0, y) east to (x1, y), a point every `step` m: oldest first, as a rewind's `path` is. */
function east(x0: number, x1: number, y: number, step = 0.3): number[] {
  const out: number[] = [];
  for (let x = x0; x < x1 - 1e-9; x += step) out.push(x, y);
  out.push(x1, y);
  return out;
}

describe("where a trail's ghosts stand", () => {
  test("from where it left back toward the soldier: evenly, the look's count at most, the last short of the soldier", () => {
    const spots = ghostSpots(east(0, 10, 3), G);
    expect(spots).toHaveLength(G.count);
    expect(spots[0]).toMatchObject({ x: 10, y: 3, along: 0 });
    expect(spots[0]!.angle).toBeCloseTo(0, 9);
    const last = spots[spots.length - 1]!;
    expect(last.x).toBeCloseTo(GHOST_CLEAR, 9);
    expect(last.along).toBeCloseTo(1, 9);
    const gaps = spots.slice(1).map((s, i) => spots[i]!.x - s.x);
    for (const g of gaps) expect(g).toBeCloseTo((10 - GHOST_CLEAR) / (G.count - 1), 9);
  });

  test("a short way has fewer — never closer than the look's gap —, a step's worth none", () => {
    // 2.9 m: 2.1 usable, two gaps of 0.9 fit: three ghosts.
    expect(ghostSpots(east(0, 2.9, 3), G).map((s) => Math.round(s.x * 100) / 100)).toEqual([2.9, 1.85, 0.8]);
    expect(ghostSpots(east(0, 1.2, 3), G).map((s) => s.x)).toEqual([1.2]);
    expect(ghostSpots(east(0, 0.7, 3), G)).toEqual([]);
    expect(ghostSpots([4, 4], G)).toEqual([]);
    expect(ghostSpots(east(0, 10, 3), { ...G, count: 0 })).toEqual([]);
  });

  test("round a corner and through a standstill: every spot on the way, turned as the way went there", () => {
    // East 4 m, a second standing still, then south 4 m (oldest first).
    const south = east(2.3, 6, 0).filter((_, i) => i % 2 === 0).flatMap((y) => [5, y]);
    const path = [...east(1, 5, 2), 5, 2, 5, 2, 5, 2, ...south];
    const spots = ghostSpots(path, G);
    expect(spots.length).toBeGreaterThan(4);
    for (const s of spots) {
      const onEast = Math.abs(s.y - 2) < 1e-9 && s.x >= 1 - 1e-9 && s.x <= 5 + 1e-9;
      const onSouth = Math.abs(s.x - 5) < 1e-9 && s.y >= 2 - 1e-9 && s.y <= 6 + 1e-9;
      expect({ spot: [s.x, s.y], on: onEast || onSouth }).toEqual({ spot: [s.x, s.y], on: true });
      // Heading: south (π/2) on the last leg, east (0) on the first.
      if (s.y > 2 + 1e-6) expect(s.angle).toBeCloseTo(Math.PI / 2, 9);
      else if (s.x < 5 - 1e-6) expect(s.angle).toBeCloseTo(0, 9);
    }
    expect(spots[0]).toMatchObject({ x: 5, y: 6 });
  });
});

/** An open yard with a walled room in its east: the local player (A) in the open, its enemy (B) in the room. */
const YARD: MapDef = {
  id: "test-ghost-yard",
  name: "Ghost yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHH",
    "HA..............#......H",
    "H...............#......H",
    "H...............#......H",
    "H...............#.....BH",
    "HHHHHHHHHHHHHHHHHHHHHHHH",
  ],
};

function yard(fog = false) {
  const h = harness({ map: YARD, fog });
  const sys = soldierSystem();
  sys.attach?.(h.ctx);
  const builder = new FrameBuilder(createPost());
  const frame = (dt = 1 / 60) => {
    h.tick(dt);
    sys.update?.(h.ctx, h.frame(dt));
  };
  const view = () => builder.build(h.ctx, h.frame(0), [sys]);
  const ghosts = (): number[] => (DEBUG_EXT.soldier!.ghosts as () => number[])();
  const [me, them] = h.ctx.sim.state.soldiers;
  return { h, sys, frame, view, ghosts, me: me!, them: them! };
}

const rewound = (soldierId: number, path: number[], x: number, y: number): SimEventMap["warp"] => ({ soldierId, how: "rewind", item: GLASS, x, y, x2: path[0]!, y2: path[1]!, sourceId: -1, otherId: -1, back: 3, hp: 100, armour: 0, path });

describe("a rewind's ghosts, drawn", () => {
  test("left along the way it came: more solid the nearer the soldier, without shadows, gone within a second", () => {
    const { h, frame, view, ghosts, me, sys } = yard();
    const L = lookOf(GLASS)!.warp!.ghosts!;
    Object.assign(me, { x: 12.5, y: 2.5 });
    frame();
    const before = view();
    const bodies = before.entities.filter((e) => e.shader === "soldier").length;
    const shadows = before.entities.filter((e) => e.shader === "soldier-shadow").length;
    // Back along 10 m to (2.5, 2.5).
    Object.assign(me, { x: 2.5, y: 2.5 });
    h.emit("warp", rewound(me.id, east(2.5, 12.3, 2.5), 12.5, 2.5));
    expect(ghosts()).toHaveLength(L.count);
    // The far end (where it left) first: each nearer the soldier more solid, none more than the look's.
    const solid = ghosts();
    expect([...solid].sort((a, b) => a - b)).toEqual(solid);
    expect(solid[solid.length - 1]).toBeCloseTo(L.alpha, 9);
    expect(solid[0]).toBeGreaterThan(0.1);
    frame();
    const now = view();
    const drawn = now.entities.filter((e) => e.shader === "soldier");
    expect(drawn.length).toBe(bodies + L.count);
    expect(now.entities.filter((e) => e.shader === "soldier-shadow").length).toBe(shadows);
    // One stands where it left; none on the soldier.
    expect(drawn.some((e) => Math.hypot(e.params[0]! - 12.5, e.params[1]! - 2.5) < 0.05 && e.params[5]! < 1)).toBe(true);
    expect(drawn.filter((e) => Math.hypot(e.params[0]! - 2.5, e.params[1]! - 2.5) < GHOST_CLEAR - 0.05).length).toBe(1);
    // They fade from the far end: a moment on, the far one is fainter than it was, the near one as solid as ever.
    for (let i = 0; i < 12; i++) frame();
    const later = ghosts();
    expect(later[0]).toBeLessThan(solid[0]!);
    expect(later[later.length - 1]).toBeCloseTo(L.alpha, 9);
    for (let i = 0; i < 60; i++) frame();
    expect(ghosts()).toEqual([]);
    expect(view().entities.filter((e) => e.shader === "soldier").length).toBe(bodies);
    sys.dispose?.();
  });

  test("an enemy's are left only where the local eye sees; a jump that says no way leaves none", () => {
    const { h, frame, ghosts, me, them, sys } = yard(true);
    frame();
    // Inside its walled room: nothing of its trail shows.
    h.emit("warp", rewound(them.id, [18.5, 1.5, 18.5, 2.5, 18.5, 3.5, 20.5, 4.5], 22.5, 4.5));
    expect(ghosts()).toEqual([]);
    // The local player's own show wherever they are; a teleport (no path) leaves none.
    h.emit("warp", rewound(me.id, east(1.5, 9, 1.5), 9.2, 1.5));
    const mine = ghosts().length;
    expect(mine).toBeGreaterThan(3);
    h.emit("warp", { soldierId: me.id, how: "teleport", item: "rift-dagger", x: 9, y: 1.5, x2: 3, y2: 3, sourceId: 5, otherId: -1 });
    expect(ghosts()).toHaveLength(mine);
    h.emit("reset", {} as SimEventMap["reset"]);
    expect(ghosts()).toEqual([]);
    sys.dispose?.();
  });
});
