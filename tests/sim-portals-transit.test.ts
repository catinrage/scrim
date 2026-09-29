/**
 * Through a linked pair (sim/portals/transit.ts, rounds.ts): soldiers walking
 * in come out of the other end moving the other way, turned — clear of the
 * walls, never stuck —; grenades and launched rounds fly on with their
 * velocity turned; a hitscan round flies on out of the other end into what is
 * there (hops, range, falloff); a lone portal is only a wall; and it is all
 * deterministic, and nothing changes without portals.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { throwLaunch } from "../src/sim/projectiles/throw";
import { PROJECTILES } from "../src/sim/content";
import { spawnProjectile, type ProjectileEntity } from "../src/sim/projectiles/projectile";
import { links, turnOf } from "../src/sim/portals/transit";
import { Sim } from "../src/sim/sim";
import { SOLDIER_RADIUS } from "../src/sim/types";
import { bolt, openPortal, openPortals, PORTAL_YARD, ticks, yardPair } from "./portal-fixtures";
import { addAt, arm, cmd, hold, of, runTicks } from "./sim-fixtures";

const N = -Math.PI / 2;
const E = 0;
const W = Math.PI;

const yard = (): Sim => new Sim(PORTAL_YARD, { seed: 3, rules: { botsAi: false } });

/** Is the circle at (x, y) of radius r clear of every solid tile? */
function clearOfWalls(sim: Sim, x: number, y: number, r: number): boolean {
  for (let ty = Math.floor(y - r); ty <= Math.floor(y + r); ty++)
    for (let tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++) {
      if (!sim.map.isSolid(tx, ty)) continue;
      const cx = Math.min(tx + 1, Math.max(tx, x));
      const cy = Math.min(ty + 1, Math.max(ty, y));
      if (Math.hypot(x - cx, y - cy) < r - 1e-9) return false;
    }
  return true;
}

describe("the pairs", () => {
  test("link only when both ends of one owner's pair are open, one link each way", () => {
    const sim = yard();
    const a = openPortal(sim, 1, 0, 8, 5, 0, 1, 4, 12);
    expect(links(sim.world)).toEqual([]);
    openPortal(sim, 2, 1, 24, 11, -1, 0, 8, 15);
    expect(links(sim.world)).toEqual([]);
    const b = openPortal(sim, 1, 1, 24, 13, -1, 0, 8, 15);
    expect(links(sim.world).map((l) => [l.from.id, l.to.id])).toEqual([
      [a.id, b.id],
      [b.id, a.id],
    ]);
    // Facing +y in, facing −x out: a heading turns a quarter to the right (north becomes west).
    expect(turnOf(links(sim.world)[0]!)).toBeCloseTo(-Math.PI / 2, 12);
  });
});

