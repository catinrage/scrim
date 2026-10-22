/**
 * A teleport through a linked pair (the portal gun), as the sim keeps it and
 * the client shows it, through the one signal — the sim's `transit` (the
 * entity, the entry, the exit, the turn):
 *
 * - a rocket keeps its arming, the distance it flew and its motor through a
 *   pass, and goes off where it strikes out of the other end;
 * - its smoke trail ends at the face it went into and starts at the other:
 *   no puff is strung across the ground between the two ends;
 * - a round's tracers are its legs (to the face it went into, out of the
 *   other), and what it strikes waits for the way it flew (client/tracer.ts);
 * - the interpolation snaps (no glide between the ends) and a soldier's rig
 *   is carried through, stride and all, not stretched or stood square.
 */
import { describe, expect, test } from "bun:test";
import { Emitter } from "../src/core/events";
import { Interpolator } from "../src/client/interpolate";
import { LIT_KIND, type TracerSpec } from "../src/client/particles";
import { carryGait, createGait, stepGait, type GaitInput } from "../src/client/rig/gait";
import { BODY } from "../src/client/rig/body";
import { SoldierRig } from "../src/client/rig/rig";
import { TRACER_SPEED, TracerClock } from "../src/client/tracer";
import { BUTTON } from "../src/sim/command";
import type { SimEventMap } from "../src/sim/events";
import { launchProjectile } from "../src/sim/projectiles/launch";
import { Sim } from "../src/sim/sim";
import { headlessGame } from "./game-fixtures";
import { PORTAL_YARD, PORTAL_YARD_DEF, ticks, yardPair } from "./portal-fixtures";
import { ROCKET, RPG, useProjectileFixtures } from "./projectile-fixtures";
import { arm, of, runTicks } from "./sim-fixtures";

useProjectileFixtures();

const N = -Math.PI / 2;

/** The distance from (x, y) to the segment (ax, ay)–(bx, by). */
function toSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
}

describe("a rocket through a pair (the sim)", () => {
  test("it keeps its arming, the distance it flew and its motor, and goes off where it strikes out of the other end", () => {
    const sim = new Sim(PORTAL_YARD, { seed: 3, rules: { botsAi: false } });
    yardPair(sim, 9);
    // 3.5 m short of blue (W1's south face, the line y 5), northward: the test rocket arms at 5 m and burns 0.8 s.
    const p = launchProjectile(sim, { def: ROCKET.id, item: RPG.id, owner: 9, team: 0, x: 8, y: 8.5, z: 1.2, vx: 0, vy: -40, vz: 0, angle: N, soldierId: 9 })!;
    let pass: SimEventMap["transit"] | undefined;
    for (let i = 0; i < ticks(0.5) && !pass; i++) pass = of(runTicks(sim, 1), "transit")[0];
    expect(pass).toMatchObject({ id: p.id, what: "projectile" });
    // Not armed yet at the face: the metres flown go on counting out of orange.
    const speed0 = Math.hypot(p.vx, p.vy, p.vz);
    expect(p.dudAt).toBe(-1);
    runTicks(sim, 3);
    const way = Math.hypot(pass!.x - 8, pass!.y - 8.5) + Math.hypot(p.x - pass!.x2, p.y - pass!.y2);
    expect(p.travelled).toBeGreaterThan(5);
    expect(Math.abs(p.travelled - way)).toBeLessThan(way * 0.02);
    expect(p.armed).toBe(true);
    // Its motor pushes on along the new heading: west out of orange, faster.
    expect(p.vx).toBeLessThan(0);
    expect(Math.abs(p.vy)).toBeLessThan(Math.abs(p.vx) * 0.05);
    expect(Math.hypot(p.vx, p.vy, p.vz)).toBeGreaterThan(speed0);
    // Armed, it goes off where it strikes out west (the crate by the west wall), no dud.
    const log = runTicks(sim, ticks(1));
    const blast = of(log, "explode").find((e) => e.grenadeId === p.id);
    expect(blast).toBeDefined();
    expect(blast!.x).toBeLessThan(pass!.x2 - 5);
  });
});

/** The portal yard in a headless game, the local player's pair open: blue on W1's south face, orange on W2's west face. */
function yardGame() {
  const h = headlessGame({ map: PORTAL_YARD_DEF, bots: [0, 0], settings: { botsAi: false, fogOfWar: false } });
  // (The pair is opened by hand: in the sim that is stepped, the server's.)
  const me = h.game.authority.soldier(h.game.localId)!;
  yardPair(h.game.authority, me.id);
  return { ...h, me };
}

