/**
 * The portal gun's portals (sim/portals/, content/portal.ts): where a bolt
 * opens one — wall and tall-block faces with room for the opening, nudged
 * along the face to fit, never a low block, the floor, a short stub or
 * nothing —, the same end moving, portals of other ends and owners in the
 * way, and the gun itself (Fire blue, Alt orange, charges coming back).
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { heldDef } from "../src/sim/items/inventory";
import { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { bolt, openPortal, openPortals, PORTAL_YARD, ticks } from "./portal-fixtures";
import { addAt, arm, cmd, hold, of, runTicks } from "./sim-fixtures";

const N = -Math.PI / 2;
const E = 0;
const S = Math.PI / 2;
const W = Math.PI;

const yard = (): Sim => new Sim(PORTAL_YARD, { seed: 3 });

/** Fly bolts until none is left (≤ 2 s): the log. */
const settle = (sim: Sim) => runTicks(sim, ticks(2));

describe("where a portal opens", () => {
  test("on a wall's face, centred where the bolt struck, facing out of it", () => {
    const sim = yard();
    bolt(sim, 1, 0, 8.3, 8, N);
    const log = settle(sim);
    const opened = of(log, "portal");
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatchObject({ owner: 1, end: 0, nx: 0, ny: 1, replaced: -1 });
    expect(opened[0]!.x).toBeCloseTo(8.3, 9);
    expect(opened[0]!.y).toBe(5);
    const [p] = openPortals(sim);
    expect(p).toMatchObject({ kind: "portal", owner: 1, end: 0, nx: 0, ny: 1, tx: 8, ty: 4, lo: 4, hi: 12, half: 0.6, top: 2.05 });
    expect(of(log, "portalFizzle")).toEqual([]);
  });

  test("on a tall block's face too (3 m), and on a wall across x", () => {
    const sim = yard();
    bolt(sim, 1, 0, 7.5, 14, S);
    bolt(sim, 1, 1, 20, 11.2, E);
    settle(sim);
    const [a, b] = openPortals(sim);
    expect(a).toMatchObject({ end: 0, x: 7.5, y: 17, nx: 0, ny: -1, tx: 7, ty: 17, lo: 6, hi: 10 });
    expect(b).toMatchObject({ end: 1, x: 24, nx: -1, ny: 0, tx: 24, ty: 11, lo: 8, hi: 15 });
    expect(b!.y).toBeCloseTo(11.2, 9);
  });

  test("slides along the face to fit, near its end; fizzles when that is too far", () => {
    const sim = yard();
    // 0.2 m from W1's west end: the opening (1.2 m) slides to 0.6 m in.
    bolt(sim, 1, 0, 4.2, 8, N);
    settle(sim);
    expect(openPortals(sim)[0]!.x).toBeCloseTo(4.6, 9);
    // Past the end of the wall the bolt flies on to the border: that face is long, it opens there.
    const sim2 = yard();
    bolt(sim2, 1, 0, 12.4, 8, N);
    const log2 = settle(sim2);
    expect(of(log2, "portal")[0]).toMatchObject({ y: 1, ny: 1 });
  });

  test("a low block, a short stub of wall, the floor and thin air fizzle", () => {
    const cases: [number, number, number, number, number][] = [
      // x, y, yaw, z, pitch
      [4.5, 13, N, 0.5, 0], // the crate at (4, 10): 0.95 m
      [12.5, 16, N, 1.2, 0], // the one-tile stub at (12, 13)
      [8, 8, N, 1.2, -0.5], // straight down into the floor
    ];
    for (const [x, y, yaw, z, pitch] of cases) {
      const sim = yard();
      bolt(sim, 1, 0, x, y, yaw, z, pitch);
      const log = settle(sim);
      expect({ at: [x, y], opened: of(log, "portal").length }).toEqual({ at: [x, y], opened: 0 });
      expect(of(log, "portalFizzle")).toHaveLength(1);
    }
    // Thin air: its range run out (a fuse cut short here: the gun's 82 m reach no wall in this yard) — in the air, no surface.
    const sim = yard();
    bolt(sim, 1, 0, 15, 10, S, 1.2, 0, 0.05);
    const log = settle(sim);
    expect(of(log, "portal")).toEqual([]);
    expect(of(log, "portalFizzle")).toEqual([expect.objectContaining({ owner: 1, end: 0, nx: 0, ny: 0, nz: 0 })]);
    // A bolt with room to fly strikes the border's face and opens there.
    const sim2 = yard();
    bolt(sim2, 1, 0, 15, 10, S);
    expect(of(settle(sim2), "portal")[0]).toMatchObject({ ny: -1, y: 19 });
  });

  test("the same end again moves the portal; the other end and other owners' stay", () => {
    const sim = yard();
    bolt(sim, 1, 0, 6, 8, N);
    bolt(sim, 1, 1, 20, 10, E);
    bolt(sim, 2, 0, 10, 8, N);
    settle(sim);
    const before = openPortals(sim).map((p) => [p.owner, p.end, p.id]);
    expect(before).toHaveLength(3);
    const first = openPortals(sim).find((p) => p.owner === 1 && p.end === 0)!;
    bolt(sim, 1, 0, 20, 13, E);
    const log = settle(sim);
    const moved = of(log, "portal")[0]!;
    expect(moved).toMatchObject({ owner: 1, end: 0, replaced: first.id, nx: -1 });
    expect(of(log, "portalClose")).toEqual([expect.objectContaining({ entityId: first.id, reason: "moved", owner: 1, end: 0 })]);
    expect(of(log, "entityEnd")).toContainEqual(expect.objectContaining({ entityId: first.id, kind: "portal", reason: "moved" }));
    // Id order: the moved one is the newest.
    const now = openPortals(sim).map((p) => [p.owner, p.end]);
    expect(now.at(-1)).toEqual([1, 0]);
    expect(now.slice(0, 2).sort()).toEqual([
      [1, 1],
      [2, 0],
    ]);
  });

  test("an opening never overlaps another portal on the same face: it slides clear of it, or fizzles", () => {
    const sim = yard();
    // Owner 2's portal on W2 at y 11 (8 … 15 free): a bolt striking right on it opens beside it.
    openPortal(sim, 2, 0, 24, 11, -1, 0, 8, 15);
    bolt(sim, 1, 1, 20, 11.3, E);
    settle(sim);
    const mine = openPortals(sim).find((p) => p.owner === 1)!;
    expect(Math.abs(mine.y - 11)).toBeGreaterThanOrEqual(1.2 - 1e-9);
    expect(Math.abs(mine.y - 11.3)).toBeLessThanOrEqual(1.25);
  });

  test("a soldier leaving the game takes its portals with it", () => {
    const sim = yard();
    const s = addAt(sim, 8, 8, { aim: N });
    openPortal(sim, s.id, 0, 8, 5, 0, 1, 4, 12);
    openPortal(sim, s.id, 1, 24, 11, -1, 0, 8, 15);
    sim.removeSoldier(s.id);
    expect(openPortals(sim)).toEqual([]);
  });
});

