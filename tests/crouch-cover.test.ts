/**
 * Crouch cover (the owner, 2026-10-06: "hiding behind a low wall, with fog of war cast, allows me to see the enemy";
 * CS's rule): every crouched height a line tests — the eye, the muzzle (the chest), the body's top — is under a low
 * wall's top (0.95 m), every standing one over it (sim/stance.ts, content/actors.ts). So a soldier crouched against a
 * low wall neither sees nor is seen by a standing enemy beyond it (its head included), its rounds go into the wall
 * and so do the enemy's; standing, it sees and shoots over it. Further back from the wall the line rule decides.
 *
 * The owner's case, on an open field with a low wall three tiles long (x 28–30, y 20): the player crouched at its
 * east end, an enemy ~12.5 m up and to the west, the line between them across the wall's end.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { parseMap } from "../src/sim/map-parser";
import { lineOfSight, soldiersSee } from "../src/sim/los";
import { SOLID_HEIGHT } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import { bodyTop, chestAt, chestHeight, eyeAt, eyeHeight, topAt } from "../src/sim/stance";
import type { Soldier } from "../src/sim/state";
import { addAt, cmd, of, runTicks, type Logged } from "./sim-fixtures";

const LOW_WALL = SOLID_HEIGHT[1]!;
/** 60 × 40 of open sand, walled round, and one low wall (0.95 m) three tiles long: x 28–30 on row 20. */
const FIELD = parseMap({
  id: "test-crouch-field",
  name: "Crouch field",
  map: Array.from({ length: 40 }, (_, y) =>
    Array.from({ length: 60 }, (_, x) => {
      if (x === 0 || y === 0 || x === 59 || y === 39) return "H";
      if (x === 2 && y === 2) return "A";
      if (x === 2 && y === 37) return "B";
      return y === 20 && x >= 28 && x <= 30 ? "n" : ".";
    }).join(""),
  ),
});
/** The owner's screenshot: crouched at the wall's east end; the enemy up and to the west, ~12.5 m off. */
const PLAYER = { x: 31.3, y: 20.5 } as const;
const ENEMY = { x: 19.5, y: 16.4 } as const;

const yard = (): Sim => new Sim(FIELD, { seed: 5, rules: { infiniteAmmo: true, botsAi: false, fogOfWar: true } });

interface Duel {
  sim: Sim;
  me: Soldier;
  foe: Soldier;
}

/** The player (team 0) at `at`, the enemy (team 1) at `foeAt`, each settled in its stance, facing each other. */
function duel(at: { x: number; y: number }, crouched: boolean, foeAt: { x: number; y: number } = ENEMY, foeCrouched = false): Duel {
  const sim = yard();
  const me = addAt(sim, at.x, at.y);
  const foe = addAt(sim, foeAt.x, foeAt.y, { team: 1 });
  settle({ sim, me, foe }, crouched, foeCrouched);
  return { sim, me, foe };
}

const aimAt = (a: Soldier, b: Soldier): number => Math.atan2(b.y - a.y, b.x - a.x);

function settle({ sim, me, foe }: Duel, crouched: boolean, foeCrouched: boolean): void {
  runTicks(sim, 20, () => new Map([[me.id, cmd({ aimAngle: aimAt(me, foe), buttons: crouched ? BUTTON.Crouch : 0 })], [foe.id, cmd({ aimAngle: aimAt(foe, me), buttons: foeCrouched ? BUTTON.Crouch : 0 })]]));
}

/** One trigger pull by `by` at the other, both keeping their stances. */
function shoot(d: Duel, by: "me" | "foe"): Logged[] {
  const s = by === "me" ? d.me : d.foe;
  const t = by === "me" ? d.foe : d.me;
  const keep = (x: Soldier): number => (x.crouch > 0.5 ? BUTTON.Crouch : 0);
  return runTicks(d.sim, 2, (i) => new Map([[s.id, cmd({ aimAngle: aimAt(s, t), buttons: keep(s) | (i === 0 ? BUTTON.Fire : 0) })], [t.id, cmd({ aimAngle: aimAt(t, s), buttons: keep(t) })]]));
}

const sees = (d: Duel, a: Soldier, b: Soldier): boolean => soldiersSee(d.sim.map, [], a.x, a.y, b.x, b.y, eyeHeight(a), eyeHeight(b));

