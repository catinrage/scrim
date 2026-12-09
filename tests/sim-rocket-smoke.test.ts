/**
 * A rocket's smoke is a smoke grenade's (the owner, 2026-10-07; sim/projectiles/trail.ts): the trail an RPG's rocket
 * leaves and the cloud its backblast leaves behind the tube are areas of a definition that hides — smoke's rules.
 * It hides one soldier from another across it (the line, the perception service, the bots, the team's sight, the fog
 * of war), stops at a wall, is carved by a bullet, drifts on the wind and is gone after its time; a round's end clears
 * it; a snapshot taken mid-trail plays on to the same; and however many rockets fly, its area's cap holds. How much a
 * rocket leaves is its definition's data, never its id's.
 */
import { describe, expect, test } from "bun:test";
import { Visibility } from "../src/client/visibility";
import { AREA, areaExtent } from "../src/sim/areas/area";
import type { AreaEntity } from "../src/sim/areas/types";
import { visibleEnemy } from "../src/sim/bot-senses";
import { BUTTON } from "../src/sim/command";
import { AREAS, ITEMS, PROJECTILES } from "../src/sim/content";
import { ROCKET_SMOKE_AREA } from "../src/sim/content/areas";
import { RPG_ROCKET } from "../src/sim/content/arsenal/launchers";
import { soldiersSee } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import { canSee } from "../src/sim/perception";
import { spawnProjectile } from "../src/sim/projectiles/projectile";
import type { ProjectileDef } from "../src/sim/projectiles/types";
import { clearRound } from "../src/sim/round-reset";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { inFrame, serve } from "./interest-fixtures";
import { addAt, arm, cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { shipped, withTestDefs } from "./test-defs";

/**
 * 70 × 20 of open sand walled round, and a wall a tile thick along row 12 from x 20 to 45 (a trail flown along its
 * north face must not reach the south of it).
 */
const YARD_DEF = {
  id: "test-rocket-yard",
  name: "Rocket Yard",
  map: Array.from({ length: 20 }, (_, y) =>
    Array.from({ length: 70 }, (_, x) => {
      if (x === 0 || y === 0 || x === 69 || y === 19) return "H";
      if (y === 12 && x >= 20 && x <= 45) return "H";
      if (x === 2 && y === 17) return "A";
      if (x === 66 && y === 17) return "B";
      return ".";
    }).join(""),
  ),
};
const YARD = parseMap(YARD_DEF);

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const yard = (rules: Record<string, unknown> = {}): Sim => new Sim(YARD, { seed: 5, rules: { godMode: true, friendlyFire: false, botsAi: false, ...rules } });
const smokes = (sim: Sim): AreaEntity[] => sim.world.all(AREA).filter((a) => a.def === ROCKET_SMOKE_AREA.id);
const see = (sim: Sim, a: Soldier, b: Soldier): boolean => soldiersSee(sim.map, sim.world.sightBlockers(), a.x, a.y, b.x, b.y);

/** An RPG gunner at (x, y) facing east. */
function gunner(sim: Sim, x = 5.5, y = 5.5): Soldier {
  const s = addAt(sim, x, y, { name: "gunner", aim: 0, primary: null });
  arm(sim, s, "rpg7");
  return s;
}

/** `s` fires once along `aim`, then everyone stands `seconds`: every event. */
function fire(sim: Sim, s: Soldier, seconds: number, aim = 0): Logged[] {
  return runTicks(sim, ticks(seconds), (i) => new Map([[s.id, cmd({ aimAngle: aim, aimDist: 40, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
}

describe("the content: smoke by data", () => {
  test("every trail and every backblast's cloud is of an area that hides, and leaves fewer puffs a rocket than its cap", () => {
    for (const d of shipped(PROJECTILES.all)) {
      if (!d.trail) continue;
      const area = AREAS.get(d.trail.area);
      expect({ id: d.id, hides: area.sight !== undefined, carved: area.carve?.bullet !== undefined, drifts: area.drift !== undefined }).toEqual({ id: d.id, hides: true, carved: true, drifts: true });
      expect(Math.floor(d.trail.reach / d.trail.every)).toBeLessThan(area.max);
    }
    for (const it of shipped(ITEMS.all)) {
      const bb = it.fire?.kind === "projectile" ? it.fire.backblast : undefined;
      if (bb?.smoke) expect({ id: it.id, hides: AREAS.get(bb.smoke.area).sight !== undefined }).toEqual({ id: it.id, hides: true });
    }
    // The RPG leaves both: a thin line, thicker by the launcher, a few seconds of it.
    const trail = RPG_ROCKET.trail!;
    expect(trail.near!.radius).toBeGreaterThan(trail.radius);
    expect(trail.radius).toBeLessThan(AREAS.get("smoke").radius / 2);
    expect(trail.life).toBeGreaterThan(3);
    expect(trail.life).toBeLessThan(AREAS.get("smoke").duration / 2);
    const rpg = ITEMS.get("rpg7").fire;
    expect(rpg?.kind === "projectile" ? rpg.backblast?.smoke?.radius : 0).toBeGreaterThan(trail.near!.radius);
  });

  test("the RPG lays its puffs along the way it flew, by the launcher thicker, and its tube a cloud behind the shooter", () => {
    const sim = yard();
    const s = gunner(sim);
    const log = fire(sim, s, 0.6);
    const puffs = smokes(sim);
    const trail = RPG_ROCKET.trail!;
    // The trail's puffs, and one behind the tube; each announced as an area, none as a canister's `smoke`.
    expect(puffs).toHaveLength(Math.floor(trail.reach / trail.every) + 1);
    expect(of(log, "area").filter((e) => e.def === ROCKET_SMOKE_AREA.id)).toHaveLength(puffs.length);
    expect(of(log, "smoke")).toHaveLength(0);
    const behind = puffs.filter((a) => a.x < s.x);
    expect(behind).toHaveLength(1);
    expect(behind[0]!.radius).toBe(2);
    const line = puffs.filter((a) => a.x > s.x).sort((a, b) => a.originX - b.originX);
    // Along the line it flew (its small wobble aside), a puff every `every` m, the first ones thicker.
    for (const a of line) expect(Math.abs(a.originY - s.y)).toBeLessThan(0.3);
    for (let i = 1; i < line.length; i++) expect(line[i]!.originX - line[i - 1]!.originX).toBeCloseTo(trail.every, 1);
    expect(line[0]!.radius).toBe(trail.near!.radius);
    expect(line.at(-1)!.radius).toBe(trail.radius);
    expect(line.at(-1)!.duration).toBe(trail.life);
    expect(line.at(-1)!.originX - line[0]!.originX).toBeLessThan(trail.reach);
  });
});

describe("a rocket's trail is smoke", () => {
  test("it hides two soldiers on either side of it from each other: the line, the bots, the team's sight, the fog of war", () => {
    const sim = yard();
    const s = gunner(sim);
    const a = addAt(sim, 20.5, 2.5, { team: 0, name: "a", aim: Math.PI / 2 });
    const b = addAt(sim, 20.5, 8.5, { team: 1, name: "b", isBot: true, aim: -Math.PI / 2 });
    runTicks(sim, 1);
    expect([see(sim, a, b), canSee(sim, b, a), visibleEnemy(sim, b)?.id]).toEqual([true, true, a.id]);
    fire(sim, s, 0.8);
    expect(see(sim, a, b)).toBe(false);
    expect([canSee(sim, b, a), canSee(sim, a, b), visibleEnemy(sim, b)]).toEqual([false, false, null]);
    const fog = new Visibility();
    fog.update(sim, a.id);
    expect(fog.canSeeSoldier(b.x, b.y, undefined, b.id)).toBe(false);
    // Beside it, past where it was laid, they see each other again.
    const c = addAt(sim, 50.5, 2.5, { team: 0, name: "c" });
    const d = addAt(sim, 50.5, 8.5, { team: 0, name: "d" });
    expect(see(sim, c, d)).toBe(true);
  });

  test("what a player is sent follows a grenade's cloud's rule: the foe behind the trail is not, the trail itself is", () => {
    const sim = yard();
    const s = gunner(sim);
    const me = addAt(sim, 20.5, 2.5, { team: 0, name: "me", aim: Math.PI / 2 });
    const foe = addAt(sim, 20.5, 8.5, { team: 1, name: "foe", aim: -Math.PI / 2 });
    const served = serve(sim, [me.id]);
    served.step();
    expect(inFrame(served.frame(me.id), foe.id)).toBeDefined();
    served.run(ticks(0.8), (i) => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 40, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    const f = served.frame(me.id);
    expect(inFrame(f, foe.id)).toBeUndefined();
    // The puffs in sight are in its state (its own fog needs them); none beyond its sight is.
    const sent = f.state.entities.filter((e) => e.kind === AREA.id && (e as AreaEntity).def === ROCKET_SMOKE_AREA.id);
    expect(sent.length).toBeGreaterThan(5);
    expect(sent.length).toBeLessThanOrEqual(smokes(sim).length);
  });

  test("a bullet carves a hole through it: down the tunnel the two see each other, and it fills back in", () => {
    const sim = yard();
    const s = gunner(sim);
    const a = addAt(sim, 20.5, 2.5, { team: 0, name: "a", aim: Math.PI / 2, primary: "carbine" });
    const b = addAt(sim, 20.5, 8.5, { team: 1, name: "b" });
    fire(sim, s, 0.8);
    expect(see(sim, a, b)).toBe(false);
    const log = runTicks(sim, 1, () => new Map([[a.id, cmd({ aimAngle: Math.PI / 2, aimDist: 6, buttons: BUTTON.Fire })]]));
    expect(of(log, "smokeCarve").length).toBeGreaterThan(0);
    expect(of(log, "smokeCarve").every((e) => smokes(sim).some((p) => p.id === e.smokeId) && e.source === "bullet")).toBe(true);
    expect(see(sim, a, b)).toBe(true);
    // A bullet's hole fills back in (its area's refill: 1.75 s).
    runTicks(sim, ticks(1.9));
    expect(see(sim, a, b)).toBe(false);
  });

  test("it drifts on the wind and is gone after its time", () => {
    const sim = yard({ windX: 0, windY: 4 });
    const s = gunner(sim);
    fire(sim, s, 0.5);
    const puffs = smokes(sim);
    const was = puffs.map((p) => p.y);
    runTicks(sim, ticks(2));
    // South on a south wind (a quarter of it, at most 0.8 m/s), as far as two seconds take it.
    puffs.forEach((p, i) => {
      expect(p.y - was[i]!).toBeGreaterThan(1.2);
      expect(p.y - was[i]!).toBeLessThan(2 * ROCKET_SMOKE_AREA.drift.max + 0.01);
      expect(Math.abs(p.x - p.originX)).toBeLessThan(0.1);
    });
    // Thinning at the end of its life, then gone: the longest-lived (its tube's cloud) last.
    const longest = Math.max(...puffs.map((p) => p.duration));
    const ends = runTicks(sim, ticks(longest));
    expect(smokes(sim)).toHaveLength(0);
    expect(of(ends, "areaEnd").filter((e) => e.def === ROCKET_SMOKE_AREA.id).every((e) => e.reason === "expired")).toBe(true);
  });

  test("it stops at a wall: flown along one's face, it fills nothing beyond it, and two soldiers there see each other", () => {
    const sim = yard();
    // A rocket whose trail is wide (2.5 m puffs) flown 0.6 m off the wall's north face.
    const s = addAt(sim, 5.5, 11.4, { name: "gunner" });
    spawnProjectile(sim, { def: WIDE.id, item: "rpg7", owner: s.id, team: s.team, x: 7, y: 11.4, z: 1.3, vx: 60, vy: 0, vz: 0 });
    runTicks(sim, ticks(1));
    const puffs = smokes(sim);
    expect(puffs.length).toBeGreaterThan(8);
    expect(puffs.every((p) => areaExtent(p).radius > 2)).toBe(true);
    // Its discs reach across the wall (row 12), its floods never do along it.
    for (const p of puffs.filter((q) => q.x > 22 && q.x < 44)) {
      const f = p.flood;
      for (let j = 0; j < f.h; j++) for (let i = 0; i < f.w; i++) if ((f.rows[j]! >> i) & 1) expect(f.y0 + j).toBeLessThan(12);
    }
    const d = addAt(sim, 25.5, 13.35, { name: "d" });
    const e = addAt(sim, 40.5, 13.35, { name: "e" });
    expect(see(sim, d, e)).toBe(true);
    // North of the wall, in it, they would not.
    const n = addAt(sim, 25.5, 10.4, { name: "n" });
    const m = addAt(sim, 40.5, 10.4, { name: "m" });
    expect(see(sim, n, m)).toBe(false);
  });

  test("a round's end clears it, the tube's cloud too", () => {
    const sim = yard();
    const s = gunner(sim);
    fire(sim, s, 0.6);
    expect(smokes(sim).length).toBeGreaterThan(10);
    clearRound(sim);
    expect(smokes(sim)).toHaveLength(0);
    expect(sim.world.sightBlockers()).toHaveLength(0);
  });

  test("a snapshot taken mid-trail plays on to the same: the rest of its puffs, their drift, their end", () => {
    const sim = yard();
    const s = gunner(sim);
    fire(sim, s, 0.12);
    const laid = smokes(sim).length;
    expect(laid).toBeGreaterThan(1);
    expect(laid).toBeLessThan(Math.floor(RPG_ROCKET.trail!.reach / RPG_ROCKET.trail!.every));
    const snap = JSON.parse(JSON.stringify(sim.snapshot())) as ReturnType<Sim["snapshot"]>;
    const other = new Sim(YARD, { seed: 5 });
    other.loadState(snap);
    expect(other.stateHash()).toBe(sim.stateHash());
    const play = (x: Sim): number[] => {
      const out: number[] = [];
      for (let i = 0; i < ticks(6); i++) {
        x.step(new Map());
        if (i % 16 === 0) out.push(x.stateHash());
      }
      return out;
    };
    expect(play(other)).toEqual(play(sim));
    expect(smokes(other)).toHaveLength(0);
  });

  test("many rockets at once: never more puffs than the area's cap, the oldest going first", () => {
    const sim = yard();
    const crew = [2.5, 4.5, 6.5, 8.5, 10.5, 14.5, 16.5].map((y) => gunner(sim, 5.5, y));
    // Six fire within a third of a second, the last a little after they have all laid theirs.
    const at = (k: number): number => (k < crew.length - 1 ? k * 4 : 48);
    let most = 0;
    const log = runTicks(sim, ticks(1.5), (i) => {
      most = Math.max(most, smokes(sim).length);
      return new Map(crew.map((s, k) => [s.id, cmd({ aimAngle: 0, aimDist: 40, buttons: i === at(k) ? BUTTON.Fire : 0 })]));
    });
    expect(of(log, "launch")).toHaveLength(crew.length);
    expect(most).toBe(ROCKET_SMOKE_AREA.max);
    expect(smokes(sim).length).toBeLessThanOrEqual(ROCKET_SMOKE_AREA.max);
    const evicted = of(log, "areaEnd").filter((e) => e.def === ROCKET_SMOKE_AREA.id && e.reason === "evicted");
    expect(evicted.length).toBeGreaterThan(0);
    // The puffs left are the newest: the last rocket's whole trail among them.
    const last = of(log, "launch").at(-1)!.projectileId;
    expect(smokes(sim).filter((p) => p.source === last)).toHaveLength(Math.floor(RPG_ROCKET.trail!.reach / RPG_ROCKET.trail!.every));
  });

  test("shooting two RPGs keeps both smoke clouds alive without deleting the first", () => {
    const sim = yard();
    const a = gunner(sim, 5.5, 4.5);
    const b = gunner(sim, 5.5, 8.5);
    const log = runTicks(sim, ticks(1.2), (i) =>
      new Map([
        [a.id, cmd({ aimAngle: 0, aimDist: 40, buttons: i === 0 ? BUTTON.Fire : 0 })],
        [b.id, cmd({ aimAngle: 0, aimDist: 40, buttons: i === 12 ? BUTTON.Fire : 0 })],
      ]),
    );
    const launches = of(log, "launch");
    expect(launches).toHaveLength(2);
    const evicted = of(log, "areaEnd").filter((e) => e.def === ROCKET_SMOKE_AREA.id && e.reason === "evicted");
    expect(evicted).toHaveLength(0);
    const expectedPerRocket = Math.floor(RPG_ROCKET.trail!.reach / RPG_ROCKET.trail!.every);
    expect(smokes(sim).filter((p) => p.source === launches[0]!.projectileId)).toHaveLength(expectedPerRocket);
    expect(smokes(sim).filter((p) => p.source === launches[1]!.projectileId)).toHaveLength(expectedPerRocket);
  });
});

/** A test rocket: the RPG's, its trail of wide puffs (2.5 m) over its first 40 m. */
const WIDE: ProjectileDef = { ...RPG_ROCKET, id: "test-wide-trail", trail: { area: ROCKET_SMOKE_AREA.id, every: 2, reach: 40, radius: 2.5, life: 4 } };
withTestDefs(PROJECTILES, WIDE);
