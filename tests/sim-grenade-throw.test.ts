/**
 * One throw, aimed at the cursor (user feedback: "throwing grenade should
 * have only one mode, and it should throw it where my mouse is ... the power
 * is determined how far my mouse is from the character"). Fire pulls the
 * pin; letting go throws at a fixed low pitch with the speed that brings the
 * grenade, on open flat ground, to the aim point (Command.aimDist, clamped to
 * THROW.maxRange): it comes to rest there — or, thrown far and still rolling
 * when its fuse runs out, goes off there. Walls and props then deflect it.
 * Alt does nothing with a grenade in hand. `throwArc` is exactly the throw.
 */
import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { BUTTON } from "../src/sim/command";
import { GameMap } from "../src/sim/game-map";
import { PROJECTILES } from "../src/sim/content";
import { flatReach, fuseTicks, launchAt, THROW, throwArc, throwLaunch, throwSpeed } from "../src/sim/projectiles/throw";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT, type GrenadeKind } from "../src/sim/types";
import { addAt, cmd, hold, type Logged, of, raise, runTicks } from "./sim-fixtures";
import { FIELD, FUSE, GRENADE, PHYS } from "./sim-yards";
import { grenades } from "./world-fixtures";
import { onAim, onReach } from "./grid-fixtures";

const G = GRENADE.gravity;
const KINDS: readonly GrenadeKind[] = ["he", "flash", "smoke"];

/** 60 × 40 open ground in stripes of sand, stone, packed earth and planks (4 tiles each), walls all round. */
const PATCHWORK = parseMap({
  id: "test-patchwork",
  name: "Patchwork",
  map: Array.from({ length: 80 }, (_, y) =>
    Array.from({ length: 80 }, (_, x) => {
      if (x === 0 || y === 0 || x === 79 || y === 79) return "H";
      if (x === 2 && y === 2) return "A";
      if (x === 2 && y === 77) return "B";
      return ".:,="[Math.floor((x + y) / 4) % 4]!;
    }).join(""),
  ),
});

/** Enough open ground in every direction for the longer 24 m throw. */
const LONG_FIELD = parseMap({ id: "test-long-throw", name: "Long throw yard", map: Array.from({ length: 80 }, (_, y) => Array.from({ length: 80 }, (_, x) => x === 0 || y === 0 || x === 79 || y === 79 ? "H" : x === 2 && y === 2 ? "A" : x === 2 && y === 77 ? "B" : ".").join("")) });

function holding(s: Soldier, kind: GrenadeKind): void {
  raise(s, kind);
  s.actionTimer = 0;
}

/**
 * A soldier throws `kind` along `aim` at a point `dist` m away (holds Fire,
 * then lets go), and the grenade flies until it goes off. Returns where it
 * went off (the explode / flash / smoke event) and every event.
 */
function throwAt(map: typeof FIELD, kind: GrenadeKind, x: number, y: number, aim: number, dist: number, seed = 1) {
  const sim = new Sim(map, { seed, rules: { botsAi: false } });
  const s = addAt(sim, x, y, { aim });
  holding(s, kind);
  const aimCmd = { aimAngle: aim, aimDist: dist };
  const log: Logged[] = [...hold(sim, s.id, cmd({ ...aimCmd, buttons: BUTTON.Fire }), 0.3)];
  log.push(...runTicks(sim, Math.round(3 / TICK_DT), () => new Map([[s.id, cmd(aimCmd)]])));
  const thrown = of(log, "throw")[0]!;
  const off = kind === "he" ? of(log, "explode")[0] : kind === "flash" ? of(log, "flash")[0] : of(log, "smoke")[0];
  return { sim, s, log, thrown, off: off!, target: { x: x + Math.cos(aim) * dist, y: y + Math.sin(aim) * dist } };
}

