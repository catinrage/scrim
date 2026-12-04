/**
 * Integration (lead): the sim on Dust Yard, the map the game runs.
 *
 * - bot soak: five minutes of 3 v 3 (deterministic, no NaN, nobody stuck,
 *   nobody inside a wall or a prop, deaths happen), three minutes of eight
 *   teammates patrolling, and the game's own roster (an idle player and
 *   Viper): the bot finds the player;
 * - grenades: random throws from all over the map come to rest, never inside
 *   a wall or a prop, and props collide at the heights their shaders draw;
 * - fog of war: the eye's occlusion row (client/sight.ts, the CPU reference of
 *   the GPU pass) follows the sim's line of sight from eye height
 *   (Visibility.canSee), low walls' shadows and smoke included;
 * - the page's URL options (?manual stills the bots).
 */
import { describe, expect, test } from "bun:test";
import { canSeePoint, EYE_SIGHT_MAX, SIGHT_EPS, shadowEnd, sightAlong, sightReach, type SmokeDisc } from "../src/client/sight";
import { optionsFromQuery, registerTestDefs } from "../src/client/url-options";
import { DEFAULT_BOTS } from "../src/client/game";
import { casterFor } from "../src/client/world-props";
import { DUST_YARD } from "../src/maps/dust-yard";
import { PROP_FS } from "../src/render/glsl/entity-props-yard";
import { PROJECTILES, TEAMS } from "../src/sim/content";
import { bounceOf, predictArc } from "../src/sim/projectiles/motion-bounce";
import { throwLaunch } from "../src/sim/projectiles/throw";
import { clearLine, lineOfSight } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import { PROP_INFO } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import { smokeExtent } from "../src/sim/smoke";
import type { SmokeCloud } from "../src/sim/state";
import { EYE_HEIGHT, TICK_DT, type GunId } from "../src/sim/types";
import { Rng } from "../src/core/rng";

const MAP = parseMap(DUST_YARD);
const GUNS: readonly GunId[] = ["carbine", "scattergun", "longshot"];
/** Sample every half second; a bot alive this long must have moved MIN_TRAVEL or fired. */
const SAMPLE = 32;
const WINDOW = 8;
const MIN_TRAVEL = 1;

interface Sample {
  x: number;
  y: number;
  alive: boolean;
  shots: number;
  spawns: number;
}

function roster(seed: number, perTeam: number, oneTeam = false): Sim {
  const sim = new Sim(MAP, { seed });
  for (let i = 0; i < perTeam; i++) {
    sim.addSoldier({ name: `a${i}`, team: 0, isBot: true, primary: GUNS[i % 3]! });
    sim.addSoldier({ name: `b${i}`, team: oneTeam ? 0 : 1, isBot: true, primary: GUNS[(i + 1) % 3]! });
  }
  return sim;
}

function finite(v: unknown, path: string, bad: string[]): void {
  if (typeof v === "number") {
    if (!Number.isFinite(v)) bad.push(path);
  } else if (Array.isArray(v)) v.forEach((x, i) => finite(x, `${path}[${i}]`, bad));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) finite(x, `${path}.${k}`, bad);
}

/** Soldiers standing in a solid tile or inside a blocking prop's circle. */
function misplaced(sim: Sim): string[] {
  const out: string[] = [];
  for (const s of sim.state.soldiers) {
    if (!s.alive) continue;
    if (sim.map.isSolid(Math.floor(s.x), Math.floor(s.y))) out.push(`${s.name} in a wall at (${s.x.toFixed(2)}, ${s.y.toFixed(2)})`);
    for (const p of sim.map.posts) if (Math.hypot(s.x - p.x, s.y - p.y) < p.r + s.radius - 0.02) out.push(`${s.name} inside a prop at (${p.x}, ${p.y})`);
  }
  return out;
}

/** Run `seconds`, sampling; returns the samples per soldier id. */
function soak(sim: Sim, seconds: number, each?: () => void): Map<number, Sample[]> {
  const spawns = new Map<number, number>();
  sim.events.on("spawn", (e) => spawns.set(e.soldierId, (spawns.get(e.soldierId) ?? 0) + 1));
  const samples = new Map<number, Sample[]>(sim.state.soldiers.map((s) => [s.id, []]));
  const none = new Map();
  for (let t = 1; t <= Math.round(seconds / TICK_DT); t++) {
    sim.step(none);
    if (t % SAMPLE !== 0) continue;
    each?.();
    for (const s of sim.state.soldiers) samples.get(s.id)!.push({ x: s.x, y: s.y, alive: s.alive, shots: s.shotCount, spawns: spawns.get(s.id) ?? 0 });
  }
  return samples;
}

