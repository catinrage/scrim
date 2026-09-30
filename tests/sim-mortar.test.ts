/**
 * The mortar pit (docs/tracks/emplacements.md): its crew kneels by the tube behind the bags; the tube turns all round;
 * its shells go up on the high arc solved for the aim point and come down inside the dispersion circle round it — which
 * grows with the range —, between its least range (the steepest arc) and its most (the farthest arc), a few seconds
 * later, announced by `incoming` 0.9 s before with where they will land; the number keys pick HE or smoke; twelve to a
 * stack; all deterministic.
 */
import { describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { AREA } from "../src/sim/areas/area";
import { mortarTargets } from "../src/sim/bot-operator";
import { BUTTON, type Command } from "../src/sim/command";
import { ITEMS, PROJECTILES } from "../src/sim/content";
import { MORTAR_BLAST, MORTAR_PIT } from "../src/sim/content/emplacements";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { COVERED_ROOF_HEIGHT } from "../src/sim/map-types";
import { setOff } from "../src/sim/projectiles/payloads";
import { sweepHit, sweepWorld } from "../src/sim/projectiles/sweep";
import type { AreaPayload } from "../src/sim/projectiles/types";
import { pourOff, underRoof } from "../src/sim/roofs";
import { AMMO_CRATE } from "../src/sim/content/items-equipment";
import { dispersionAt } from "../src/sim/items/dispersion";
import type { ProjectileAction } from "../src/sim/items/types";
import { arcRange, flightTime } from "../src/sim/projectiles/arc";
import { PROJECTILE } from "../src/sim/projectiles/projectile";
import { pivotOf } from "../src/sim/seats/mount";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { SUPPLY } from "../src/sim/supply/supply";
import { emplacement, LONG_PIT, mortarSim, pressUse, ROOF } from "./emplacement-fixtures";
import { addAt, cmd, of, runTicks, type Logged } from "./sim-fixtures";

const TUBE = ITEMS.get("m252");
const FIRE = TUBE.fire as ProjectileAction;
const HE = PROJECTILES.get("mortar-he");
const MUZZLE_Z = MORTAR_PIT.mounts[0]!.at.z;

/** A crew at the pit, manned. */
function crew(sim: Sim): Soldier {
  const s = addAt(sim, LONG_PIT.x - 1.2, LONG_PIT.y);
  pressUse(sim, s);
  return s;
}

/** Aim `s` at (x, y) from where it stands each tick (as the client does), pressing Fire on the ticks `fire` says. */
const aimAt = (s: Soldier, x: number, y: number, buttons = 0): Command => cmd({ aimAngle: Math.atan2(y - s.y, x - s.x), aimDist: Math.hypot(x - s.x, y - s.y), buttons });

/** Lay the tube on (x, y) for a second and a half, then fire once; run until it has gone off (or `seconds`). */
function shell(sim: Sim, s: Soldier, x: number, y: number, seconds = 14): Logged[] {
  runTicks(sim, 96, () => new Map([[s.id, aimAt(s, x, y)]]));
  return runTicks(sim, Math.round(seconds * 64), (i) => new Map([[s.id, aimAt(s, x, y, i === 0 ? BUTTON.Fire : 0)]]));
}

describe("the pit", () => {
  test("E mans it: the crew kneels by the tube, behind the bags; the tube turns all round at its traverse speed", () => {
    const sim = mortarSim();
    const e = emplacement(sim, "mortar-pit");
    const s = crew(sim);
    expect(s.seat).toBe(e.id);
    runTicks(sim, 32, () => new Map([[s.id, aimAt(s, 0, LONG_PIT.y)]]));
    // Down beside it at once and all along.
    expect(s.crouch).toBe(1);
    // Behind it (west): the tube turns round (π in 1/1.2 rad/s ≈ 2.6 s), where an MG's arc would stop it.
    runTicks(sim, 64 * 3, () => new Map([[s.id, aimAt(s, 1.5, LONG_PIT.y + 0.01)]]));
    expect(Math.abs(Math.abs(e.mounts[0]!.yaw) - Math.PI)).toBeLessThan(0.05);
    const p = pivotOf(e, MORTAR_PIT.mounts[0]!);
    expect(Math.hypot(s.x - p.x, s.y - p.y)).toBeCloseTo(Math.hypot(0.5, 0.5), 6);
  });
});

describe("range rings, flight time, dispersion", () => {
  test("its least range is where its steepest arc comes down (~12 m); its most, its farthest arc's (~175 m)", () => {
    const r = arcRange(HE, FIRE.speed, MUZZLE_Z);
    expect(r.min).toBeGreaterThan(10);
    expect(r.min).toBeLessThan(15);
    expect(r.max).toBeGreaterThan(160);
    expect(r.max).toBeLessThan(185);
  });

  test("flights of a few seconds (the playtest halved them): longer the nearer (the arc steeper), 3.2–4.3 s", () => {
    const near = flightTime(HE, FIRE.speed, MUZZLE_Z, 30);
    const mid = flightTime(HE, FIRE.speed, MUZZLE_Z, 90);
    const far = flightTime(HE, FIRE.speed, MUZZLE_Z, 175);
    expect(near).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(3.2);
    expect(near).toBeLessThan(4.3);
  });

  test("the same arcs as a 42 m/s shell under true gravity, flown in half the time: same rings, least range, spread", () => {
    const slow = { ...HE, gravity: 9.8, drag: HE.drag / 2 };
    const was = arcRange(slow, 42, MUZZLE_Z);
    const now = arcRange(HE, FIRE.speed, MUZZLE_Z);
    expect(FIRE.speed).toBe(84);
    expect(now.min).toBeCloseTo(was.min, 3);
    expect(now.max).toBeCloseTo(was.max, 3);
    for (const d of [20, 60, 120, 170]) expect(flightTime(HE, FIRE.speed, MUZZLE_Z, d)).toBeCloseTo(flightTime(slow, 42, MUZZLE_Z, d) / 2, 2);
    expect(FIRE.dispersion).toEqual({ base: 1.2, perMetre: 0.028 });
  });

  test("the dispersion circle grows with the range", () => {
    const d = FIRE.dispersion!;
    expect(dispersionAt(d, 20)).toBeLessThan(dispersionAt(d, 100));
    expect(dispersionAt(d, 150)).toBeCloseTo(1.2 + 0.028 * 150, 9);
  });

  test("a shell goes up on the high arc and comes down inside the dispersion circle round the aim point, seconds later", () => {
    const sim = mortarSim({ rules: { infiniteAmmo: true } });
    const s = crew(sim);
    const e = emplacement(sim, "mortar-pit");
    const target = { x: 100.5, y: 14 };
    const log = shell(sim, s, target.x, target.y);
    const launch = of(log, "launch")[0]!;
    expect(launch).toMatchObject({ soldierId: s.id, item: "m252", def: "mortar-he", mountId: e.id });
    // Steep: well over 45°.
    expect(Math.atan2(launch.vz, Math.hypot(launch.vx, launch.vy))).toBeGreaterThan(Math.PI / 4);
    const boom = of(log, "explode")[0]!;
    expect(boom).toBeDefined();
    const p = pivotOf(e, MORTAR_PIT.mounts[0]!);
    const range = Math.hypot(target.x - p.x, target.y - p.y);
    expect(Math.hypot(boom.x - target.x, boom.y - target.y)).toBeLessThanOrEqual(dispersionAt(FIRE.dispersion!, range) + 0.3);
    const flight = (boom.at - launch.at) / 64;
    expect(flight).toBeGreaterThan(3);
    expect(flight).toBeCloseTo(flightTime(HE, FIRE.speed, MUZZLE_Z, range), 0);
  });

  test("its shells fall all over the circle, never outside it, the same way every run", () => {
    const run = (): { x: number; y: number }[] => {
      const sim = mortarSim({ rules: { infiniteAmmo: true } });
      const s = crew(sim);
      const target = { x: 70.5, y: 12.5 };
      runTicks(sim, 96, () => new Map([[s.id, aimAt(s, target.x, target.y)]]));
      const log = runTicks(sim, 64 * 60, (i) => new Map([[s.id, aimAt(s, target.x, target.y, i % 200 === 0 ? BUTTON.Fire : 0)]]));
      return of(log, "explode").map((b) => ({ x: b.x - target.x, y: b.y - target.y }));
    };
    const falls = run();
    expect(falls.length).toBeGreaterThanOrEqual(12);
    const radius = dispersionAt(FIRE.dispersion!, 60);
    const dists = falls.map((f) => Math.hypot(f.x, f.y));
    expect(Math.max(...dists)).toBeLessThanOrEqual(radius + 0.3);
    // Spread over the disc (uniform: half of them beyond 0.7 of its radius at most, some past half of it).
    expect(dists.filter((d) => d > radius * 0.5).length).toBeGreaterThan(falls.length / 4);
    expect(run()).toEqual(falls);
  });

  test("nearer than its least range it comes down at that range; beyond its most, at its most", () => {
    const sim = mortarSim({ rules: { infiniteAmmo: true } });
    const s = crew(sim);
    const e = emplacement(sim, "mortar-pit");
    const p = pivotOf(e, MORTAR_PIT.mounts[0]!);
    const r = arcRange(HE, FIRE.speed, MUZZLE_Z);
    const close = of(shell(sim, s, p.x + 5, p.y), "explode")[0]!;
    expect(Math.hypot(close.x - p.x, close.y - p.y)).toBeGreaterThan(r.min - 2.5);
    const far = of(shell(sim, s, 215, p.y), "explode")[0]!;
    expect(Math.hypot(far.x - p.x, far.y - p.y)).toBeLessThan(r.max + 6);
    expect(Math.hypot(far.x - p.x, far.y - p.y)).toBeGreaterThan(r.max - 8);
  });
});

describe("incoming", () => {
  test("announced once, 0.9 s before it lands, with where it will land", () => {
    const sim = mortarSim({ rules: { infiniteAmmo: true } });
    const s = crew(sim);
    const log = shell(sim, s, 80.5, 10.5);
    const incoming = of(log, "incoming");
    expect(incoming).toHaveLength(1);
    const boom = of(log, "explode")[0]!;
    expect(incoming[0]!).toMatchObject({ def: "mortar-he", item: "m252", ownerId: s.id });
    expect(incoming[0]!.eta).toBeCloseTo(0.9, 1);
    expect((boom.at - incoming[0]!.at) / 64).toBeCloseTo(0.9, 1);
    expect(Math.hypot(incoming[0]!.x - boom.x, incoming[0]!.y - boom.y)).toBeLessThan(0.5);
  });
});

describe("shells", () => {
  test("the number keys pick the next shell: 2 smoke — a cloud where it lands; 1 HE again", () => {
    const sim = mortarSim({ rules: { infiniteAmmo: true } });
    const s = crew(sim);
    const e = emplacement(sim, "mortar-pit");
    const picked = runTicks(sim, 1, () => new Map([[s.id, { ...aimAt(s, 60, 12), slot: 1 }]]));
    expect(of(picked, "toggle")).toEqual([expect.objectContaining({ soldierId: s.id, item: "m252", what: "ammo", mode: 1 })]);
    expect(e.mounts[0]!.item.ammo).toBe("81mm-smoke");
    const log = shell(sim, s, 60.5, 12.5);
    expect(of(log, "launch")[0]!.def).toBe("mortar-smoke");
    expect(of(log, "smoke")).toHaveLength(1);
    expect(of(log, "explode")).toHaveLength(0);
    runTicks(sim, 1, () => new Map([[s.id, { ...aimAt(s, 60, 12), slot: 0 }]]));
    expect(e.mounts[0]!.item.ammo).toBe("81mm-he");
  });

  test("twelve shells to a stack, one every 3 s; then another stack, fetched in 6 s", () => {
    const sim = mortarSim();
    const s = crew(sim);
    const e = emplacement(sim, "mortar-pit");
    const log = runTicks(sim, 64 * 50, (i) => new Map([[s.id, aimAt(s, 150, 12, i % 2 === 0 ? BUTTON.Fire : 0)]]));
    const launches = of(log, "launch");
    // 12 in 33 s, a 6 s restock, then more.
    expect(launches.length).toBeGreaterThan(12);
    const gap = (launches[1]!.at - launches[0]!.at) / 64;
    expect(gap).toBeCloseTo(3, 1);
    expect(of(log, "reload").some((r) => r.weapon === "m252" && r.stage === "start")).toBe(true);
    expect(e.mounts[0]!.item.reserve).toBeLessThan(24);
  });

  test("an ammo box's crate by the pit restocks its shells (one use); not a stack nearly full; nothing with infinite ammo", () => {
    const put = (sim: Sim, left = AMMO_CRATE.uses) =>
      sim.world.spawn(SUPPLY, { x: LONG_PIT.x - 1.5, y: LONG_PIT.y + 1, z: 0, vx: 0, vy: 0, vz: 0, angle: 0, owner: -1, team: 0, def: AMMO_CRATE.id, left, age: 0, empty: 0 });
    const sim = mortarSim();
    const tube = emplacement(sim, "mortar-pit").mounts[0]!.item;
    tube.mag = 3;
    tube.reserve = 0;
    const box = put(sim);
    const log = runTicks(sim, 2);
    expect(of(log, "supply")).toEqual([expect.objectContaining({ entityId: box.id, to: emplacement(sim, "mortar-pit").id, stock: "mounts", left: AMMO_CRATE.uses - 1 })]);
    expect(tube).toMatchObject({ mag: 12, reserve: 24 });
    // A few shells short (under a fifth of the 36): the crate keeps its use.
    tube.mag = 7;
    expect(of(runTicks(sim, 8), "supply")).toHaveLength(0);
    // The sandbox's infinite ammo: nothing to restock.
    const free = mortarSim({ rules: { infiniteAmmo: true } });
    const freeTube = emplacement(free, "mortar-pit").mounts[0]!.item;
    freeTube.mag = 0;
    put(free);
    expect(of(runTicks(free, 8), "supply")).toHaveLength(0);
    expect(freeTube.mag).toBe(0);
  });

  test("its HE is a big blast: a soldier 3 m from where it lands dies; one at 9 m is untouched", () => {
    const sim = mortarSim({ rules: { infiniteAmmo: true } });
    const s = crew(sim);
    const near = addAt(sim, 120.5, 9.5, { team: 1 });
    const far = addAt(sim, 120.5, 21.5, { team: 1 });
    const log = shell(sim, s, 120.5, 12.5);
    const boom = of(log, "explode")[0]!;
    expect(boom.radius).toBe(7.5);
    const dNear = Math.hypot(near.x - boom.x, near.y - boom.y);
    const dFar = Math.hypot(far.x - boom.x, far.y - boom.y);
    if (dNear < 3.2) expect(near.alive).toBe(false);
    if (dFar > 7.6) expect(far.hp).toBe(100);
  });
});

describe("roofs (the playtest: a shell over a roof strikes the roof; under it nobody is hurt, the ears ring)", () => {
  const deafenedOf = (log: readonly Logged[], id: number): number =>
    Math.max(0, ...of(log, "status").filter((e) => e.targetId === id && e.status === "deafened").map((e) => e.amount));

  test("a shell over a roof bursts on it at its height: nobody under it is hurt or pushed, their ears ring muffled", () => {
    const sim = mortarSim({ rules: { infiniteAmmo: true } }, true);
    const s = crew(sim);
    const under = [addAt(sim, 64.5, 12.5, { team: 1 }), addAt(sim, 62.5, 10.5, { team: 1 }), addAt(sim, 67.5, 15.5, { team: 1 })];
    const log = shell(sim, s, 64.5, 12.5);
    const boom = of(log, "explode")[0]!;
    expect(Math.abs(boom.z - COVERED_ROOF_HEIGHT)).toBeLessThan(0.05);
    expect(underRoof(sim.map, boom.x, boom.y)).toBe(true);
    expect(of(log, "hit").filter((h) => under.some((u) => u.id === h.targetId))).toEqual([]);
    for (const u of under) {
      expect([u.alive, u.hp]).toEqual([true, 100]);
      // Muffled by the roof: at most its bang's share through a wall.
      const deaf = deafenedOf(log, u.id);
      expect(deaf).toBeGreaterThan(0);
      expect(deaf).toBeLessThanOrEqual(MORTAR_BLAST.bang.throughWall + 1e-9);
    }
  });

  test("a shell beside the roof bursts on the open ground and hurts those outside, as ever", () => {
    const sim = mortarSim({ rules: { infiniteAmmo: true } }, true);
    const s = crew(sim);
    const outside = addAt(sim, 74.5, 13, { team: 1 });
    const log = shell(sim, s, 74.5, 12.5);
    const boom = of(log, "explode")[0]!;
    expect(underRoof(sim.map, boom.x, boom.y)).toBe(false);
    expect(boom.z).toBeLessThan(0.1);
    expect(of(log, "hit").some((h) => h.targetId === outside.id)).toBe(true);
  });

  test("a smoke shell's cloud pours off the roof's nearest open edge; deep under a wide roof it is lost up there", () => {
    const sim = mortarSim({ rules: { infiniteAmmo: true } }, true);
    const smoke = PROJECTILES.get("mortar-smoke").payload as AreaPayload;
    const at = { id: 999, owner: -1, team: 0, item: "m252", x: 65.5, y: 12.5, z: COVERED_ROOF_HEIGHT };
    setOff(sim, at, smoke);
    const [cloud] = sim.world.all(AREA);
    expect(cloud).toBeDefined();
    expect(underRoof(sim.map, cloud!.x, cloud!.y)).toBe(false);
    // The nearest open ground is 4.5 m off (north, and east): the first in tile order, just past the edge.
    expect(cloud!.x).toBeCloseTo(65.5, 6);
    expect(cloud!.y).toBeLessThan(ROOF.y0);
    expect(cloud!.y).toBeGreaterThan(ROOF.y0 - 1);
    // A roof wider than twice the pour's reach: from its middle, nothing.
    const row = (y: number): string => (y === 0 || y === 23 ? "H".repeat(24) : y === 1 ? `HA${"-".repeat(20)}BH` : `H${"-".repeat(22)}H`);
    const wide = new GameMap(parseMap({ id: "t", name: "t", map: Array.from({ length: 24 }, (_, y) => row(y)), legend: {} }));
    expect(pourOff(wide, 12, 12)).toBeNull();
    expect(pourOff(wide, 12, 1.5)).toBeNull();
  });

  test("bots do not shell a soldier they know of under a roof", () => {
    const sim = mortarSim({ rules: { infiniteAmmo: true } }, true);
    const s = crew(sim);
    const e = emplacement(sim, "mortar-pit");
    const under = addAt(sim, 64.5, 12.5, { team: 1 });
    const open = addAt(sim, 90.5, 12.5, { team: 1 });
    for (const o of [under, open]) sim.state.sightings.push({ team: 0, id: o.id, x: o.x, y: o.y, at: sim.state.time, seen: true, by: s.id, life: o.deaths });
    const targets = mortarTargets(sim, s, e, 0);
    expect(targets.map((t) => [t.x, t.y])).toEqual([[open.x, open.y]]);
  });

  test("every covered tile on Dust Valley is a roof to what comes down, and every awning stands on one", () => {
    const map = new GameMap(parseMap(mapById("dust-valley")));
    const hit = sweepHit();
    let roofs = 0;
    for (let ty = 0; ty < map.h; ty++) {
      for (let tx = 0; tx < map.w; tx++) {
        if (!map.isCovered(tx, ty) || map.isSolid(tx, ty)) continue;
        expect(sweepWorld(map, tx + 0.5, ty + 0.5, 30, tx + 0.5, ty + 0.5, -1, hit)).toBe(true);
        expect(hit.what).toBe("roof");
        expect(hit.z).toBeCloseTo(COVERED_ROOF_HEIGHT, 9);
        roofs++;
      }
    }
    expect(roofs).toBeGreaterThan(100);
    const awnings = map.data.props.filter((p) => p.kind === "awning");
    expect(awnings.length).toBeGreaterThan(10);
    for (const p of awnings) expect(map.isCovered(Math.floor(p.x), Math.floor(p.y))).toBe(true);
  });
});

describe("determinism", () => {
  test("the same commands give the same state: laying, firing, shells in flight and landing", () => {
    const run = (): number => {
      const sim = mortarSim({ rules: { infiniteAmmo: true } });
      const s = crew(sim);
      runTicks(sim, 64 * 20, (i) => new Map([[s.id, { ...aimAt(s, 60 + Math.sin(i / 90) * 40, 12 + Math.cos(i / 70) * 8, i % 150 === 0 ? BUTTON.Fire : 0), slot: i === 500 ? 1 : -1 }]]));
      return sim.stateHash();
    };
    expect(run()).toBe(run());
  });
});