describe("the launch", () => {
  test("a bouncing throwable can be aimed at least 24 metres away", () => {
    expect(THROW.maxRange).toBeGreaterThanOrEqual(24);
  });
  test("one low arc: fixed pitch and release height, never over a 2.2 m wall at full strength", () => {
    const b = launchAt(5, 5, 0.3, THROW.maxSpeed);
    expect(Math.hypot(b.vx, b.vy, b.vz)).toBeCloseTo(THROW.maxSpeed, 9);
    expect(b.vz).toBeCloseTo(THROW.normalSpeed * Math.sin(THROW.pitch), 9);
    expect(Math.atan2(b.vy, b.vx)).toBeCloseTo(0.3, 9);
    expect(b).toMatchObject({ x: 5, y: 5, z: THROW.height, resting: false });
    const peak = b.z + b.vz ** 2 / (2 * G);
    expect(peak).toBeGreaterThan(0.95 + 1);
    expect(peak).toBeLessThan(2.2);
  });

  test("the speed grows with the distance aimed at, up to the strongest throw", () => {
    const map = new GameMap(FIELD);
    let last = -1;
    for (let d = 0; d <= THROW.maxRange; d += 0.5) {
      const v = throwSpeed(map, 30.5, 20.5, 0, d, PROJECTILES.get("he"));
      expect(v).toBeGreaterThanOrEqual(last);
      expect(v).toBeLessThanOrEqual(THROW.maxSpeed);
      last = v;
    }
    expect(throwSpeed(map, 30.5, 20.5, 0, 0, PROJECTILES.get("he"))).toBeLessThan(0.1);
    // The farthest aim is within reach of every kind's fuse.
    for (const kind of KINDS) expect(flatReach(map, 30.5, 20.5, 0, THROW.maxSpeed, PROJECTILES.get(kind))).toBeGreaterThanOrEqual(THROW.maxRange);
  });

  test("the thrower's own run does not carry it off target", () => {
    const sim = new Sim(FIELD, { seed: 1, rules: { botsAi: false } });
    const s = addAt(sim, 20.5, 20.5, { aim: -Math.PI / 2 });
    holding(s, "smoke");
    const run = (buttons: number) => cmd({ moveX: 1, aimAngle: -Math.PI / 2, aimDist: 8, buttons });
    hold(sim, s.id, run(BUTTON.Fire), 0.4);
    expect(Math.hypot(s.vx, s.vy)).toBeGreaterThan(4);
    const log = runTicks(sim, 1, () => new Map([[s.id, run(0)]]));
    const t = of(log, "throw")[0]!;
    const after = runTicks(sim, Math.round(2 / TICK_DT), () => new Map([[s.id, cmd({ aimAngle: -Math.PI / 2, aimDist: 8 })]]));
    const off = of(after, "smoke")[0]!;
    expect(Math.hypot(off.x - t.x, off.y - (t.y - 8))).toBeLessThan(0.5);
  });
});

describe("thrown at the cursor on open ground", () => {
  test("every kind ends within half a metre of the aim point, 2 m to the farthest aim, any direction", () => {
    const rng = new Rng(8);
    for (const kind of KINDS) {
      for (let d = 2; d <= THROW.maxRange; d += 2) {
        const aim = rng.range(-Math.PI, Math.PI);
        const { off, target } = throwAt(LONG_FIELD, kind, 40.5, 40.5, aim, d);
        expect(Math.hypot(off.x - target.x, off.y - target.y)).toBeLessThan(0.5);
      }
    }
  });

  test("across stripes of sand, stone, earth and planks too", () => {
    const rng = new Rng(21);
    for (let i = 0; i < 24; i++) {
      const kind = KINDS[i % 3]!;
      const d = rng.range(2, THROW.maxRange);
      const aim = rng.range(-Math.PI, Math.PI);
      const { off, target } = throwAt(PATCHWORK, kind, 40.5, 40.5, aim, d, i);
      expect(Math.hypot(off.x - target.x, off.y - target.y)).toBeLessThan(0.5);
    }
  });

  test("a near throw comes to rest at the cursor before it goes off", () => {
    for (const kind of KINDS) {
      const { log, target } = throwAt(FIELD, kind, 30.5, 20.5, 1, 5);
      const rest = of(log, "rest")[0]!;
      expect(rest).toBeDefined();
      expect(Math.hypot(rest.x - target.x, rest.y - target.y)).toBeLessThan(0.5);
    }
  });

  test("aimed beyond the farthest throw, it goes as far as a throw can: THROW.maxRange", () => {
    for (const dist of [THROW.maxRange + 2, 40, 64]) {
      const { off, thrown } = throwAt(FIELD, "he", 20.5, 20.5, 0, dist);
      expect(off.x - 20.5).toBeCloseTo(THROW.maxRange, 0);
      expect(Math.hypot(thrown.vx, thrown.vy, thrown.vz)).toBeLessThanOrEqual(THROW.maxSpeed + 1e-9);
    }
  });

  test("walls deflect it: aimed past a tall wall it banks off and stays on the thrower's side", () => {
    // The physics yard's tall wall at x = 16 (y 4–9); the thrower stands west of it, aiming 8 m past it.
    const { off } = throwAt(PHYS, "he", 12.5, 6.5, 0, 12);
    expect(off.x).toBeLessThan(16);
  });
});