function stuckBots(samples: ReadonlyMap<number, Sample[]>): string[] {
  const per = WINDOW / (SAMPLE * TICK_DT);
  const stuck: string[] = [];
  for (const [id, list] of samples) {
    for (let i = 0; i + per < list.length; i++) {
      const w = list.slice(i, i + per + 1);
      if (!w.every((p) => p.alive) || w[0]!.spawns !== w[w.length - 1]!.spawns) continue;
      const moved = Math.max(...w.map((p) => Math.hypot(p.x - w[0]!.x, p.y - w[0]!.y)));
      if (moved < MIN_TRAVEL && w[w.length - 1]!.shots === w[0]!.shots) stuck.push(`bot ${id} at ${(i * SAMPLE * TICK_DT).toFixed(1)} s near (${w[0]!.x.toFixed(1)}, ${w[0]!.y.toFixed(1)})`);
    }
  }
  return stuck;
}

describe("bots on Dust Yard", () => {
  test("five minutes of 3 v 3: deterministic, no NaN, nobody stuck or inside a wall or prop, deaths happen", () => {
    const a = roster(0xd057, 3);
    const b = roster(0xd057, 3);
    let deaths = 0;
    a.events.on("death", (e) => e.victimKind === "soldier" && deaths++);
    const bad: string[] = [];
    const inside: string[] = [];
    const samples = soak(a, 300, () => {
      b.step(new Map());
      for (let i = 1; i < SAMPLE; i++) b.step(new Map());
      expect(a.stateHash()).toBe(b.stateHash());
      finite(a.state, "state", bad);
      inside.push(...misplaced(a));
    });
    expect(bad).toEqual([]);
    expect(inside).toEqual([]);
    expect(stuckBots(samples)).toEqual([]);
    expect(deaths).toBeGreaterThan(40);
    for (const s of a.state.soldiers) expect(s.kills + s.deaths).toBeGreaterThan(0);
  }, 60_000);

  test("three minutes of eight teammates patrolling: nobody stuck, every area visited", () => {
    const sim = roster(0x9a7, 4, true);
    const areas = new Set<string>();
    const samples = soak(sim, 180, () => {
      for (const s of sim.state.soldiers) areas.add(`${Math.floor(s.x / 8)},${Math.floor(s.y / 8)}`);
    });
    expect(stuckBots(samples)).toEqual([]);
    expect(misplaced(sim)).toEqual([]);
    // The courtyard, arcade, tunnel, both spawns, the range and the grenade yard all lie in different 8 × 8 cells.
    for (const spot of [
      [24, 13],
      [28, 6],
      [24, 30],
      [4, 17],
      [59, 17],
      [9, 39],
      [54, 41],
    ]) expect({ spot, visited: areas.has(`${Math.floor(spot[0]! / 8)},${Math.floor(spot[1]! / 8)}`) }).toEqual({ spot, visited: true });
  }, 60_000);

  test("the game's own roster: Viper hunts down an idle player", () => {
    const sim = new Sim(MAP, { seed: 5 });
    const me = sim.addSoldier({ name: "Player", team: 0 });
    expect(DEFAULT_BOTS).toEqual([0, 1]);
    sim.addSoldier({ name: "Viper", team: 1, isBot: true });
    let killedAt = -1;
    sim.events.on("death", (e) => e.victimId === me.id && killedAt < 0 && (killedAt = sim.state.time));
    for (let t = 0; t < 120 / TICK_DT && killedAt < 0; t++) sim.step(new Map());
    expect(killedAt).toBeGreaterThan(0);
  });
});

