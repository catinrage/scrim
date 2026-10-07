/**
 * The projectile framework's registries (foundation P4.1, sim/projectiles/):
 * today's three grenades as PROJECTILES definitions with every number the
 * grenade code had; MOTIONS and PAYLOADS resolve every definition; and a
 * projectile that exists only as data (test-only ids) flies its own bounce
 * numbers, burns its own fuse and sets off its own payload — thrown by an
 * item that is only data, the throw solved and predicted with its physics.
 * The golden master (tests/golden/) holds the three grenades to the old code.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { AREAS, CONTENT_REGISTRIES, ITEMS, PROJECTILES, STATUSES } from "../src/sim/content";
import { changeTile } from "../src/sim/damage/tiles";
import { deafness } from "../src/sim/damage/status";
import type { ItemDef } from "../src/sim/items/types";
import { SOLID, SOLID_HEIGHT, WALL } from "../src/sim/map-types";
import { blastDamageAt } from "../src/sim/projectiles/blast";
import { MOTIONS } from "../src/sim/projectiles/motions";
import { bounceOf, DUD_BOUNCE, stepGrenadeBody } from "../src/sim/projectiles/motion-bounce";
import { setOff } from "../src/sim/projectiles/payloads";
import { throwArc, throwTicks } from "../src/sim/projectiles/throw";
import type { ProjectileDef } from "../src/sim/projectiles/types";
import { Sim } from "../src/sim/sim";
import { SOLDIER_RADIUS, TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, hold, of, runTicks } from "./sim-fixtures";
import { body, FIELD, HE_BODY, PHYS_MAP } from "./sim-yards";
import { addGrenade, grenades } from "./world-fixtures";
import { shipped, withTestDefs } from "./test-defs";
import { onAim, onReach } from "./grid-fixtures";

/** A bouncier, bigger ball on a short fuse that does nothing when it goes off. */
const BOUNCER: ProjectileDef = {
  id: "test-p41-bouncer",
  motion: "bounce",
  radius: 0.1,
  gravity: 9.8,
  drag: 0,
  bounce: { substeps: 4, wallRestitution: 0.8, wallFriction: 0.05, floorRestitution: 0.6, floorFriction: 0.2, rollSpeed: 0.6, quietImpact: 0.2 },
  fuse: 1.2,
  trigger: "fuse",
  hitsBodies: false,
  tumble: 10,
  payload: { kind: "none" },
};

/** A small blast with no bang, no push and no carve, that takes tiles whole: on a 0.5 s fuse. */
const POPPER: ProjectileDef = {
  id: "test-p41-popper",
  motion: "bounce",
  radius: 0.05,
  gravity: 9.8,
  drag: 0,
  fuse: 0.5,
  trigger: "fuse",
  hitsBodies: false,
  tumble: 8,
  payload: { kind: "blast", damage: 40, radius: 2, lift: 0.2, bodyZ: 1, penetration: 0, push: false, carve: false, tiles: 1 },
};

/** A grenade that is only data: it throws the bouncer. */
const BOUNCER_NADE: ItemDef = {
  id: "test-p41-nade",
  name: "Test bouncer",
  category: "grenade",
  tags: ["grenade"],
  weight: 0.4,
  runSpeed: 4.9,
  drawTime: 0.45,
  stack: 1,
  droppable: false,
  aim: "floor",
  fire: { kind: "throw", projectile: BOUNCER.id, pin: 0.2, swing: 0.35, redraw: 0.6 },
};

withTestDefs(PROJECTILES, BOUNCER, POPPER);
withTestDefs(ITEMS, BOUNCER_NADE);

/** Today's grenades: the content's first three projectiles (the launchers' rockets and rounds come after them), the tests' and the portal gun's bolts left out (tests/sim-portals.test.ts). */
const today = (): readonly ProjectileDef[] => PROJECTILES.all.filter((d) => !d.id.startsWith("test-") && d.payload.kind !== "portal").slice(0, 3);