describe("a rocket's smoke through a pair (the client)", () => {
  test("the trail ends at the face it went into and starts at the other: none of it strung between the two ends", () => {
    const { game, me } = yardGame();
    game.teleport(2.5, 17.5);
    game.cameraOverride = { x: 15, y: 10, viewHeight: 24 };
    game.advance(1 / 60);
    const p = launchProjectile(game.authority, { def: ROCKET.id, item: RPG.id, owner: me.id, team: me.team, x: 8, y: 12, z: 1.2, vx: 0, vy: -40, vz: 0, angle: N, soldierId: me.id })!;
    let pass: SimEventMap["transit"] | undefined;
    const off = game.sim.events.on("transit", (e) => (pass = e));
    for (let i = 0; i < 40 && !pass; i++) game.advance(1 / 60);
    off();
    expect(pass).toBeDefined();
    // On a few frames out of orange, still flying (before it strikes anything and its blast smokes too).
    for (let i = 0; i < 8; i++) game.advance(1 / 60);
    expect(game.sim.world.get(p.id)).toBeDefined();
    const b = game.lit.batch();
    const puffs: { x: number; y: number }[] = [];
    for (let i = 0; i < b.count; i++) if (Math.floor(b.data[i * 12 + 11]! + 0.001) === LIT_KIND.Smoke) puffs.push({ x: b.data[i * 12]!, y: b.data[i * 12 + 1]! });
    expect(puffs.length).toBeGreaterThan(8);
    // Each puff lies on the way in (launch to blue) or the way out (orange, westward along y 11).
    for (const q of puffs) {
      const inLeg = toSegment(q.x, q.y, 8, 12, pass!.x, pass!.y);
      const outLeg = toSegment(q.x, q.y, pass!.x2, pass!.y2, 0, pass!.y2);
      expect(Math.min(inLeg, outLeg)).toBeLessThan(0.8);
    }
    // Some on each side.
    expect(puffs.some((q) => toSegment(q.x, q.y, 8, 12, pass!.x, pass!.y) < 0.8)).toBe(true);
    expect(puffs.some((q) => toSegment(q.x, q.y, pass!.x2, pass!.y2, 0, pass!.y2) < 0.8)).toBe(true);
  });
});

describe("a round through a pair (the client)", () => {
  test("its tracers are its legs: to the face it went into, and out of the other", () => {
    const { game, me } = yardGame();
    arm(game.authority, me, "carbine");
    game.teleport(8, 9);
    game.aimOverride = { x: 8, y: 2 };
    game.advance(0.3);
    const drawn: TracerSpec[] = [];
    const spawn = game.lit.spawnTracer.bind(game.lit);
    game.lit.spawnTracer = (t: TracerSpec) => {
      if (t.kind === LIT_KIND.Tracer) drawn.push({ ...t });
      spawn(t);
    };
    game.forced = { buttons: BUTTON.Fire };
    game.advance(1 / 64);
    game.forced = null;
    for (let i = 0; i < 6; i++) game.advance(1 / 60);
    expect(drawn.length).toBeGreaterThanOrEqual(2);
    // The first leg ends on blue's face; the next starts on orange's and flies west. None crosses between them.
    const first = drawn[0]!;
    expect(first.y1).toBeCloseTo(5, 1);
    expect(Math.abs(first.x1 - 8)).toBeLessThan(0.3);
    const second = drawn[1]!;
    expect(second.x0).toBeCloseTo(24, 1);
    expect(second.x1).toBeLessThan(second.x0);
    expect(Math.abs(second.y0 - 11)).toBeLessThan(0.3);
    for (const t of drawn) expect(Math.min(Math.hypot(t.x1 - t.x0, t.y1 - t.y0), 30)).toBeLessThan(25);
  });

  test("what a leg out of a portal strikes waits for the way the round flew, not the straight line from the muzzle", () => {
    const ev = new Emitter<SimEventMap>();
    const clock = new TracerClock();
    clock.follow(ev);
    const base = { soldierId: 1, weapon: "carbine", z: 1.2, tracer: false, end: "wall" as const };
    ev.emit("shot", { soldierId: 1, weapon: "carbine", x: 0, y: 0, z: 1.2, angle: 0, burst: 0 } as SimEventMap["shot"]);
    ev.emit("bullet", { ...base, x0: 0, y0: 0, x1: 10, y1: 0, portal: 5 });
    ev.emit("bullet", { ...base, x0: 40, y0: 40, x1: 40, y1: 50, from: 6, after: 10 });
    // 10 m to the portal, then 6 m out of the other end.
    expect(clock.delay(1, "carbine", 40, 46)).toBeCloseTo(16 / TRACER_SPEED, 9);
    // A new shot flies from the muzzle again.
    ev.emit("shot", { soldierId: 1, weapon: "carbine", x: 0, y: 0, z: 1.2, angle: 0, burst: 1 } as SimEventMap["shot"]);
    expect(clock.delay(1, "carbine", 3, 4)).toBeCloseTo(5 / TRACER_SPEED, 9);
  });
});

