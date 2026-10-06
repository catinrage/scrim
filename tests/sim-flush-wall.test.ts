/**
 * Flush against a wall, the barrel in it (the user's light-through-a-wall report, the sim's half): every round starts
 * on the soldier's side. A soldier pressed against the west face of a 1-tile, 2.2 m wall fires east, the barrel
 * poking into the wall: a rifle's bullets, a shotgun's pellets, the laser's beam, the taser's probes, a rocket and a
 * thrown grenade. Each line runs from the chest (the one line rule, sim/shot-line.ts) and each launch from the muzzle
 * pulled back in front of the face (sim/items/projectile.ts), a throw from the thrower's centre: nothing starts past
 * the wall or goes through it, and a soldier standing right behind it takes nothing.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON, type Command } from "../src/sim/command";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, of, raise, runTicks, type Logged } from "./sim-fixtures";
import { grenades } from "./world-fixtures";

// A 1-tile wall (x 7–8, y 2–6), 2.2 m, open floor on both sides.
const FLUSH_YARD = parseMap({
  id: "flush-wall",
  name: "Flush wall",
  map: [
    "HHHHHHHHHHHHHHHH",
    "H..............H",
    "H......#.......H",
    "H.A....#.....B.H",
    "H......#.......H",
    "H......#.......H",
    "H..............H",
    "HHHHHHHHHHHHHHHH",
  ],
});
/** The wall's near (west) face and its height. */
const FACE = 7;
const WALL_TOP = 2.2;
/** The shooter's centre, flush against the face (the sim's circle is 0.3 m), and the foe right behind the far face. */
const SHOOTER = { x: FACE - 0.3, y: 3.5 };
const FOE = { x: FACE + 1.35, y: 3.5 };

function flush(item: string): { sim: Sim; s: Soldier; foe: Soldier } {
  const sim = new Sim(FLUSH_YARD, { seed: 11, rules: { infiniteAmmo: true, friendlyFire: false } });
  const s = addAt(sim, SHOOTER.x, SHOOTER.y, { aim: 0 });
  const foe = addAt(sim, FOE.x, FOE.y, { team: 1, aim: Math.PI });
  if (item === "he") raise(s, "he");
  else arm(sim, s, item);
  s.drawTimer = 0;
  return { sim, s, foe };
}

/** Run `seconds` with the shooter's commands from `press(i)`; every event, and every projectile's place each tick. */
function run(sim: Sim, s: Soldier, seconds: number, press: (i: number) => Partial<Command>): { log: Logged[]; flew: { x: number; z: number }[] } {
  const log: Logged[] = [];
  const flew: { x: number; z: number }[] = [];
  for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
    log.push(...runTicks(sim, 1, () => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 3, ...press(i) })]])));
    for (const p of grenades(sim)) flew.push({ x: p.x, z: p.z });
  }
  return { log, flew };
}

const tapping = (i: number): Partial<Command> => ({ buttons: i % 2 === 0 ? BUTTON.Fire : 0 });

/** Nothing reached the foe behind the wall: no hit on it, its health whole, no status on it (a blast's bang aside: sound goes round a wall). */
function untouched(log: readonly Logged[], foe: Soldier): void {
  expect(of(log, "hit").filter((h) => h.targetId === foe.id)).toEqual([]);
  expect(foe.hp).toBe(100);
  expect(foe.status.filter((st) => st.id !== "deafened")).toEqual([]);
}

/** No projectile ever past the near face below the wall's top (through it, or started on its far side). */
const neverThrough = (flew: readonly { x: number; z: number }[]): void => {
  for (const p of flew) if (p.x > FACE + 1e-6) expect(p.z).toBeGreaterThan(WALL_TOP);
};

describe("flush against a wall, the barrel in it: every round starts on the soldier's side", () => {
  test("a rifle's bullets and a shotgun's pellets: from the chest, ending at the near face", () => {
    for (const item of ["carbine", "nova"]) {
      const { sim, s, foe } = flush(item);
      const { log } = run(sim, s, 1.5, tapping);
      const shots = of(log, "shot");
      const bullets = of(log, "bullet");
      expect(shots.length).toBeGreaterThan(1);
      expect(bullets.length).toBeGreaterThanOrEqual(shots.length);
      for (const e of shots) expect(e.x).toBeLessThan(FACE);
      for (const b of bullets) {
        expect(b.x0).toBeLessThan(FACE);
        expect(b.x1).toBeLessThanOrEqual(FACE + 1e-6);
      }
      untouched(log, foe);
    }
  });

  test("the laser's beam: every stretch from the soldier's side to the near face", () => {
    const { sim, s, foe } = flush("laser-rifle");
    const { log } = run(sim, s, 0.6, () => ({ buttons: BUTTON.Fire }));
    const beams = of(log, "beam");
    expect(beams.length).toBeGreaterThan(10);
    for (const b of beams) {
      expect(b.x0).toBeLessThan(FACE);
      expect(b.x1).toBeLessThanOrEqual(FACE + 1e-6);
      expect(b.end).toBe("wall");
    }
    untouched(log, foe);
  });

  test("the taser's probes and a rocket: launched in front of the face, never through the wall", () => {
    for (const item of ["taser", "rpg7"]) {
      const { sim, s, foe } = flush(item);
      const { log, flew } = run(sim, s, 1.5, (i) => ({ buttons: i === 0 ? BUTTON.Fire : 0 }));
      const launches = of(log, "launch");
      expect(launches.length).toBeGreaterThan(0);
      for (const l of launches) expect(l.x).toBeLessThan(FACE);
      neverThrough(flew);
      if (item === "taser") expect(flew.length).toBeGreaterThan(0);
      // The rocket goes off on the face it strikes at once, however close (no dud: the owner, 2026-10-06).
      else expect(of(log, "explode")).toHaveLength(1);
      for (const e of of(log, "explode")) expect(e.x).toBeLessThanOrEqual(FACE + 1e-6);
      untouched(log, foe);
    }
  });

  test("a grenade thrown at the wall: from the thrower's centre, it bounces off the face and goes off on its side", () => {
    const { sim, s, foe } = flush("he");
    const { log, flew } = run(sim, s, 3, (i) => ({ buttons: i < 12 ? BUTTON.Fire : 0 }));
    const throws = of(log, "throw");
    expect(throws).toHaveLength(1);
    expect(throws[0]!.x).toBe(SHOOTER.x);
    neverThrough(flew);
    const blasts = of(log, "explode");
    expect(blasts).toHaveLength(1);
    expect(blasts[0]!.x).toBeLessThan(FACE);
    untouched(log, foe);
  });
});