describe("grenades on Dust Yard", () => {
  test("random throws from open floor all come to rest, finite, never inside a wall or a prop", () => {
    const rng = new Rng(0x6e);
    const open: [number, number][] = [];
    for (let y = 0; y < MAP.h; y++) for (let x = 0; x < MAP.w; x++) if (MAP.solid[y * MAP.w + x] === 0) open.push([x, y]);
    const sim = new Sim(MAP);
    const map = sim.map;
    const HE = PROJECTILES.get("he");
    for (let k = 0; k < 300; k++) {
      const [tx, ty] = open[Math.floor(rng.next() * open.length)]!;
      const thrower = { x: tx + 0.2 + rng.next() * 0.6, y: ty + 0.2 + rng.next() * 0.6, aimDist: rng.range(0, 20), aim: rng.range(-Math.PI, Math.PI) };
      // Where a soldier can stand: never inside a prop.
      if (map.posts.some((q) => Math.hypot(thrower.x - q.x, thrower.y - q.y) < q.r + 0.3)) continue;
      const arc = predictArc(map, throwLaunch(map, thrower, HE), bounceOf(HE), 12);
      expect(arc.rested).toBe(true);
      for (const p of arc.points) {
        expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
        const h = map.inBounds(Math.floor(p.x), Math.floor(p.y)) ? map.heightAt(Math.floor(p.x), Math.floor(p.y)) : Infinity;
        expect({ k, below: p.z < h - 1e-6 }).toEqual({ k, below: false });
        for (const post of map.posts) {
          const inside = Math.hypot(p.x - post.x, p.y - post.y) < post.r + HE.radius - 1e-3 && p.z < post.top - 1e-6;
          if (inside) throw new Error(`throw ${k} inside a prop at (${post.x}, ${post.y})`);
        }
      }
    }
  });

  test("props collide at the heights their shaders draw (PROP_INFO.top)", () => {
    const map = new Sim(MAP).map;
    const kinds = new Map(MAP.props.map((p) => [`${p.x},${p.y}`, p]));
    let checked = 0;
    for (const post of map.posts) {
      const p = kinds.get(`${post.x},${post.y}`)!;
      const top = PROP_INFO[p.kind].top;
      expect(post.top).toBe(top === undefined ? Infinity : top * p.scale);
      checked++;
    }
    expect(checked).toBeGreaterThan(10);
    // Barrels, the well, racks and signs have tops; palms and the floodlight pole stand taller than any throw.
    for (const k of ["barrel", "well", "rack", "sign"] as const) expect(PROP_INFO[k].top).toBeGreaterThan(0.5);
    for (const k of ["palm", "floodlight"] as const) expect(PROP_INFO[k].top).toBeUndefined();
    // The shader and the sun-shadow casters use the same numbers.
    for (const [name, k] of [
      ["BARREL_TOP", "barrel"],
      ["WELL_TOP", "well"],
      ["RACK_TOP", "rack"],
      ["SIGN_TOP", "sign"],
    ] as const) expect(PROP_FS).toContain(`#define ${name} ${PROP_INFO[k].top!.toFixed(3)}`);
    const barrel = MAP.props.find((p) => p.kind === "barrel")!;
    expect(casterFor(barrel, 0)!.top).toBeCloseTo(PROP_INFO.barrel.top! * barrel.scale, 9);
  });
});

describe("fog of war follows the sim's line of sight", () => {
  const cloud = (x: number, y: number, age: number): SmokeCloud => ({ id: 1, x, y, age, duration: 16.25, radius: 3.5, carves: [] });

  test("on Dust Yard, with and without smoke, the eye row's exact ray and lineOfSight from eye height agree but on edges", () => {
    const rng = new Rng(21);
    const map = new Sim(MAP).map;
    const eyes = [
      [24.7, 13.2],
      [28.3, 6.6],
      [24.4, 30.6],
      [4.6, 39.4],
      [54.2, 41.7],
      [31.3, 16.2],
      [40.6, 20.3],
    ];
    let checked = 0;
    let disagree = 0;
    let shadowed = 0;
    for (const [ex, ey] of eyes) {
      for (const clouds of [[], [cloud(ex! + rng.range(-5, 5), ey! + rng.range(-4, 4), 6)], [cloud(ex!, ey!, 1.2)]]) {
        const discs: SmokeDisc[] = clouds.map((c) => ({ x: c.x, y: c.y, ...smokeExtent(c) }));
        for (let k = 0; k < 300; k++) {
          const x = ex! + rng.range(-20, 20);
          const y = ey! + rng.range(-12, 12);
          if (map.isSolid(Math.floor(x), Math.floor(y))) continue;
          const d = Math.hypot(x - ex!, y - ey!);
          if (d < 0.05) continue;
          const z = k % 4 === 0 ? EYE_HEIGHT : 0;
          const row = canSeePoint(map, ex!, ey!, x, y, discs, z);
          const sim = d <= EYE_SIGHT_MAX && lineOfSight(map, clouds, ex!, ey!, x, y, EYE_HEIGHT, z);
          checked++;
          if (sim && !lineOfSight(map, clouds, ex!, ey!, x, y)) shadowed++;
          if (row === sim) continue;
          // A finite-top solid prop (barrel, well, rack, sign) shadows the floor in the sim while the GPU eye row casts tall stems only.
          if (row && !sim && z < EYE_HEIGHT && clearLine(map, ex!, ey!, EYE_HEIGHT, x, y, z, map.stems)) continue;
          disagree++;
          // Only on an edge: within the row's slack of its reach (a ray clipping a block's corner) or of
          // where a low wall's shadow ends, or behind a second low run the row does not keep.
          const r = sightAlong(map, ex!, ey!, (x - ex!) / d, (y - ey!) / d, discs);
          const edge = Math.min(Math.abs(d - r.hard), Math.abs(d - shadowEnd(r, EYE_HEIGHT)));
          expect(edge <= SIGHT_EPS + 0.1 || (row && !sim && r.height > 0 && d > shadowEnd(r, EYE_HEIGHT))).toBe(true);
        }
      }
    }
    expect(checked).toBeGreaterThan(3000);
    // The eye sees over low walls: floor-to-floor sight would have hidden these.
    expect(shadowed).toBeGreaterThan(10);
    expect(disagree / checked).toBeLessThan(0.005);
  });

  test("a cloud the ray only grazes hides nothing, in the row as in the sim", () => {
    const open = { w: 40, h: 40, heightAt: () => 0, isSolid: () => false };
    const c = cloud(20, 20.0, 6);
    const e = smokeExtent(c);
    // A chord of 0.6 m, under SMOKE_SEE_DEPTH (0.75): 2·sqrt(r² − off²) = 0.6.
    const off = Math.sqrt(e.radius * e.radius - 0.09);
    const disc = [{ x: c.x, y: c.y, ...e }];
    expect(lineOfSight(open, [c], 10, 20 + off, 30, 20 + off)).toBe(true);
    expect(canSeePoint(open, 10, 20 + off, 30, 20 + off, disc)).toBe(true);
    // Straight through: both stop 0.75 m in.
    expect(lineOfSight(open, [c], 10, 20, 30, 20)).toBe(false);
    expect(canSeePoint(open, 10, 20, 30, 20, disc)).toBe(false);
    expect(sightReach(open, 10, 20, 1, 0, disc)).toBeCloseTo(20 - e.radius - 10 + 0.75, 6);
  });
});