describe("the heights: crouched under a low wall's top, standing over it", () => {
  test("eye, muzzle and top of a full crouch are under 0.95 m; standing, all three are over it", () => {
    for (const h of [eyeAt(1), chestAt(1), topAt(1)]) expect(h).toBeLessThan(LOW_WALL);
    for (const h of [eyeAt(0), chestAt(0), topAt(0)]) expect(h).toBeGreaterThan(LOW_WALL);
    expect([eyeAt(1), chestAt(1), topAt(1)]).toEqual([0.75, 0.65, 0.9].map((v) => expect.closeTo(v, 9)) as unknown as number[]);
  });
});

describe("the owner's case: crouched at the east end of a low wall, an enemy 12.5 m off across it", () => {
  test("crouched: it neither sees nor is seen — the enemy's head neither — and the fog draws neither", () => {
    const d = duel(PLAYER, true);
    expect(d.me.crouch).toBe(1);
    expect(sees(d, d.me, d.foe)).toBe(false);
    expect(sees(d, d.foe, d.me)).toBe(false);
    // Its head (the top of a standing body) is no more in sight than its eyes.
    expect(lineOfSight(d.sim.map, [], d.me.x, d.me.y, d.foe.x, d.foe.y, eyeHeight(d.me), bodyTop(d.foe))).toBe(false);
  });

  test("crouched: its rounds go into the wall, and so do the enemy's at it", () => {
    for (const by of ["me", "foe"] as const) {
      const d = duel(PLAYER, true);
      const log = shoot(d, by);
      expect(of(log, "hit")).toEqual([]);
      expect(of(log, "bullet")[0]!.end).toBe("wall");
      const imp = of(log, "impact")[0]!;
      // Into the low wall (x 28–31, y 20–21), under its top.
      expect(imp.x).toBeGreaterThanOrEqual(28 - 1e-6);
      expect(imp.x).toBeLessThanOrEqual(31 + 1e-6);
      expect(imp.y).toBeGreaterThanOrEqual(20 - 1e-6);
      expect(imp.y).toBeLessThanOrEqual(21 + 1e-6);
      expect(imp.z).toBeLessThanOrEqual(LOW_WALL + 1e-6);
    }
  });

  test("standing: it sees over the wall, is seen, and hits", () => {
    const d = duel(PLAYER, false);
    expect(d.me.crouch).toBe(0);
    expect(sees(d, d.me, d.foe)).toBe(true);
    expect(sees(d, d.foe, d.me)).toBe(true);
    const log = shoot(d, "me");
    expect(of(log, "hit").map((h) => h.targetId)).toEqual([d.foe.id]);
  });
});

describe("pressed against a low wall, anywhere along it", () => {
  test("within about a metre of its face, crouched, a standing enemy 13 m beyond it neither sees nor is seen, nor are rounds exchanged; standing, both see", () => {
    // South of the wall's middle (its face at y 21), the enemy 13 m off: straight across and at angles over the wall.
    for (const off of [0.4, 0.7, 1.0]) {
      for (const deg of [-90, -65, -115]) {
        const at = { x: 29.5, y: 21 + off };
        const a = (deg * Math.PI) / 180;
        const foeAt = { x: at.x + Math.cos(a) * 13, y: at.y + Math.sin(a) * 13 };
        const label = `${off} m from the face, the enemy at ${deg}°`;
        const d = duel(at, true, foeAt);
        expect([label, sees(d, d.me, d.foe), sees(d, d.foe, d.me)]).toEqual([label, false, false]);
        expect([label, lineOfSight(d.sim.map, [], d.me.x, d.me.y, d.foe.x, d.foe.y, eyeHeight(d.me), bodyTop(d.foe))]).toEqual([label, false]);
        expect([label, of(shoot(d, "foe"), "hit").length]).toEqual([label, 0]);
        // Only the wall is between them: standing, they see each other over it.
        const up = duel(at, false, foeAt);
        expect([label, sees(up, up.me, up.foe)]).toEqual([label, true]);
      }
    }
  });

  test("two soldiers crouched on either side of it see nothing of each other; standing, both see over it", () => {
    const north = { x: 29.5, y: 19.4 };
    const south = { x: 29.5, y: 21.6 };
    const crouched = duel(south, true, north, true);
    expect([sees(crouched, crouched.me, crouched.foe), chestHeight(crouched.me)]).toEqual([false, chestAt(1)]);
    const standing = duel(south, false, north, false);
    expect(sees(standing, standing.me, standing.foe)).toBe(true);
  });

  test("further back from the wall the line rule decides: crouched 6 m behind it, an enemy 6 m beyond, they see each other over it", () => {
    const d = duel({ x: 29.5, y: 27 }, true, { x: 29.5, y: 14 });
    // From 0.75 m to 1.6 m over 13 m, the line is over 0.95 m from about 3 m out: over the wall, 6 m out.
    expect(sees(d, d.me, d.foe)).toBe(true);
  });
});