describe("in hand", () => {
  test("Fire pulls the pin, releasing throws once along the aim (never a lob)", () => {
    const { log, thrown, s } = throwAt(FIELD, "flash", 30.5, 20.5, 0, 8);
    expect(of(log, "pin")).toHaveLength(1);
    expect(of(log, "throw")).toHaveLength(1);
    expect(thrown).toMatchObject({ soldierId: s.id, kind: "flash", lob: false, x: 30.5, y: 20.5, z: THROW.height });
  });

  test("Alt does nothing with a grenade in hand: no pin, no throw, and it never changes a throw", () => {
    const sim = new Sim(FIELD, { seed: 1 });
    const s = addAt(sim, 30.5, 20.5);
    holding(s, "he");
    const alt = hold(sim, s.id, cmd({ buttons: BUTTON.Alt, aimDist: 6 }), 0.6);
    expect(of(alt, "pin")).toHaveLength(0);
    expect(of(alt, "throw")).toHaveLength(0);
    expect(s.grenadeHold).toBe(0);
    // Pin pulled with Fire; Alt pressed and released meanwhile changes nothing; letting go of Fire throws.
    const log = runTicks(sim, 40, (i) => new Map([[s.id, cmd({ aimDist: 6, buttons: (i < 30 ? BUTTON.Fire : 0) | (i >= 10 && i < 20 ? BUTTON.Alt : 0) })]]));
    expect(of(log, "pin")).toHaveLength(1);
    const t = of(log, "throw");
    expect(t).toHaveLength(1);
    expect(t[0]!.at).toBe(sim.state.tick - 40 + 31);
    expect(t[0]!.lob).toBe(false);
  });

  test("the predicted arc (throwArc) is exactly the throw, tick for tick, bounces and all", () => {
    for (const [aim, dist] of [
      [-0.55, 9],
      [0.2, 14],
      [1.0, 5],
    ] as const) {
      const sim = new Sim(PHYS, { seed: 1, rules: { botsAi: false } });
      const s = addAt(sim, 3.5, 7.5, { aim });
      holding(s, "he");
      hold(sim, s.id, cmd({ aimAngle: aim, aimDist: dist, buttons: BUTTON.Fire }), 0.3);
      // (The throw the sim makes of the command: its aim and reach on their grids — sim/command.ts.)
      const arc = throwArc(sim.map, { x: s.x, y: s.y, aim: onAim(aim), aimDist: onReach(dist) }, "he");
      const real: { x: number; y: number; z: number }[] = [];
      let off: { x: number; y: number; z: number } | null = null;
      for (let i = 0; i < fuseTicks(FUSE.he) + 2 && !off; i++) {
        const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ aimAngle: aim, aimDist: dist })]]));
        const t = of(log, "throw")[0];
        if (t) real.push({ x: t.x, y: t.y, z: t.z });
        off = of(log, "explode")[0] ?? null;
        const g = grenades(sim)[0];
        if (g && !off) real.push({ x: g.x, y: g.y, z: g.z });
      }
      expect(off).not.toBeNull();
      // The launch, then one point per tick in flight up to where it rests or goes off; at rest it lies there till it does.
      const n = arc.points.length;
      expect(real.length).toBeGreaterThanOrEqual(n - 1);
      expect(real.slice(0, n)).toEqual(arc.points.slice(0, real.length));
      for (const p of real.slice(n)) expect(p).toEqual(arc.end);
      expect(arc.end).toEqual({ x: off!.x, y: off!.y, z: off!.z });
      expect(arc.rested || real.length === n - 1).toBe(true);
    }
  });
});