describe("soldiers", () => {
  test("walking into a portal: out of the other end, moving away from it at the same speed, the aim turned", () => {
    const sim = yard();
    const s = addAt(sim, 8.2, 7, { aim: N });
    const [a, b] = yardPair(sim, s.id);
    const log = hold(sim, s.id, cmd({ moveY: -1, aimAngle: N, aimDist: 5 }), 0.8);
    const through = of(log, "transit");
    expect(through).toHaveLength(1);
    expect(through[0]).toMatchObject({ id: s.id, what: "soldier", from: a.id, to: b.id });
    expect(through[0]!.turn).toBeCloseTo(-Math.PI / 2, 12);
    // In 0.2 m to the right of blue's centre (walking north: east), out 0.2 m to the right of orange's (walking west: north).
    const t = through[0]!;
    expect(t.y).toBeCloseTo(5 + SOLDIER_RADIUS, 1);
    expect(t.x2).toBeCloseTo(24 - SOLDIER_RADIUS - 0.02, 9);
    expect(t.y2).toBeCloseTo(10.8, 9);
    // Still holding "north" after it, it walks on west (the command's north is north): it was moving west as it came out.
    expect(s.x).toBeLessThan(24 - SOLDIER_RADIUS);
    expect(clearOfWalls(sim, s.x, s.y, SOLDIER_RADIUS)).toBe(true);
  });

  test("the velocity it had going in comes out turned: into blue northward, out of orange westward", () => {
    const sim = yard();
    const s = addAt(sim, 8, 5.6, { aim: N });
    yardPair(sim, s.id);
    s.vx = 0;
    s.vy = -4.7;
    let seen = false;
    for (let i = 0; i < 20 && !seen; i++) {
      const log = hold(sim, s.id, cmd({ moveY: -1, aimAngle: N }), 1 / 64);
      if (of(log, "transit").length > 0) {
        seen = true;
        expect(s.vx).toBeLessThan(-4);
        expect(Math.abs(s.vy)).toBeLessThan(1e-9);
      }
    }
    expect(seen).toBe(true);
  });

  test("touching the face beside the opening, or only sliding along it, does not go through", () => {
    const sim = yard();
    const s = addAt(sim, 9.2, 5.5, { aim: N });
    yardPair(sim, s.id);
    // 1.2 m right of blue's centre: against W1 but outside the opening.
    expect(of(hold(sim, s.id, cmd({ moveY: -1 }), 0.5), "transit")).toEqual([]);
    // Sliding along the face across the opening, pressing nothing into it.
    s.x = 6;
    s.y = 5 + SOLDIER_RADIUS;
    expect(of(hold(sim, s.id, cmd({ moveX: 1 }), 0.8), "transit")).toEqual([]);
  });

  test("a lone portal is only a wall", () => {
    const sim = yard();
    const s = addAt(sim, 8, 7, { aim: N });
    openPortal(sim, s.id, 0, 8, 5, 0, 1, 4, 12);
    hold(sim, s.id, cmd({ moveY: -1 }), 1);
    expect(s.y).toBeCloseTo(5 + SOLDIER_RADIUS, 6);
  });

  test("walking in from every angle and place in the opening: out clear of every wall, never stuck", () => {
    for (let k = 0; k < 24; k++) {
      const sim = yard();
      const s = addAt(sim, 7.55 + (k % 6) * 0.18, 6.5, { aim: N });
      yardPair(sim, s.id);
      const mx = ((k % 5) - 2) * 0.35;
      const log = hold(sim, s.id, cmd({ moveX: mx, moveY: -1 }), 1);
      if (of(log, "transit").length === 0) continue;
      expect(clearOfWalls(sim, s.x, s.y, SOLDIER_RADIUS)).toBe(true);
      // And it can walk away from the exit.
      const x0 = s.x;
      hold(sim, s.id, cmd({ moveX: -1 }), 0.5);
      expect(s.x).toBeLessThan(x0 - 1);
    }
  });
});

/** A projectile of `def` from (x, y, z) at velocity (vx, vy, vz) (a sandbox action). */
function fly(sim: Sim, def: string, x: number, y: number, z: number, vx: number, vy: number, vz: number, owner = -1): ProjectileEntity {
  return spawnProjectile(sim, { def, item: def, owner, team: 0, x, y, z, vx, vy, vz });
}

