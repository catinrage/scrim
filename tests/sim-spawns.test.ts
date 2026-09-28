/**
 * Spawning a crowd (fix round): more soldiers than a team has spawn points
 * never stand on top of each other, whether they join, respawn or walk off.
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { moveCircle } from "../src/sim/collision";
import { idleCommand } from "../src/sim/command";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { SOLDIER_RADIUS, TICK_DT } from "../src/sim/types";

const DUST = parseMap(DUST_YARD);

/** The closest two living soldiers come (m). */
function closest(soldiers: readonly Soldier[]): number {
  let best = Infinity;
  const alive = soldiers.filter((s) => s.alive);
  for (let i = 0; i < alive.length; i++) {
    for (let j = i + 1; j < alive.length; j++) best = Math.min(best, Math.hypot(alive[i]!.x - alive[j]!.x, alive[i]!.y - alive[j]!.y));
  }
  return best;
}

function crowd(perTeam: number): Sim {
  const sim = new Sim(DUST, { rules: { botsAi: false } });
  sim.addSoldier({ name: "Player", team: 0 });
  for (let i = 0; i < perTeam; i++) {
    if (i > 0) sim.addSoldier({ name: `f${i}`, team: 0, isBot: true });
    sim.addSoldier({ name: `e${i}`, team: 1, isBot: true });
  }
  return sim;
}

describe("spawn spreading", () => {
  test("eight a side on Dust Yard (five spawn points each): nobody overlaps anybody", () => {
    const sim = crowd(8);
    expect(sim.state.soldiers).toHaveLength(16);
    expect(closest(sim.state.soldiers)).toBeGreaterThanOrEqual(2 * SOLDIER_RADIUS);
    for (let i = 0; i < 5 * 64; i++) sim.step(new Map());
    expect(closest(sim.state.soldiers)).toBeGreaterThanOrEqual(2 * SOLDIER_RADIUS);
  });

  test("every spot is on open floor, clear of walls and props, near the team's spawns", () => {
    const sim = crowd(8);
    for (const s of sim.state.soldiers) {
      for (let ty = Math.floor(s.y - s.radius); ty <= Math.floor(s.y + s.radius); ty++) {
        for (let tx = Math.floor(s.x - s.radius); tx <= Math.floor(s.x + s.radius); tx++) {
          if (!sim.map.isSolid(tx, ty)) continue;
          const cx = Math.max(tx, Math.min(s.x, tx + 1));
          const cy = Math.max(ty, Math.min(s.y, ty + 1));
          expect(Math.hypot(s.x - cx, s.y - cy)).toBeGreaterThanOrEqual(s.radius - 1e-9);
        }
      }
      for (const o of sim.map.obstacles) expect(Math.hypot(s.x - o.x, s.y - o.y)).toBeGreaterThanOrEqual(s.radius + o.r - 1e-9);
      const home = sim.map.data.spawns.filter((p) => p.team === s.team);
      expect(Math.min(...home.map((p) => Math.hypot(p.x - s.x, p.y - s.y)))).toBeLessThan(2.5);
    }
  });

  test("a respawn skips spawn points held by the living", () => {
    const sim = crowd(8);
    const victim = sim.state.soldiers.find((s) => s.team === 1)!;
    victim.alive = false;
    victim.respawnTimer = TICK_DT;
    sim.step(new Map());
    expect(victim.alive).toBe(true);
    expect(closest(sim.state.soldiers)).toBeGreaterThanOrEqual(2 * SOLDIER_RADIUS);
  });

  test("two circles on exactly the same spot are pushed apart when one moves", () => {
    const q = { isBlocked: () => false };
    const r = moveCircle(q, [{ x: 5, y: 5, r: SOLDIER_RADIUS }], 5, 5, SOLDIER_RADIUS, 0, 0);
    expect(Math.hypot(r.x - 5, r.y - 5)).toBeCloseTo(2 * SOLDIER_RADIUS, 9);
  });

  test("a soldier squeezed between a body and a prop (the well) ends up out of the prop, not in it", () => {
    const sim = new Sim(DUST, { rules: { botsAi: false } });
    const well = sim.map.posts.find((p) => p.surface === "stone")!;
    const a = sim.addSoldier({ name: "a", team: 0, x: well.x - 1.3, y: well.y - 0.94 });
    const b = sim.addSoldier({ name: "b", team: 0, x: well.x - 0.916, y: well.y - 0.479 });
    for (const [mx, my] of [[1, 0], [1, 1], [0, 1], [1, -1]] as const) {
      for (let i = 0; i < 40; i++) {
        sim.step(new Map([[b.id, { ...idleCommand(0), moveX: mx, moveY: my }]]));
        expect(Math.hypot(b.x - well.x, b.y - well.y)).toBeGreaterThanOrEqual(well.r + b.radius - 1e-6);
      }
    }
    expect(a.alive && b.alive).toBe(true);
  });

  test("still deterministic: the same roster lands on the same spots", () => {
    const a = crowd(8).state.soldiers.map((s) => [s.x, s.y]);
    const b = crowd(8).state.soldiers.map((s) => [s.x, s.y]);
    expect(a).toEqual(b);
  });
});