describe("today's grenades as projectile definitions", () => {
  test("three, in the belt's order, with the grenade code's numbers", () => {
    expect(today().map((d) => d.id)).toEqual(["he", "flash", "smoke"]);
    const bounce = { substeps: 4, wallRestitution: 0.5, wallFriction: 0.15, floorRestitution: 0.35, floorFriction: 0.45, rollSpeed: 1, quietImpact: 0.4 };
    for (const d of today()) expect(d).toMatchObject({ motion: "bounce", radius: 0.06, gravity: 9.8, drag: 0, bounce, hitsBodies: false, tumble: 16 });
    expect(today().map((d) => [d.id, d.fuse, d.trigger])).toEqual([
      ["he", 1.6, "fuse"],
      ["flash", 1.4, "fuse"],
      ["smoke", 1.5, "rest-or-fuse"],
    ]);
    expect(PROJECTILES.get("he").payload).toEqual({
      kind: "blast",
      damage: 95,
      radius: 4.5,
      lift: 0.2,
      bodyZ: 1,
      penetration: 0.5,
      push: true,
      carve: true,
      // (Buildings, batch 3: what is built of tiles — sandbags, a wall — takes a grenade; the map's own walls are unbreakable.)
      tiles: 1,
      bang: { near: 3, far: 14, throughWall: 0.5, min: 0.05, z: 1 },
    });
    expect(PROJECTILES.get("flash").payload).toEqual({
      kind: "flashbang",
      lift: 0.2,
      light: { near: 3, far: 18, reflectOpen: 0.42, reflectIn: 0.85, reflectNear: 1.5, reflectFar: 14, holdMax: 3, min: 0.03 },
      enclose: { rays: 16, near: 2, reach: 6, z: 1, from: 0.2, full: 0.9 },
      bang: { near: 2, far: 16, throughWall: 0.5, dazeFrom: 0.4, min: 0.05, z: 1 },
    });
    expect(PROJECTILES.get("smoke").payload).toEqual({ kind: "area", area: "smoke" });
  });

  test("a content registry: hashed with the rest, its definitions frozen", () => {
    expect(CONTENT_REGISTRIES.map((r) => r.what)).toContain("projectile");
    // Appended after the teams (foundation P4); the areas came after it (P5).
    expect(CONTENT_REGISTRIES.indexOf(PROJECTILES)).toBe(CONTENT_REGISTRIES.findIndex((r) => r.what === "team") + 1);
    for (const d of today()) {
      expect(Object.isFrozen(d)).toBe(true);
      expect(Object.isFrozen(d.payload)).toBe(true);
    }
  });

  test("every definition resolves: a motion moves it, a payload handles it, its area exists", () => {
    for (const d of shipped(PROJECTILES.all)) {
      expect({ id: d.id, motion: MOTIONS[d.motion] !== undefined }).toEqual({ id: d.id, motion: true });
      expect(["blast", "flashbang", "area", "none", "portal", "stun", "burst", "noise", "teleport", "swap", "decoy", "mark"]).toContain(d.payload.kind);
      if (d.payload.kind === "area") expect({ id: d.id, area: AREAS.has(d.payload.area) }).toEqual({ id: d.id, area: true });
      // A burst (the freeze grenade's): its status and the area it leaves exist.
      if (d.payload.kind === "burst") expect({ id: d.id, status: STATUSES.has(d.payload.status), area: d.payload.area === undefined || AREAS.has(d.payload.area) }).toEqual({ id: d.id, status: true, area: true });
      expect(Number.isFinite(d.fuse) && (d.fuse >= 0 || d.fuse === -1)).toBe(true);
      expect(d.radius > 0 && d.gravity >= 0 && d.drag >= 0).toBe(true);
    }
  });

  test("the throw's items name them", () => {
    for (const id of ["he", "flash", "smoke"]) {
      const fire = ITEMS.get(id).fire;
      expect(fire?.kind === "throw" ? fire.projectile : null).toBe(id);
    }
  });
});

describe("the bounce motion reads its projectile's numbers", () => {
  test("a bouncier ball keeps more of its speed off a wall than a grenade", () => {
    const grenade = body({ x: 14.5, y: 6.5, z: 1, vx: 10, vy: 0 });
    const ball = body({ x: 14.5, y: 6.5, z: 1, vx: 10, vy: 0 });
    for (let i = 0; i < 16; i++) {
      stepGrenadeBody(PHYS_MAP, grenade, HE_BODY);
      stepGrenadeBody(PHYS_MAP, ball, bounceOf(BOUNCER));
    }
    // Both bounced back off the tall wall at x 16: the grenade at half its speed, the ball at 0.8, stopping short of the face by its radius.
    expect(grenade.vx).toBeCloseTo(-5, 6);
    expect(ball.vx).toBeCloseTo(-8, 6);
  });

  test("a definition with no bounce numbers tumbles as a dud (DUD_BOUNCE)", () => {
    expect(bounceOf(POPPER)).toMatchObject({ radius: 0.05, gravity: 9.8, bounce: DUD_BOUNCE });
    expect(bounceOf(POPPER)).toBe(bounceOf(POPPER));
    expect(bounceOf(BOUNCER)).toBe(BOUNCER as unknown as ReturnType<typeof bounceOf>);
  });
});