describe("what flies", () => {
  test("a grenade thrown into blue flies on out of orange, its velocity turned", () => {
    const sim = yard();
    yardPair(sim, 9);
    const g = fly(sim, "he", 8, 8, 1, 0, -9, 1);
    let through: ReturnType<typeof of<"transit">> = [];
    for (let i = 0; i < ticks(0.6) && through.length === 0; i++) {
      through = of(runTicks(sim, 1), "transit");
      if (through.length > 0) {
        expect(through[0]).toMatchObject({ id: g.id, what: "projectile" });
        // Out of orange going west (−x), no sideways speed.
        expect(g.vx).toBeLessThan(-5);
        expect(Math.abs(g.vy)).toBeLessThan(1e-9);
        expect(g.x).toBeLessThan(24);
        expect(Math.abs(g.y - 11)).toBeLessThan(0.1);
      }
    }
    expect(through).toHaveLength(1);
    // It never bounced off W1 where blue is.
    expect(clearOfWalls(sim, g.x, g.y, 0.06)).toBe(true);
  });

  test("a grenade rolling into the opening goes through too; one rolling into the wall beside it bounces", () => {
    const sim = yard();
    yardPair(sim, 9);
    const g = fly(sim, "smoke", 8, 6, 0, 0, -6, 0);
    const log = runTicks(sim, ticks(1));
    expect(of(log, "transit").filter((e) => e.id === g.id)).toHaveLength(1);
    const sim2 = yard();
    yardPair(sim2, 9);
    const h = fly(sim2, "smoke", 10.5, 6, 0, 0, -6, 0);
    const log2 = runTicks(sim2, ticks(1));
    expect(of(log2, "transit")).toEqual([]);
    expect(of(log2, "bounce").some((e) => e.grenadeId === h.id && e.ny === 1)).toBe(true);
  });

  test("a bolt fired into blue opens its portal on the far side of orange: a portal shot through a portal", () => {
    const sim = yard();
    yardPair(sim, 9);
    // Owner 9's orange end moves: fired into blue, out of orange westward, it strikes the west border's face.
    bolt(sim, 9, 1, 8, 8, N);
    const log = runTicks(sim, ticks(1));
    expect(of(log, "transit")).toHaveLength(1);
    const opened = of(log, "portal")[0]!;
    expect(opened).toMatchObject({ owner: 9, end: 1, x: 1, nx: 1, ny: 0 });
    expect(opened.y).toBeCloseTo(11, 6);
  });

  test("a throw's arc aimed at blue is solved without portals (the sim's physics, not the prediction), and nothing sticks in a wall", () => {
    const sim = yard();
    yardPair(sim, 9);
    for (let k = 0; k < 16; k++) {
      const x = 7.5 + k * 0.07;
      const l = throwLaunch(sim.map, { x, y: 9, aim: N, aimDist: 5 }, PROJECTILES.get("he"));
      const g = fly(sim, "he", l.x, l.y, l.z, l.vx, l.vy, l.vz);
      for (let i = 0; i < ticks(1.5) && sim.world.get(g.id); i++) {
        runTicks(sim, 1);
        if (sim.world.get(g.id)) expect(clearOfWalls(sim, g.x, g.y, 0.059)).toBe(true);
      }
    }
  });
});

