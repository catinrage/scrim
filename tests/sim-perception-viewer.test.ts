/**
 * A viewer that is no soldier (sim/perception/viewer.ts): the eye of a thing that watches by itself. It sees what a
 * soldier standing there would — the same weather, the same dark, the same line, the same smoke — inside its own arc
 * and range, and not through a wall, smoke or darkness; heat sees through smoke, night sight through the dark.
 */
import { describe, expect, test } from "bun:test";
import { canSee, canSeePoint, inArc, viewerFoes, viewerSees, viewerSeesPoint, type Viewer } from "../src/sim/perception";
import type { SimRules, Soldier } from "../src/sim/state";
import { BUILD_MAP, buildSim } from "./build-fixtures";
import { addAt, runTicks } from "./sim-fixtures";
import { addCloud } from "./world-fixtures";

/** An eye at (10.5, 6.5), a standing soldier's height, looking east over a wide arc, team 0's. */
const eye = (o: Partial<Viewer> = {}): Viewer => ({ x: 10.5, y: 6.5, z: 1.6, facing: 0, arc: Math.PI / 2, range: 30, owner: -1, team: 0, ...o });
const sim = (rules: Partial<SimRules> = {}) => buildSim({ rules });

/** A soldier of team 0 standing where the eye is, looking the same way far enough to have its whole arc on its screen. */
function twin(s: ReturnType<typeof sim>, v: Viewer): Soldier {
  const t = addAt(s, v.x, v.y, { team: v.team, aim: v.facing });
  t.aimDist = 30;
  return t;
}