describe("page URL options", () => {
  test("?manual stills the bots unless ?ai=1; the live page lets them think", () => {
    expect(optionsFromQuery(new URLSearchParams("manual")).settings?.botsAi).toBe(false);
    expect(optionsFromQuery(new URLSearchParams("manual&ai=1")).settings?.botsAi).toBe(true);
    expect(optionsFromQuery(new URLSearchParams("live")).settings?.botsAi).toBe(true);
    expect(optionsFromQuery(new URLSearchParams("live&ai=0")).settings?.botsAi).toBe(false);
  });

  test("?bots=FvE (one count per team: ?bots=2v3v1), ?teams=a,b,c, ?ffa and ?map=<id>", () => {
    expect(optionsFromQuery(new URLSearchParams("bots=2v3")).bots).toEqual([2, 3]);
    expect(optionsFromQuery(new URLSearchParams("bots=0v99")).bots).toEqual([0, 63]);
    expect(optionsFromQuery(new URLSearchParams("bots=2v3v1")).bots).toEqual([2, 3, 1]);
    expect(optionsFromQuery(new URLSearchParams("bots=lots")).bots).toBeUndefined();
    expect(optionsFromQuery(new URLSearchParams("bots=2v")).bots).toBeUndefined();
    expect(optionsFromQuery(new URLSearchParams("teams=raiders,taskforce,test-militia")).teams).toEqual(["raiders", "taskforce", "test-militia"]);
    expect(optionsFromQuery(new URLSearchParams("live")).teams).toBeUndefined();
    expect(optionsFromQuery(new URLSearchParams("ffa")).freeForAll).toBe(true);
    expect(optionsFromQuery(new URLSearchParams("live")).freeForAll).toBeUndefined();
    expect(optionsFromQuery(new URLSearchParams("map=test-yard")).map?.id).toBe("test-yard");
    expect(() => optionsFromQuery(new URLSearchParams("map=nowhere"))).toThrow();
  });

  test("?testdefs: the N-team proofs' third team joins TEAMS only for the page that asks (the shot harness's teams-three)", () => {
    expect(TEAMS.all.map((t) => t.id)).toEqual(["raiders", "taskforce", "everyone", "thieves", "guards", "survivors", "hollow"]);
    registerTestDefs(new URLSearchParams("teams=raiders,taskforce,test-militia&bots=1v2v2"));
    expect(TEAMS.has("test-militia")).toBe(false);
    registerTestDefs(new URLSearchParams("testdefs=1&teams=raiders,taskforce,test-militia&bots=1v2v2"));
    const militia = TEAMS.find("test-militia");
    // Out again at once: this file is not that page.
    if (militia) TEAMS.remove(militia.id);
    expect(militia).toMatchObject({ name: "Militia", spawns: 2, skins: 4 });
    expect(TEAMS.has("test-militia")).toBe(false);
  });
});