describe("rounds", () => {
  test("a round into blue flies on out of orange into the soldier standing there", () => {
    const sim = yard();
    const shooter = addAt(sim, 8, 9, { aim: N, team: 0 });
    const target = addAt(sim, 21, 11, { aim: E, team: 1 });
    const [a, b] = yardPair(sim, shooter.id);
    arm(sim, shooter, "carbine");
    const log = hold(sim, shooter.id, cmd({ aimAngle: N, aimDist: 8, buttons: BUTTON.Fire }), 1 / 64);
    const bullets = of(log, "bullet");
    expect(bullets).toHaveLength(2);
    expect(bullets[0]).toMatchObject({ end: "wall", portal: a.id });
    expect(bullets[0]!.y1).toBeCloseTo(5, 9);
    expect(bullets[1]).toMatchObject({ from: b.id, end: "body" });
    expect(bullets[1]!.after).toBeCloseTo(4, 3);
    expect(bullets[1]!.x0).toBeCloseTo(24, 3);
    const hit = of(log, "hit")[0]!;
    expect(hit).toMatchObject({ targetId: target.id, attackerId: shooter.id, source: "carbine" });
    // The whole path is its distance: 4 m to blue, 3 m out of orange to the body's edge (21.3).
    expect(hit.distance).toBeCloseTo(4 + 2.7, 1);
    expect(of(log, "impact")).toEqual([]);
  });

  test("a round beside the opening strikes the wall; a lone portal is a wall to rounds too", () => {
    const sim = yard();
    const shooter = addAt(sim, 10, 9, { aim: N });
    yardPair(sim, shooter.id);
    arm(sim, shooter, "carbine");
    const log = hold(sim, shooter.id, cmd({ aimAngle: N, aimDist: 8, buttons: BUTTON.Fire }), 1 / 64);
    expect(of(log, "bullet")).toHaveLength(1);
    expect(of(log, "impact")[0]).toMatchObject({ ny: 1, nz: 0 });
    const sim2 = yard();
    const s2 = addAt(sim2, 8, 9, { aim: N });
    openPortal(sim2, s2.id, 0, 8, 5, 0, 1, 4, 12);
    arm(sim2, s2, "carbine");
    const log2 = hold(sim2, s2.id, cmd({ aimAngle: N, aimDist: 8, buttons: BUTTON.Fire }), 1 / 64);
    expect(of(log2, "bullet").map((e) => e.portal)).toEqual([undefined]);
    expect(of(log2, "impact")).toHaveLength(1);
  });

  test("two portals facing each other pass a round back and forth at most MAX_HOPS times, then it strikes a face", () => {
    const sim = yard();
    const shooter = addAt(sim, 8, 9, { aim: N });
    // Blue on W1's south face; orange on the south border's north face, straight below it: a corridor of mirrors.
    openPortal(sim, shooter.id, 0, 8, 5, 0, 1, 4, 12);
    openPortal(sim, shooter.id, 1, 8, 19, 0, -1, 1, 29);
    arm(sim, shooter, "carbine");
    const log = hold(sim, shooter.id, cmd({ aimAngle: N, aimDist: 8, buttons: BUTTON.Fire }), 1 / 64);
    const bullets = of(log, "bullet");
    expect(bullets.length).toBeGreaterThanOrEqual(2);
    expect(bullets.length).toBeLessThanOrEqual(4);
    expect(bullets.at(-1)!.portal).toBeUndefined();
  });

  test("the round's height and slope carry through: a crouched shooter's round rises on out of the other end", () => {
    const sim = yard();
    const shooter = addAt(sim, 8, 9, { aim: N });
    yardPair(sim, shooter.id);
    arm(sim, shooter, "carbine");
    const log = hold(sim, shooter.id, cmd({ aimAngle: N, aimDist: 8, aimZ: 1.6, buttons: BUTTON.Fire }), 1 / 64);
    const [inb, out] = of(log, "bullet");
    expect(out).toBeDefined();
    expect(out!.z).toBeCloseTo(inb!.z1!, 9);
    expect(out!.z1!).toBeGreaterThan(out!.z);
  });
});

describe("determinism", () => {
  test("the same commands through portals give the same states, tick for tick", () => {
    const run = (): number[] => {
      const sim = yard();
      const s = addAt(sim, 8.1, 8, { aim: N });
      const t = addAt(sim, 20, 11.5, { aim: W, team: 1 });
      arm(sim, s, "portal-gun");
      arm(sim, t, "carbine");
      const hashes: number[] = [];
      const plan = (i: number) => {
        const m = new Map([[s.id, cmd({ aimAngle: i < 30 ? N : E, aimDist: 10, moveY: i > 90 ? -1 : 0, buttons: i === 2 ? BUTTON.Fire : i === 40 ? BUTTON.Alt : 0 })]]);
        m.set(t.id, cmd({ aimAngle: W, aimDist: 6, buttons: i > 120 && i % 8 === 0 ? BUTTON.Fire : 0 }));
        return m;
      };
      for (let i = 0; i < 200; i++) {
        runTicks(sim, 1, () => plan(i));
        hashes.push(sim.stateHash());
      }
      expect(openPortals(sim)).toHaveLength(2);
      return hashes;
    };
    expect(run()).toEqual(run());
  });
});
