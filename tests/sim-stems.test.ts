/**
 * Thin props under the one 2.5D line rule (fix round): a palm's trunk and
 * the floodlight's pole stand taller than any line, so bullets, sight and
 * blasts stop at them as they stop at a wall (grenades already bounced off
 * them); props below chest height — a range sign's board on its post, a
 * barrel, the well — are passed over by level bullets and eye-to-eye sight.
 * Reach along the floor (a pickup) and sound stay tiles only.
 */
import { describe, expect, test } from "bun:test";
import { canSeePoint, stemCasters } from "../src/client/sight";
import { casterFor } from "../src/client/world-props";
import { DUST_YARD, SPOTS } from "../src/maps/dust-yard";
import { BUTTON } from "../src/sim/command";
import { clearLine, soldiersSee, tilesClear } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import { PROP_INFO } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import { fullItem, type Soldier } from "../src/sim/state";
import { AIM_HEIGHT, EYE_HEIGHT } from "../src/sim/types";
import { cmd, of, runTicks } from "./sim-fixtures";

const DUST = parseMap(DUST_YARD);
const PALM = SPOTS.palm;
const FLOOD = DUST.props.find((p) => p.kind === "floodlight")!;
const SIGN = DUST.props.find((p) => p.kind === "sign")!;

function duel(ax: number, ay: number, bx: number, by: number): { sim: Sim; a: Soldier; b: Soldier } {
  const sim = new Sim(DUST, { rules: { botsAi: false, botsFire: false } });
  const a = sim.addSoldier({ name: "a", team: 0, x: ax, y: ay });
  const b = sim.addSoldier({ name: "b", team: 1, x: bx, y: by, isBot: true });
  a.slots[0] = fullItem("longshot");
  a.activeSlot = 0;
  a.drawTimer = 0;
  a.scope = 1;
  return { sim, a, b };
}

/** One scoped Longshot shot (no spread) from a at b: the hits on b and where the bullet ended. */
function shoot(sim: Sim, a: Soldier, b: Soldier) {
  const aim = Math.atan2(b.y - a.y, b.x - a.x);
  const log = runTicks(sim, 1, () => new Map([[a.id, cmd({ aimAngle: aim, aimDist: Math.hypot(b.x - a.x, b.y - a.y), buttons: BUTTON.Fire })]]));
  return { hits: of(log, "hit").filter((h) => h.targetId === b.id), impacts: of(log, "impact"), bullets: of(log, "bullet") };
}

describe("thin posts under the line rule", () => {
  test("a palm's trunk stops a bullet: a wood impact on the trunk, nobody hit behind it", () => {
    const { sim, a, b } = duel(PALM.x - 4, PALM.y, PALM.x + 2, PALM.y);
    const r = shoot(sim, a, b);
    expect(r.hits).toHaveLength(0);
    expect(r.impacts).toHaveLength(1);
    const e = r.impacts[0]!;
    expect(e.surface).toBe("wood");
    expect(e.x).toBeCloseTo(PALM.x - PROP_INFO.palm.stem!, 6);
    expect([e.nx, e.ny, e.nz]).toEqual([expect.closeTo(-1, 9), expect.closeTo(0, 9), 0]);
    expect(r.bullets[0]!.x1).toBeCloseTo(e.x, 6);
  });

  test("the floodlight's pole stops one too (metal); a bullet just past a trunk flies on", () => {
    const f = duel(FLOOD.x - 4, FLOOD.y, FLOOD.x + 2, FLOOD.y);
    const r = shoot(f.sim, f.a, f.b);
    expect(r.hits).toHaveLength(0);
    expect(r.impacts[0]?.surface).toBe("metal");
    const beside = PALM.y + PROP_INFO.palm.stem! + 0.02;
    const p = duel(PALM.x - 4, beside, PALM.x + 2, beside);
    expect(shoot(p.sim, p.a, p.b).hits).toHaveLength(1);
  });

  test("a range sign's board (1.13 m) is below the bullet (1.2 m): it flies over", () => {
    const { sim, a, b } = duel(SIGN.x - 2, SIGN.y, SIGN.x + 2, SIGN.y);
    expect(PROP_INFO.sign.top!).toBeLessThan(AIM_HEIGHT);
    expect(shoot(sim, a, b).hits).toHaveLength(1);
  });

  test("sight: soldiers do not see each other through a trunk, and do beside it; blasts stop at it too", () => {
    expect(soldiersSee(new Sim(DUST).map, [], PALM.x - 4, PALM.y, PALM.x + 3, PALM.y)).toBe(false);
    expect(soldiersSee(new Sim(DUST).map, [], PALM.x - 4, PALM.y + 0.4, PALM.x + 3, PALM.y + 0.4)).toBe(true);
    const map = new Sim(DUST).map;
    expect(clearLine(map, PALM.x - 2, PALM.y, 0.1, PALM.x + 2, PALM.y, 1.0)).toBe(false);
    expect(clearLine(map, PALM.x - 2, PALM.y, EYE_HEIGHT, PALM.x + 2, PALM.y, EYE_HEIGHT)).toBe(false);
  });

  test("reach along the floor is tiles only (a hand goes round a trunk)", () => {
    const map = new Sim(DUST).map;
    expect(tilesClear(map, PALM.x - 1, PALM.y, PALM.x + 1, PALM.y)).toBe(true);
  });
});

describe("the fog of war follows it", () => {
  test("the frame's casters that are thin posts for the eye row are exactly the sim's stems (same spots, same radii)", () => {
    const map = new Sim(DUST).map;
    const casters = DUST.props.flatMap((p) => {
      const c = casterFor(p, 0);
      return c ? [c] : [];
    });
    const key = (c: { x: number; y: number; radius: number }) => `${c.x},${c.y},${c.radius.toFixed(6)}`;
    expect(stemCasters(casters, map, EYE_HEIGHT).map(key).sort()).toEqual(map.stems.map(key).sort());
    expect(map.stems.length).toBeGreaterThanOrEqual(5);
  });

  test("the eye's row hides what stands right behind a trunk, as the sim's line of sight does", () => {
    const map = new Sim(DUST).map;
    const eye = { x: PALM.x - 4, y: PALM.y };
    expect(canSeePoint(map, eye.x, eye.y, PALM.x + 2, PALM.y, [], EYE_HEIGHT)).toBe(false);
    expect(canSeePoint(map, eye.x, eye.y, PALM.x + 2, PALM.y + 0.6, [], EYE_HEIGHT)).toBe(true);
  });
});