describe("drawn between ticks", () => {
  test("the interpolation snaps through a portal: no glide between the two ends", () => {
    const ev = new Emitter<SimEventMap>();
    const interp = new Interpolator();
    interp.follow(ev);
    const state = { soldiers: [{ id: 3, x: 10, y: 10, crouch: 0, aim: 0 }], entities: [] } as never;
    interp.capture(state);
    const pose = { x: 0, y: 0, z: 0, angle: 0 };
    interp.pose(3, 30, 20, 0, 0, 0.5, pose);
    expect(pose.x).toBeCloseTo(20, 9);
    ev.emit("transit", { id: 3, what: "soldier", from: 1, to: 2, x: 10, y: 10, z: 0, x2: 30, y2: 20, z2: 0, turn: Math.PI / 2 });
    interp.pose(3, 30, 20, 0, 0, 0.5, pose);
    expect([pose.x, pose.y]).toEqual([30, 20]);
  });

  test("a gait carried through: every boot moved by the jump and turned", () => {
    const g = createGait(0, 0, 0, BODY.feetSquare);
    const inp: GaitInput = { x: 0, y: 0, vx: 3, vy: 0, hipYaw: 0, rest: BODY.feetSquare, dt: 1 / 60, stride: 1 };
    for (let i = 0; i < 20; i++) {
      inp.x += 3 / 60;
      stepGait(g, inp);
    }
    const before = g.feet.map((f) => ({ ...f }));
    const steps = g.steps;
    // A quarter turn about the body at (1, 0), out at (50, 50).
    carryGait(g, (x, y, out) => {
      out.x = 50 - (y - 0);
      out.y = 50 + (x - 1);
    }, Math.PI / 2);
    for (let k = 0; k < 2; k++) {
      const a = before[k]!;
      const f = g.feet[k]!;
      expect(f.x).toBeCloseTo(50 - a.y, 9);
      expect(f.y).toBeCloseTo(50 + a.x - 1, 9);
      expect(f.yaw).toBeCloseTo(a.yaw + Math.PI / 2, 9);
      expect(f.t).toBe(a.t);
    }
    expect(g.steps).toBe(steps);
  });

  test("a soldier's rig through a portal: carried out of the other end, its feet under it, not stood square", () => {
    const rig = new SoldierRig(1, 0, 0, 0);
    const inp = { x: 0, y: 0, aim: 0, aimX: 5, aimY: 0, inHand: null, grenadeHold: 0, time: 0, dt: 1 / 60 };
    for (let i = 0; i < 40; i++) {
      inp.x += 4 / 60;
      inp.aimX = inp.x + 5;
      inp.time += 1 / 60;
      rig.update(inp);
    }
    // Out of a portal 40 m away, turned a quarter: walking on north (−y) from (40, 40).
    rig.onTransit(inp.x, 0, 40, 40, -Math.PI / 2);
    inp.x = 40;
    inp.y = 40 - 4 / 60;
    inp.aim = -Math.PI / 2;
    inp.aimX = 40;
    inp.aimY = inp.y - 5;
    inp.time += 1 / 60;
    const pose = rig.update(inp);
    for (const a of [pose.ankleL, pose.ankleR]) expect(Math.hypot(a.x - 40, a.y - inp.y)).toBeLessThan(1);
    // In stride still: the boots apart along the way it walks now, north — a snap stands them square, side by side.
    expect(Math.abs(pose.ankleL.y - pose.ankleR.y)).toBeGreaterThan(0.1);
  });
});