describe("the portal gun", () => {
  test("is a heavy item (key 5) of two self-charging charges: Fire opens blue, Alt orange", () => {
    const def = ITEMS.get("portal-gun");
    expect(def).toMatchObject({ category: "heavy", droppable: true });
    expect(def.fire).toMatchObject({ kind: "projectile", projectile: "portal-blue" });
    expect(def.alt).toMatchObject({ kind: "projectile", projectile: "portal-orange" });
    expect(def.bot).toBeUndefined();
    const sim = yard();
    const s = addAt(sim, 8, 8, { aim: N });
    arm(sim, s, "portal-gun");
    expect(heldDef(s).id).toBe("portal-gun");
    const log = [...hold(sim, s.id, cmd({ aimAngle: N, aimDist: 3, buttons: BUTTON.Fire }), TICK_DT), ...hold(sim, s.id, cmd({ aimAngle: N, aimDist: 3 }), 0.6)];
    log.push(...hold(sim, s.id, cmd({ aimAngle: E, aimDist: 16, buttons: BUTTON.Alt }), TICK_DT), ...hold(sim, s.id, cmd({ aimAngle: E, aimDist: 16 }), 0.6));
    expect(of(log, "launch").map((e) => e.def)).toEqual(["portal-blue", "portal-orange"]);
    expect(of(log, "portal").map((e) => [e.owner, e.end, e.nx, e.ny])).toEqual([
      [s.id, 0, 0, 1],
      [s.id, 1, -1, 0],
    ]);
  });

  test("its charges come back: two quick shots, then it waits for a charge", () => {
    const sim = yard();
    const s = addAt(sim, 8, 8, { aim: N });
    const it = arm(sim, s, "portal-gun");
    expect(it.mag).toBe(2);
    const tap = (buttons: number) => [...hold(sim, s.id, cmd({ aimAngle: N, aimDist: 3, buttons }), TICK_DT), ...hold(sim, s.id, cmd({ aimAngle: N, aimDist: 3 }), 0.42)];
    const log = [...tap(BUTTON.Fire), ...tap(BUTTON.Alt)];
    expect(of(log, "launch")).toHaveLength(2);
    expect(it.mag).toBeLessThanOrEqual(1);
    hold(sim, s.id, cmd({ aimAngle: N, aimDist: 3 }), 1);
    expect(it.mag).toBe(2);
  });
});
