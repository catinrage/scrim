/**
 * The launchers (docs/ROADMAP.md Phase 5; content/arsenal/launchers.ts): the
 * RPG-7's rocket in flight, going off on whatever it strikes however close, its big anti-tank blast; the
 * M32's 40 mm rounds on their solved low arc, bursting on any impact, and their medium
 * blast; the blasts' damage by payload; the reloads (the RPG's rocket at the
 * muzzle, the M32 round by round, cut short by a press); determinism.
 */
import { describe, expect, test } from "bun:test";
import { AMMO, ITEMS, PROJECTILES, VEHICLES } from "../src/sim/content";
import { M32, RPG7, RPG_BLAST, GRENADE_40MM_BLAST, RPG_ROCKET, ROUND_40MM_HE } from "../src/sim/content/arsenal/launchers";
import { HE_BLAST } from "../src/sim/content/projectiles";
import { BUTTON } from "../src/sim/command";
import { held } from "../src/sim/items/inventory";
import { parseMap } from "../src/sim/map-parser";
import { blastDamageAt } from "../src/sim/projectiles/blast";
import type { ProjectileEntity } from "../src/sim/projectiles/projectile";
import { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { spawnVehicle } from "../src/sim/vehicles/vehicle";
import { addAt, arm, cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { grenades } from "./world-fixtures";

/**
 * 70 × 20 yard: open sand, a wall across the east end (x 60, y 1–18) the rockets strike, and a wall block
 * (x 10–11, y 8–11) to stand in front of.
 */
export const YARD = parseMap({
  id: "test-launch-yard",
  name: "Launch Yard",
  map: Array.from({ length: 20 }, (_, y) =>
    Array.from({ length: 70 }, (_, x) => {
      if (x === 0 || y === 0 || x === 69 || y === 19) return "H";
      if (x === 60) return "H";
      if (x >= 10 && x <= 11 && y >= 8 && y <= 11) return "H";
      if (x === 2 && y === 2) return "A";
      if (x === 2 && y === 17) return "B";
      return ".";
    }).join(""),
  ),
});

function yard(rules: Record<string, unknown> = {}): Sim {
  return new Sim(YARD, { seed: 5, rules: { infiniteAmmo: false, friendlyFire: false, ...rules } });
}

/** Fire once (a fresh press) aiming along `aim` at `dist` m, then run `seconds`: every event. */
function fire(sim: Sim, id: number, seconds: number, aim = 0, dist = 30): Logged[] {
  return runTicks(sim, Math.round(seconds / TICK_DT), (i) => new Map([[id, cmd({ aimAngle: aim, aimDist: dist, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
}

const flying = (sim: Sim): readonly ProjectileEntity[] => grenades(sim);

describe("the content", () => {
  test("two heavy launchers, their rounds and what they fire, in the registries", () => {
    for (const d of [RPG7, M32]) {
      expect(ITEMS.get(d.id).category).toBe("heavy");
      expect(d.fire?.kind).toBe("projectile");
      expect(d.bot?.role).toBe("fight");
    }
    expect(AMMO.get("rpg-heat").projectile).toBe(RPG_ROCKET.id);
    expect(AMMO.get("40mm-he").projectile).toBe(ROUND_40MM_HE.id);
    expect(PROJECTILES.get(RPG_ROCKET.id).motion).toBe("rocket");
    expect(PROJECTILES.get(ROUND_40MM_HE.id).motion).toBe("ballistic");
    // Heavy to carry: the RPG outweighs a rifle twice over.
    expect(RPG7.weight).toBeGreaterThan(2 * ITEMS.get("carbine").weight);
  });

  test("the blasts by payload: the RPG's bigger than an HE's, the 40 mm's smaller", () => {
    expect(RPG_BLAST.radius).toBeGreaterThan(HE_BLAST.radius);
    expect(RPG_BLAST.damage).toBeGreaterThan(HE_BLAST.damage);
    expect(GRENADE_40MM_BLAST.radius).toBeLessThan(HE_BLAST.radius);
    expect(GRENADE_40MM_BLAST.damage).toBeLessThan(HE_BLAST.damage);
    // Anti-tank: it beats a tank's side (0.75) and wrecks walls once they break; the 40 mm neither.
    expect(RPG_BLAST.penetration).toBeGreaterThan(0.75);
    expect(RPG_BLAST.tiles).toBe(1);
    expect(GRENADE_40MM_BLAST.penetration).toBeLessThan(0.5);
    // Linear to nothing at the radius.
    expect(blastDamageAt(RPG_BLAST, 0)).toBe(150);
    expect(blastDamageAt(RPG_BLAST, 2.75)).toBe(75);
    expect(blastDamageAt(RPG_BLAST, 5.5)).toBe(0);
    expect(blastDamageAt(GRENADE_40MM_BLAST, 1.6)).toBe(40);
    expect(blastDamageAt(GRENADE_40MM_BLAST, 3.2)).toBe(0);
  });
});

describe("the RPG-7", () => {
  test("its rocket leaves at 35 m/s, its motor pushes it to 125 m/s, and it flies true at chest height", () => {
    const sim = yard();
    const s = addAt(sim, 5.5, 5.5);
    arm(sim, s, RPG7.id);
    const log = fire(sim, s.id, 0.15);
    const launch = of(log, "launch")[0]!;
    expect(launch).toMatchObject({ def: RPG_ROCKET.id, item: RPG7.id, soldierId: s.id });
    expect(Math.hypot(launch.vx, launch.vy, launch.vz)).toBeCloseTo(35, 6);
    expect(held(s)!.mag).toBe(0);
    const rocket = flying(sim)[0]!;
    expect(Math.hypot(rocket.vx, rocket.vy)).toBeGreaterThan(55);
    runTicks(sim, Math.round(0.4 / TICK_DT));
    expect(Math.hypot(rocket.vx, rocket.vy, rocket.vz)).toBeGreaterThan(120);
    expect(Math.hypot(rocket.vx, rocket.vy, rocket.vz)).toBeLessThanOrEqual(125.001);
    // Still at chest height ~38 m out: it sinks at a tenth of a free fall (and wobbles a little).
    expect(rocket.x).toBeGreaterThan(38);
    expect(rocket.z).toBeGreaterThan(0.75);
    expect(rocket.z).toBeLessThan(1.65);
    expect(rocket.armed).toBe(true);
  });

  test("armed, it goes off on the wall it strikes: the big blast, the RPG named", () => {
    const sim = yard();
    const s = addAt(sim, 5.5, 5.5);
    arm(sim, s, RPG7.id);
    const log = fire(sim, s.id, 1.5);
    const boom = of(log, "explode")[0]!;
    expect(boom).toMatchObject({ item: RPG7.id, def: RPG_ROCKET.id, radius: RPG_BLAST.radius });
    // At the wall's face (x 60), a hair off it.
    expect(boom.x).toBeGreaterThan(59.9);
    expect(boom.x).toBeLessThan(60);
    expect(of(log, "entityEnd").find((e) => e.kind === "projectile")?.reason).toBe("went-off");
  });

  test("it strikes a body in its path and kills close to the blast", () => {
    const sim = yard();
    const s = addAt(sim, 5.5, 5.5);
    const target = addAt(sim, 30.5, 5.5, { team: 1 });
    arm(sim, s, RPG7.id);
    const log = fire(sim, s.id, 1);
    const boom = of(log, "explode")[0]!;
    // It struck the body, short of its centre, and went off there.
    expect(boom.x).toBeGreaterThan(29.9);
    expect(boom.x).toBeLessThan(30.5);
    expect(target.alive).toBe(false);
    expect(of(log, "death")[0]).toMatchObject({ victimId: target.id, killerId: s.id, source: RPG7.id });
  });

  test("it blows up on whatever it strikes: a wall 3, 6 or 20 m off", () => {
    for (const dist of [3, 6, 20]) {
      const sim = yard();
      // The east wall's face is at x 60.
      const s = addAt(sim, 60 - dist, 9.5);
      arm(sim, s, RPG7.id);
      const log = fire(sim, s.id, 1.5);
      const boom = of(log, "explode")[0];
      expect({ dist, went: boom !== undefined }).toEqual({ dist, went: true });
      expect(boom!.x).toBeGreaterThan(59.9);
      expect(boom!.x).toBeLessThan(60);
      expect(flying(sim)).toHaveLength(0);
    }
  });

  test("point-blank (a wall 1 m off) it goes off at the wall all the same: no dud, the shooter caught in his own blast", () => {
    const sim = yard();
    const s = addAt(sim, 9, 9.5);
    arm(sim, s, RPG7.id);
    const log = fire(sim, s.id, 2);
    const boom = of(log, "explode")[0];
    expect(boom).toMatchObject({ item: RPG7.id, def: RPG_ROCKET.id, radius: RPG_BLAST.radius });
    // At the wall block's face (x 10), a hair off it.
    expect(boom!.x).toBeGreaterThan(9.9);
    expect(boom!.x).toBeLessThan(10);
    expect(flying(sim)).toHaveLength(0);
    expect(s.alive).toBe(false);
  });

  test("point-blank into a body it goes off on it", () => {
    const sim = yard();
    const s = addAt(sim, 5.5, 5.5);
    const target = addAt(sim, 6.9, 5.5, { team: 1 });
    arm(sim, s, RPG7.id);
    const log = fire(sim, s.id, 1.5);
    expect(of(log, "explode")).toHaveLength(1);
    expect(target.alive).toBe(false);
    expect(of(log, "death").find((d) => d.victimId === target.id)).toMatchObject({ killerId: s.id, source: RPG7.id });
    expect(flying(sim)).toHaveLength(0);
  });

  test("point-blank into a vehicle it goes off on its hull", () => {
    const sim = yard();
    const s = addAt(sim, 5.5, 5.5);
    const hull = spawnVehicle(sim, VEHICLES.get("pickup"), 8.5, 5.5, Math.PI / 2);
    arm(sim, s, RPG7.id);
    const log = fire(sim, s.id, 1.5);
    const boom = of(log, "explode")[0];
    expect(boom).toBeDefined();
    expect(boom!.x).toBeLessThan(8.5);
    expect(of(log, "vehicleHit").some((h) => h.entityId === hull.id)).toBe(true);
    expect(flying(sim)).toHaveLength(0);
  });

  test("fired level at chest height it flies true: nothing strikes the floor within 30 m, whatever its wobble", () => {
    const W = 120;
    const H = 30;
    const open = parseMap({ id: "test-open", name: "Open", map: Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => (x === 0 || y === 0 || x === W - 1 || y === H - 1 ? "H" : x === 2 && y === 2 ? "A" : ".")).join("")) });
    const sim = new Sim(open, { seed: 2 });
    // Twelve rockets (twelve wobble phases), one from each of twelve soldiers in a column, all fired east at once.
    const shooters = Array.from({ length: 12 }, (_, k) => addAt(sim, 3.5, 3.5 + k * 2));
    for (const s of shooters) arm(sim, s, RPG7.id);
    const log = runTicks(sim, Math.round(1 / TICK_DT), (i) => new Map(shooters.map((s) => [s.id, cmd({ aimAngle: 0, aimDist: 15, buttons: i === 0 ? BUTTON.Fire : 0 })])));
    for (const boom of of(log, "explode")) expect(boom.x).toBeGreaterThan(3.5 + 30);
    for (const b of of(log, "bounce")) expect(b.x).toBeGreaterThan(3.5 + 30);
    for (const p of flying(sim)) expect(p.z).toBeGreaterThan(0.3);
  });

  test("with nothing in its way it self-destructs after 4.5 s", () => {
    const W = 640;
    const H = 41;
    const open = parseMap({ id: "test-long", name: "Long", map: Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => (x === 0 || y === 0 || x === W - 1 || y === H - 1 ? "H" : x === 2 && y === 20 ? "A" : ".")).join("")) });
    const sim = new Sim(open, { seed: 1 });
    const s = addAt(sim, 3.5, 20.5);
    arm(sim, s, RPG7.id);
    // Aimed a little up so it never meets the ground.
    const log = runTicks(sim, Math.round(5 / TICK_DT), (i) => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 20, aimZ: 2.2, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    const boom = of(log, "explode")[0]!;
    expect(boom).toBeDefined();
    expect(boom.at * TICK_DT).toBeGreaterThan(4.4);
    expect(boom.at * TICK_DT).toBeLessThan(4.6);
  });

  test("its reload loads one rocket at the muzzle in 3 s, in its own stages (and starts automatically once empty)", () => {
    const sim = yard();
    const s = addAt(sim, 5.5, 5.5);
    arm(sim, s, RPG7.id);
    // Fire once and wait without pressing R: auto-reload kicks in after the brief 0.35 s recoil beat.
    const log = fire(sim, s.id, 3.6);
    const reloads = of(log, "reload");
    expect(reloads.length).toBeGreaterThan(0);
    const startedAt = reloads[0]!.at;
    expect(startedAt * TICK_DT).toBeLessThan(0.5);
    const stages = reloads.map((e) => [e.stage, Math.round((e.at - startedAt) * TICK_DT * 20) / 20]);
    expect(stages).toEqual([
      ["start", 0],
      ["magOut", 0.6],
      ["magIn", 1.65],
      ["bolt", 2.55],
      ["done", 3],
    ]);
    expect(held(s)!.mag).toBe(1);
    expect(held(s)!.reserve).toBe(1);
  });

  test("empty weapons auto-reload when reserve remains, and do not loop reloads when reserve is 0", () => {
    const sim = yard();
    const s = addAt(sim, 5.5, 5.5);
    arm(sim, s, RPG7.id);
    // Drain reserve down to 0 so firing the last rocket leaves mag=0, reserve=0.
    held(s)!.reserve = 0;
    const log = fire(sim, s.id, 2.2);
    expect(held(s)!.mag).toBe(0);
    expect(of(log, "reload")).toHaveLength(0);
    // Pressing Fire once its cycle finishes with 0 mag and 0 reserve still emits dryfire.
    const dry = runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(of(dry, "dryfire")).toHaveLength(1);
    // Switching to an already-empty weapon with reserve auto-reloads once draw finishes.
    held(s)!.reserve = 1;
    const auto = runTicks(sim, 4, () => new Map([[s.id, cmd()]]));
    expect(of(auto, "reload")[0]).toMatchObject({ stage: "start", weapon: RPG7.id });
  });
});

describe("the M32", () => {
  test("semi-automatic: six rounds, one a press, each a 40 mm round on the arc solved for the aim point", () => {
    const sim = yard();
    const s = addAt(sim, 5.5, 5.5);
    arm(sim, s, M32.id);
    // A press every 0.4 s (its cycle is 0.375 s).
    const log = runTicks(sim, Math.round(3 / TICK_DT), (i) => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 30, buttons: i % 26 === 0 ? BUTTON.Fire : 0 })]]));
    const launches = of(log, "launch");
    expect(launches).toHaveLength(6);
    for (const l of launches) expect(l).toMatchObject({ def: ROUND_40MM_HE.id, item: M32.id });
    expect(held(s)!.mag).toBe(0);
  });

  test("a round lands on the aim point and bursts: the medium blast, the M32 named", () => {
    for (const dist of [15, 30, 45]) {
      const sim = yard();
      const s = addAt(sim, 5.5, 5.5);
      arm(sim, s, M32.id);
      const boom = of(fire(sim, s.id, 3, 0, dist), "explode")[0]!;
      expect({ dist, def: boom.def, item: boom.item, radius: boom.radius }).toEqual({ dist, def: ROUND_40MM_HE.id, item: M32.id, radius: GRENADE_40MM_BLAST.radius });
      expect(Math.abs(boom.x - (5.5 + dist))).toBeLessThan(0.3);
    }
  });

  test("its arc rises and falls: over a low wall it would not clear level", () => {
    const sim = yard();
    const s = addAt(sim, 5.5, 5.5);
    arm(sim, s, M32.id);
    fire(sim, s.id, 0.5, 0, 45);
    const round = flying(sim)[0]!;
    // Half way it is well above the muzzle.
    expect(round.z).toBeGreaterThan(2.5);
  });

  test("every impact bursts: a wall 6, 10 or 20 m off, a body", () => {
    for (const dist of [6, 10, 20]) {
      const sim = yard();
      const s = addAt(sim, 60 - dist, 9.5);
      arm(sim, s, M32.id);
      // Aimed past the wall: the low arc comes down into its face.
      const boom = of(fire(sim, s.id, 3, 0, dist + 6), "explode")[0];
      expect({ dist, went: boom !== undefined }).toEqual({ dist, went: true });
      expect(boom!.x).toBeLessThan(60);
      expect(boom!.x).toBeGreaterThan(59.9);
    }
    const sim = yard();
    const s = addAt(sim, 5.5, 5.5);
    const target = addAt(sim, 13.5, 5.5, { team: 1 });
    arm(sim, s, M32.id);
    const log = fire(sim, s.id, 2, 0, 8);
    expect(of(log, "explode")).toHaveLength(1);
    expect(target.hp).toBeLessThan(100);
  });

  test("however close, a round bursts on what it strikes: a body 3 m off, a wall 1 m off — no dud", () => {
    const sim = yard();
    const s = addAt(sim, 5.5, 5.5);
    const target = addAt(sim, 8.5, 5.5, { team: 1 });
    arm(sim, s, M32.id);
    const log = fire(sim, s.id, 3, 0, 3);
    expect(of(log, "explode")).toHaveLength(1);
    expect(target.hp).toBeLessThan(100);
    expect(flying(sim)).toHaveLength(0);
    const wall = yard();
    const w = addAt(wall, 9, 9.5);
    arm(wall, w, M32.id);
    const boom = of(fire(wall, w.id, 3, 0, 4), "explode")[0];
    expect(boom).toBeDefined();
    expect(boom!.x).toBeLessThan(10);
    expect(flying(wall)).toHaveLength(0);
  });

  test("its reload is round by round, and a press with a round in it cuts it short and fires", () => {
    const sim = yard();
    const s = addAt(sim, 5.5, 5.5);
    arm(sim, s, M32.id);
    held(s)!.mag = 0;
    const full = runTicks(sim, Math.round(4.5 / TICK_DT), (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Reload : 0 })]]));
    const shells = of(full, "reload").filter((e) => e.stage === "shell");
    expect(shells).toHaveLength(6);
    // 0.65 s to open it, then a round every 0.5 s, then 0.5 s to close it.
    const t0 = full[0]!.at;
    expect((shells[0]!.at - t0) * TICK_DT).toBeCloseTo(0.65 + 0.5, 1);
    expect((shells[5]!.at - t0) * TICK_DT).toBeCloseTo(0.65 + 3, 1);
    expect(of(full, "reload").at(-1)!.stage).toBe("done");
    expect(held(s)!.mag).toBe(6);
    // Again from empty: two rounds in, then a press — the reload stops and a round flies.
    held(s)!.mag = 0;
    held(s)!.reserve = 12;
    const cut = runTicks(sim, Math.round(2 / TICK_DT), (i) => {
      const t = i * TICK_DT;
      return new Map([[s.id, cmd({ aimAngle: 0, aimDist: 30, buttons: i === 0 ? BUTTON.Reload : Math.abs(t - 1.7) < TICK_DT / 2 ? BUTTON.Fire : 0 })]]);
    });
    expect(of(cut, "reload").filter((e) => e.stage === "shell")).toHaveLength(2);
    expect(of(cut, "reload").some((e) => e.stage === "cancel")).toBe(true);
    expect(of(cut, "launch")).toHaveLength(1);
    expect(held(s)!.mag).toBe(1);
  });
});

describe("determinism", () => {
  test("the same launches from the same state give the same events and the same world", () => {
    const run = (): string => {
      const sim = yard();
      const a = addAt(sim, 5.5, 5.5);
      const b = addAt(sim, 5.5, 14.5);
      addAt(sim, 3.5, 5.6, { team: 0 });
      addAt(sim, 40.5, 14.5, { team: 1 });
      arm(sim, a, RPG7.id);
      arm(sim, b, M32.id);
      const log = runTicks(sim, Math.round(3 / TICK_DT), (i) =>
        new Map([
          [a.id, cmd({ aimAngle: 0.02, aimDist: 40, buttons: i === 0 ? BUTTON.Fire : 0 })],
          [b.id, cmd({ aimAngle: 0, aimDist: 35, buttons: i % 30 === 0 ? BUTTON.Fire : 0 })],
        ]),
      );
      return JSON.stringify([log, sim.state.soldiers.map((s) => [s.x, s.y, s.vx, s.vy, s.hp])]);
    };
    expect(run()).toBe(run());
  });
});