describe("a projectile that is only data", () => {
  test("burns its own fuse and goes off with its own payload: none leaves nothing but its end", () => {
    const sim = new Sim(FIELD, { seed: 3 });
    const p = addGrenade(sim, BOUNCER.id, 20.5, 20.5, { fuse: BOUNCER.fuse, resting: true });
    const log = runTicks(sim, Math.round(BOUNCER.fuse / TICK_DT) + 1);
    expect(of(log, "entityEnd")).toEqual([expect.objectContaining({ entityId: p.id, kind: "projectile", reason: "went-off" })]);
    expect(of(log, "explode").length + of(log, "flash").length + of(log, "smoke").length).toBe(0);
    expect(grenades(sim)).toHaveLength(0);
  });

  test("its blast: its own damage and reach, no bang, nothing shoved, credited to its owner", () => {
    const sim = new Sim(FIELD, { seed: 3, rules: { friendlyFire: true } });
    const owner = addAt(sim, 10.5, 20.5);
    const near = addAt(sim, 21.5, 20.5, { team: 1 });
    const far = addAt(sim, 24.5, 20.5, { team: 1 });
    const loose = addGrenade(sim, "he", 20.5, 21.5, { fuse: 10, resting: true });
    const p = addGrenade(sim, POPPER.id, 20.5, 20.5, { fuse: 0, resting: true, owner: owner.id, team: owner.team, item: "test-p41-launcher" });
    const log = runTicks(sim, 1);
    expect(of(log, "explode")).toEqual([expect.objectContaining({ grenadeId: p.id, ownerId: owner.id, radius: 2, item: "test-p41-launcher" })]);
    const hits = of(log, "hit");
    expect(hits).toEqual([expect.objectContaining({ targetId: near.id, attackerId: owner.id, damage: blastDamageAt(POPPER.payload as never, 1 - SOLDIER_RADIUS) })]);
    expect(near.hp).toBe(100 - hits[0]!.damage);
    expect(far.hp).toBe(100);
    expect(deafness(near)).toBe(0);
    expect(of(log, "push")).toHaveLength(0);
    expect(loose.vx).toBe(0);
  });

  test("its blast takes a breakable wall it reaches, not one behind it", () => {
    const sim = new Sim(FIELD, { seed: 3 });
    const wall = (tx: number, ty: number) => changeTile(sim, tx, ty, { hp: 100, solid: SOLID.Wall, height: SOLID_HEIGHT[SOLID.Wall]!, wall: WALL.plaster, flags: 0 });
    // A wall tile 1 m east of the blast, and one right behind it (shielded).
    wall(22, 20);
    wall(23, 20);
    const log: { type: string }[] = [];
    const off = sim.events.on("tile", (e) => log.push({ type: "tile", ...e }));
    setOff(sim, { id: 1, owner: -1, team: -1, item: "test-p41-launcher", x: 21, y: 20.5, z: 0 }, POPPER.payload);
    off();
    expect(log).toEqual([expect.objectContaining({ tx: 22, ty: 20, hp: 100 - blastDamageAt(POPPER.payload as never, 1), broke: false })]);
  });

  test("an item that is only data throws it: solved and predicted with its own physics and fuse", () => {
    const sim = new Sim(FIELD, { seed: 3, rules: { infiniteAmmo: true } });
    const s = addAt(sim, 10.5, 20.5);
    arm(sim, s, BOUNCER_NADE.id);
    const aim = { aimAngle: 0.3, aimDist: 9 };
    // (The throw the sim makes of the command: its aim and reach on their grids — sim/command.ts.)
    const arc = throwArc(sim.map, { x: s.x, y: s.y, aim: onAim(aim.aimAngle), aimDist: onReach(aim.aimDist) }, BOUNCER.id);
    expect(arc.points.length - 1).toBeLessThanOrEqual(throwTicks(BOUNCER));
    const log = [...hold(sim, s.id, cmd({ ...aim, buttons: BUTTON.Fire }), 0.3), ...runTicks(sim, 1, () => new Map([[s.id, cmd(aim)]]))];
    const thrown = of(log, "throw")[0]!;
    expect(thrown).toMatchObject({ soldierId: s.id, kind: BOUNCER_NADE.id });
    // It flew its first tick as it left the hand (the projectile phase comes after the soldiers'), its fuse burning.
    expect(grenades(sim)[0]).toMatchObject({ def: BOUNCER.id, item: BOUNCER_NADE.id, fuse: BOUNCER.fuse - TICK_DT });
    // Tick for tick where the arc said, until it rests or goes off (on open sand, 9 m out).
    for (let i = 1; i < arc.points.length; i++) {
      const now = grenades(sim)[0];
      if (!now) break;
      expect(now.x).toBeCloseTo(arc.points[i]!.x, 9);
      expect(now.y).toBeCloseTo(arc.points[i]!.y, 9);
      expect(now.z).toBeCloseTo(arc.points[i]!.z, 9);
      runTicks(sim, 1);
    }
    expect(Math.hypot(arc.end.x - s.x, arc.end.y - s.y)).toBeCloseTo(9, 0);
  });
});