describe("a viewer that is no soldier sees by the soldiers' rules", () => {
  test("it sees what a soldier standing there would: every spot of the yard in both their views agrees, walls and low cover included", () => {
    const s = sim();
    const v = eye();
    const me = twin(s, v);
    const target = addAt(s, 20.5, 6.5, { team: 1 });
    let seen = 0;
    let hidden = 0;
    for (let ty = 1; ty < BUILD_MAP.h - 1; ty++) {
      for (let tx = 1; tx < BUILD_MAP.w - 1; tx++) {
        if (BUILD_MAP.solid[ty * BUILD_MAP.w + tx] !== 0) continue;
        target.x = tx + 0.5;
        target.y = ty + 0.5;
        s.world.touch(target);
        // Only where both have it in view: the viewer's arc and range, the soldier's screen.
        if (!inArc(v, target.x, target.y) || Math.abs(target.x - (me.x + 5)) > s.rules.botViewHalfWidth || Math.abs(target.y - me.y) > s.rules.botViewHalfHeight) continue;
        const a = viewerSees(s, v, target);
        expect({ tx, ty, sees: a }).toEqual({ tx, ty, sees: canSee(s, me, target) });
        if (a) seen++;
        else hidden++;
      }
    }
    // The yard has both: open floor in view, and the shadow of the tall wall down x 24.
    expect(seen).toBeGreaterThan(100);
    expect(hidden).toBeGreaterThan(5);
  });

  test("its screen is its arc and its range: behind it, or past its reach, it sees nothing", () => {
    const s = sim();
    const front = addAt(s, 16.5, 6.5, { team: 1 });
    const behind = addAt(s, 4.5, 6.5, { team: 1 });
    const side = addAt(s, 10.5, 12.5, { team: 1 });
    expect(viewerSees(s, eye(), front)).toBe(true);
    expect(viewerSees(s, eye(), behind)).toBe(false);
    expect(viewerSees(s, eye({ arc: Math.PI / 6 }), side)).toBe(false);
    expect(viewerSees(s, eye({ arc: Math.PI }), behind)).toBe(true);
    expect(viewerSees(s, eye({ range: 5 }), front)).toBe(false);
    // Turned to face it, it sees what was behind.
    expect(viewerSees(s, eye({ facing: Math.PI }), behind)).toBe(true);
  });

  test("not through a wall — whatever it sees with", () => {
    const s = sim();
    const walled = addAt(s, 26.5, 6.5, { team: 1 });
    expect(viewerSees(s, eye(), walled)).toBe(false);
    expect(viewerSees(s, eye({ thermal: true, night: true }), walled)).toBe(false);
    // A high eye sees over it to one who stands back from it (the 2.5D line rule: the yard's wall is 3 m) — not to
    // one in its foot's shadow.
    const back = addAt(s, 38.5, 6.5, { team: 1 });
    expect(viewerSees(s, eye({ range: 40 }), back)).toBe(false);
    expect(viewerSees(s, eye({ z: 6, range: 40 }), back)).toBe(true);
    expect(viewerSees(s, eye({ z: 6, range: 40 }), walled)).toBe(false);
  });

  test("not through smoke, as a soldier there would not; heat sees through it", () => {
    const s = sim();
    const v = eye();
    const me = twin(s, v);
    const target = addAt(s, 20.5, 6.5, { team: 1 });
    expect([viewerSees(s, v, target), canSee(s, me, target)]).toEqual([true, true]);
    addCloud(s, { x: 15.5, y: 6.5, age: 5 });
    expect([viewerSees(s, v, target), canSee(s, me, target)]).toEqual([false, false]);
    expect(viewerSees(s, eye({ thermal: true }), target)).toBe(true);
    expect(viewerSeesPoint(s, v, 20.5, 6.5, 1)).toBe(false);
    expect(viewerSeesPoint(s, eye({ thermal: true }), 20.5, 6.5, 1)).toBe(true);
  });

  test("not through darkness, as a soldier there would not: past the dark-sight range only what is lit; night sight sees on", () => {
    const s = sim({ gloom: 1 });
    const v = eye();
    const me = twin(s, v);
    const far = addAt(s, 20.5, 6.5, { team: 1 });
    const near = addAt(s, 14.5, 6.5, { team: 1 });
    runTicks(s, 2);
    expect([viewerSees(s, v, far), canSee(s, me, far)]).toEqual([false, false]);
    expect([viewerSees(s, v, near), canSee(s, me, near)]).toEqual([true, true]);
    expect(viewerSees(s, eye({ night: true }), far)).toBe(true);
    // Lit (its own flashlight), it is seen from afar.
    far.flashlight = true;
    runTicks(s, 2);
    expect(far.lit).toBe(true);
    expect([viewerSees(s, v, far), canSee(s, me, far)]).toEqual([true, true]);
  });

  test("the weather shortens its sight as it does everyone's", () => {
    const s = sim({ visibility: 6 });
    const v = eye();
    const me = twin(s, v);
    const target = addAt(s, 20.5, 6.5, { team: 1 });
    expect([viewerSees(s, v, target), canSee(s, me, target)]).toEqual([false, false]);
    target.x = 15.5;
    expect([viewerSees(s, v, target), canSee(s, me, target)]).toEqual([true, true]);
  });

  test("the dead, and whoever rides hidden inside a hull, are nobody's to see", () => {
    const s = sim();
    const target = addAt(s, 16.5, 6.5, { team: 1 });
    target.hidden = true;
    expect(viewerSees(s, eye(), target)).toBe(false);
    target.hidden = false;
    target.alive = false;
    expect(viewerSees(s, eye(), target)).toBe(false);
  });

  test("a point: in its arc and range, the line from its eye clear — as a soldier's", () => {
    const s = sim();
    const v = eye();
    const me = twin(s, v);
    for (const [x, y, z] of [[20.5, 6.5, 0], [26.5, 6.5, 1], [16.5, 9.5, 1.2], [23.5, 3.5, 0]] as const) {
      expect({ x, y, sees: viewerSeesPoint(s, v, x, y, z) }).toEqual({ x, y, sees: canSeePoint(s, me, x, y, z) });
    }
    expect(viewerSeesPoint(s, v, 4.5, 6.5, 1)).toBe(false);
  });

  test("its foes: the soldiers hostile to its side that it sees, in roster order", () => {
    const s = sim();
    const friend = addAt(s, 14.5, 6.5, { team: 0 });
    const a = addAt(s, 18.5, 8.5, { team: 1 });
    addAt(s, 26.5, 6.5, { team: 1 });
    const b = addAt(s, 16.5, 5.5, { team: 1 });
    // (The one behind the wall is not among them.)
    expect(viewerFoes(s, eye()).map((x) => x.id)).toEqual([a.id, b.id]);
    // The other side's eye takes team 0 for its foes.
    expect(viewerFoes(s, eye({ team: 1 })).map((x) => x.id)).toEqual([friend.id]);
  });
});
