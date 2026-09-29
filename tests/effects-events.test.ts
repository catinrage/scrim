/**
 * Sim event → effect (effects track): what each event leaves on screen —
 * particles by kind, flash lights and their life, kicks and shakes, decals,
 * screen warps and post layers — driven through a real Sim and the effects
 * system, headless.
 */
import { describe, expect, test } from "bun:test";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { muzzleAnchor } from "../src/client/rig/anchors";
import { FALLEN } from "../src/client/rig/death";
import { DRAW_SCALE } from "../src/client/rig/space";
import { DAY_LIGHT, DAY_REACH, FLASH_LIFE, TRACER_SPEED } from "../src/client/systems/effects-guns";
import { POOL, onFloor } from "../src/client/blood-pool";
import { POOL_ALONG } from "../src/client/systems/effects-pools";
import { DRIED, DRY_STEPS } from "../src/client/systems/effects-wall-blood";
import { FACE_SIDE } from "../src/render/face-layout";
import { LIGHT_FALLOFF } from "../src/render/frame-uniforms";

/** The flash light's share of its power by day before the fix round. */
const DAY_LIGHT_BEFORE = 0.22;
import { DECAL_KIND } from "../src/render/decals";
import type { DecalStamp } from "../src/render/frame";
import { BUTTON, type Command } from "../src/sim/command";
import { AIM_HEIGHT, TICK_DT } from "../src/sim/types";
import { harness, kinds, type Harness } from "./effects-fixtures";
import { addGrenade, dummies } from "./world-fixtures";
import { setBlind } from "./damage-fixtures";

const fire = (h: Harness, aim: number): Map<number, Command> =>
  new Map<number, Command>([[h.ctx.localId, { moveX: 0, moveY: 0, aimAngle: aim, aimDist: 5, buttons: BUTTON.Fire, slot: -1 }]]);

/** Step the sim holding Fire until the first shot. */
function shootOnce(h: Harness, aim = 0): void {
  const me = h.ctx.sim.soldier(h.ctx.localId)!;
  me.aim = aim;
  const before = me.shotCount;
  for (let i = 0; i < 128 && me.shotCount === before; i++) h.step(fire(h, aim));
}

/** Every decal stamp handed to frames over `seconds`. */
function stampsOver(h: Harness, seconds: number, dt = 1 / 30): DecalStamp[] {
  const out: DecalStamp[] = [];
  for (let t = 0; t < seconds; t += dt) {
    h.tick(dt);
    out.push(...h.build().decals);
  }
  return out;
}

describe("gunfire", () => {
  test("a shot: a star flash, a warm shadow-casting light that lasts ~60 ms, smoke, brass, a tracer, a kick", () => {
    const h = harness();
    shootOnce(h);
    const glow = kinds(h.ctx.glow);
    const lit = kinds(h.ctx.lit);
    expect(glow.get(GLOW_KIND.Star)).toBe(1);
    expect(glow.get(GLOW_KIND.Tracer)).toBe(1);
    expect(lit.get(LIT_KIND.Casing)).toBe(1);
    expect(lit.get(LIT_KIND.Puff) ?? 0).toBeGreaterThan(0);
    const view = h.build();
    const flash = view.lights.find((l) => l.shadowRow >= 0 && l.color[0] > l.color[2] * 2);
    expect(flash).toBeDefined();
    expect(h.ctx.camera.kicks.length).toBe(1);
    // The flash is gone after its short life.
    for (let t = 0; t < FLASH_LIFE + 0.03; t += 1 / 60) h.tick();
    expect(h.build().lights.filter((l) => l.shadowRow >= 0 && l.z > 1 && l.z < 1.3)).toHaveLength(0);
  });

  test("by day the flash light washes further and flatter (its shadows show against the sun); at night it fades like any light", () => {
    // Regression (PLAN §8.1): at golden hour the flash added under 1/255 to the sunlit sand where the
    // palm's shadow falls, so no shadow showed.
    const flashLight = (h: Harness) => h.build().lights.find((l) => l.shadowRow >= 0 && l.color[0] > l.color[2] * 2)!;
    const day = harness();
    day.ctx.settings.timeOfDay = 18;
    day.tick();
    shootOnce(day);
    const d = flashLight(day);
    const night = harness();
    night.ctx.settings.timeOfDay = 0;
    night.tick();
    shootOnce(night);
    const n = flashLight(night);
    expect(d.falloff!).toBeLessThan(LIGHT_FALLOFF / 4);
    expect(n.falloff!).toBeCloseTo(LIGHT_FALLOFF, 3);
    // Reaching the far side of a palm 4 m away: the day flash lands at least 3× what it used to there.
    const fall = (r: number, reach: number, k: number) => {
      const dist = Math.hypot(r, 1.2);
      const u = dist / reach;
      return ((1 - u * u) ** 2 / (1 + k * dist * dist)) * (1.2 / dist);
    };
    const now = d.color[0] * fall(4, d.radius, d.falloff!);
    const before = (d.color[0] * (DAY_LIGHT_BEFORE / DAY_LIGHT)) * fall(4, d.radius / (1 + DAY_REACH), LIGHT_FALLOFF);
    expect(now / before).toBeGreaterThan(3);
    // Not blown out: at the shooter's feet the day flash is no brighter than the same flash at night.
    const feet = d.color[0] * fall(0.8, d.radius, d.falloff!);
    const feetNight = n.color[0] * fall(0.8, n.radius, n.falloff!);
    expect(feet).toBeLessThan(feetNight);
  });

  test("the casing flies to the shooter's right and comes to rest on the floor", () => {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    shootOnce(h, 0); // aiming +x: right is +y (y down)
    for (let t = 0; t < 4; t += 1 / 60) h.tick();
    let casing = null;
    for (let i = 0; i < h.ctx.lit.count; i++) if (h.ctx.lit.peek(i)!.kind === LIT_KIND.Casing) casing = h.ctx.lit.peek(i)!;
    expect(casing).not.toBeNull();
    expect(casing!.y).toBeGreaterThan(me.y + 0.3);
    expect(casing!.z).toBe(0);
    expect(casing!.resting).toBe(true);
  });

  test("a tracer leaves the drawn muzzle and stops where the bullet struck, at the height it struck", () => {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const impacts: { x: number; y: number; z: number }[] = [];
    h.ctx.sim.events.on("impact", (e) => impacts.push({ x: e.x, y: e.y, z: e.z }));
    // Over the low wall south-west of the spawn (bullets fly level at chest height, over low solids)
    // into the arcade's wall beyond it, below the drawn muzzle.
    const aim = Math.atan2(13.5 - me.y, 13 - me.x);
    shootOnce(h, aim);
    const hit = impacts[0]!;
    expect(hit.y).toBeGreaterThan(14);
    expect(hit.z).toBeCloseTo(AIM_HEIGHT, 6);
    const m = muzzleAnchor(me, "carbine", aim);
    let core = -1;
    for (let i = 0; i < h.ctx.lit.count; i++) if (h.ctx.lit.peek(i)!.kind === LIT_KIND.Tracer) core = i;
    const start = h.ctx.lit.peek(core)!;
    expect(Math.hypot(start.x - m.x, start.y - m.y)).toBeLessThan(0.02);
    expect(start.z).toBeCloseTo(m.z, 5);
    // Just after the head arrives, while the tail is still coming in: the head waits at the impact
    // (the step that fired it has already flown it one tick).
    h.tick(Math.hypot(hit.x - m.x, hit.y - m.y) / TRACER_SPEED - TICK_DT + 0.002);
    const b = h.ctx.lit.batch().data;
    let head = -1;
    for (let i = 0; i < h.ctx.lit.count; i++) if (h.ctx.lit.peek(i)!.kind === LIT_KIND.Tracer) head = i;
    expect(head).toBeGreaterThanOrEqual(0);
    expect(Math.hypot(b[head * 12]! - hit.x, b[head * 12 + 1]! - hit.y)).toBeLessThan(0.02);
    expect(b[head * 12 + 2]!).toBeCloseTo(hit.z, 4);
    expect(b[head * 12 + 10]!).toBeGreaterThan(0.5); // the tail behind it
  });

  test("what a bullet strikes shows when its tracer gets there, not before", () => {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const impacts: { x: number; y: number }[] = [];
    h.ctx.sim.events.on("impact", (e) => impacts.push({ x: e.x, y: e.y }));
    shootOnce(h, Math.atan2(13.5 - me.y, 13 - me.x));
    // The hole it leaves in the wall's face (the face decal layer).
    const marks = () => (DEBUG_EXT.effects!.stats!() as { wallMarks: number }).wallMarks;
    expect(marks()).toBe(0);
    const m = muzzleAnchor(me, "carbine", me.aim);
    const flight = Math.hypot(impacts[0]!.x - m.x, impacts[0]!.y - m.y) / TRACER_SPEED;
    // Longer than the tick that fired it (which the harness has already played).
    expect(flight).toBeGreaterThan(TICK_DT * 1.5);
    h.tick(flight - TICK_DT - 0.003);
    expect(marks()).toBe(0);
    h.tick(0.006);
    expect(marks()).toBe(1);
  });

  test("a round that whizzes past the local player makes it flinch and draws its tracer bright", () => {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    h.emit("whizz", { soldierId: me.id, shooterId: 99, x: me.x, y: me.y - 0.4, distance: 0.4 });
    expect(h.ctx.camera.kicks.length).toBe(1);
    expect(h.ctx.camera.shakes.length).toBe(1);
    h.emit("bullet", { soldierId: 99, weapon: "carbine", x0: me.x - 10, y0: me.y - 0.4, x1: me.x + 10, y1: me.y - 0.4, z: 1.2, tracer: false, end: "range" });
    h.emit("bullet", { soldierId: 98, weapon: "carbine", x0: me.x - 10, y0: me.y + 3, x1: me.x + 10, y1: me.y + 3, z: 1.2, tracer: false, end: "range" });
    // The round that passed: a hotter, wider core (lit) and a brighter, wider halo (glow) than an ordinary one.
    const core = h.ctx.lit.batch().data;
    const halo = h.ctx.glow.batch().data;
    expect(core[4]!).toBeGreaterThan(core[12 + 4]! * 1.1);
    expect(core[3]!).toBeGreaterThan(core[12 + 3]! * 1.2);
    expect(halo[4]!).toBeGreaterThan(halo[12 + 4]! * 1.4);
    expect(halo[3]!).toBeGreaterThan(halo[12 + 3]! * 1.2);
  });

  test("a reload drops the magazine, which lands and stays", () => {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    h.emit("reload", { soldierId: me.id, weapon: "carbine", stage: "magOut" });
    expect(kinds(h.ctx.lit).get(LIT_KIND.Brick)).toBe(1);
    for (let t = 0; t < 5; t += 1 / 60) h.tick();
    expect(kinds(h.ctx.lit).get(LIT_KIND.Brick)).toBe(1);
  });
});

describe("impacts, bodies and feet", () => {
  test("a wall hit: sparks off stone, dust, chips that bounce, a hole in the face", () => {
    const h = harness();
    h.emit("impact", { soldierId: h.ctx.localId, weapon: "carbine", x: 27, y: 4.5, z: 1.2, nx: -1, ny: 0, nz: 0, surface: "stone", ricochet: false });
    const glow = kinds(h.ctx.glow);
    const lit = kinds(h.ctx.lit);
    expect(glow.get(GLOW_KIND.Spark) ?? 0).toBeGreaterThan(2);
    expect(lit.get(LIT_KIND.Puff) ?? 0).toBeGreaterThan(0);
    expect(lit.get(LIT_KIND.Slab) ?? 0).toBeGreaterThan(0);
    // The hole goes into the face it struck (tile (27, 4), its −x face), where it met it; no particle.
    expect(lit.get(LIT_KIND.WallMark)).toBeUndefined();
    const holes = stampsOver(h, 0.05).filter((s) => s.kind === DECAL_KIND.FaceHole);
    expect(holes).toHaveLength(1);
    expect([holes[0]!.face!.tx, holes[0]!.face!.ty, holes[0]!.face!.side]).toEqual([27, 4, FACE_SIDE.NegX]);
    expect(holes[0]!.face!.p.slice(0, 2)).toEqual([0.5, expect.closeTo(1.2, 5)]);
  });

  test("a round into a palm's trunk keeps the hole standing on it (no tile face there)", () => {
    const h = harness();
    // The test yard's palm stands at (23.5, 6.5): struck on its west side, the normal points west-north-west.
    h.emit("impact", { soldierId: h.ctx.localId, weapon: "carbine", x: 23.35, y: 6.45, z: 1.2, nx: -0.94, ny: -0.33, nz: 0, surface: "wood", ricochet: false });
    expect(kinds(h.ctx.lit).get(LIT_KIND.WallMark)).toBe(1);
    expect(stampsOver(h, 0.05).filter((s) => s.face)).toHaveLength(0);
  });

  test("a floor hit sprays sand and leaves a small mark in the decal map", () => {
    const h = harness();
    h.emit("impact", { soldierId: h.ctx.localId, weapon: "carbine", x: 5.5, y: 3.5, z: 0, nx: 0, ny: 0, nz: 1, surface: "sand", ricochet: false });
    expect(kinds(h.ctx.lit).get(LIT_KIND.Chunk) ?? 0).toBeGreaterThan(3);
    expect(stampsOver(h, 0.1).filter((s) => s.kind === DECAL_KIND.BulletHole)).toHaveLength(1);
  });

  test("a body hit: blood mist and droplets that land as blood decals", () => {
    const h = harness();
    const them = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
    h.emit("hit", { targetId: them.id, targetKind: "soldier", attackerId: h.ctx.localId, source: "carbine", damage: 34, armourDamage: 0, hpLeft: 66, x: them.x, y: them.y, z: 1.2, angle: 0, headshot: false, distance: 8 });
    const lit = kinds(h.ctx.lit);
    expect(lit.get(LIT_KIND.Droplet) ?? 0).toBeGreaterThan(4);
    const blood = stampsOver(h, 2).filter((s) => s.kind === DECAL_KIND.Blood);
    expect(blood.length).toBeGreaterThan(4);
    // Flung along the blow (+x).
    const mean = blood.reduce((m, s) => m + s.x, 0) / blood.length;
    expect(mean).toBeGreaterThan(them.x);
  });

  test("a dummy hit throws straw, not blood", () => {
    const h = harness();
    const d = dummies(h.ctx.sim)[0]!;
    h.emit("hit", { targetId: d.id, targetKind: "dummy", attackerId: h.ctx.localId, source: "carbine", damage: 34, armourDamage: 0, hpLeft: 66, x: d.x, y: d.y, z: 1.2, angle: 0, headshot: false });
    const lit = kinds(h.ctx.lit);
    expect(lit.get(LIT_KIND.Slab) ?? 0).toBeGreaterThan(3);
    expect(lit.get(LIT_KIND.Droplet)).toBeUndefined();
  });

  test("a death: a blood pool that spreads smoothly under the body, then is baked into the decal map once", () => {
    const h = harness();
    const them = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
    h.emit("death", { victimId: them.id, victimKind: "soldier", killerId: h.ctx.localId, source: "carbine", x: them.x, y: them.y, angle: 0, headshot: false });
    // Frame by frame: the live pool (an entity) grows every frame, no pool stamp until it stops spreading.
    const radii: number[] = [];
    const stamps: DecalStamp[] = [];
    let bakedAt = -1;
    for (let f = 0; f < 6 * 60; f++) {
      h.tick(1 / 60);
      const view = h.build();
      const live = view.entities.filter((e) => e.shader === "pool");
      const baked = view.decals.filter((s) => s.kind === DECAL_KIND.BloodPool);
      stamps.push(...baked);
      if (baked.length > 0) bakedAt = f;
      // Never both in one frame: the entity is gone the frame the stamp is baked.
      expect(live.length > 0 && baked.length > 0).toBe(false);
      if (live.length > 0) radii.push(live[0]!.params[2]!);
    }
    expect(stamps).toHaveLength(1);
    expect(radii.length).toBeGreaterThan(200);
    for (let i = 1; i < radii.length; i++) {
      expect(radii[i]!).toBeGreaterThanOrEqual(radii[i - 1]!);
      // Smooth: no frame's growth is a visible step (under 2.5 cm at 60 fps).
      expect(radii[i]! - radii[i - 1]!).toBeLessThan(0.025);
    }
    const pool = stamps[0]!;
    // The baked pool is the live one grown full: the same size it last drew (within a frame's growth).
    expect(Math.abs(pool.radius - radii[radii.length - 1]!)).toBeLessThan(0.01);
    expect(bakedAt).toBeGreaterThan(4 * 60);
    expect(pool.alpha).toBe(1);
    expect(pool.x).toBeGreaterThan(them.x); // it falls along the blow
    // Regression: it gathered under the pelvis at 0.54 m and hid under the corpse. It lies under the upper
    // body as the rig lays it down (chest to head, drawn DRAW_SCALE across), and its edge (~0.82 of its
    // radius) reaches well past the shoulders (±0.35 m) and the head.
    const along = pool.x - them.x;
    expect(along).toBeGreaterThan(DRAW_SCALE.xy * FALLEN.chest - 1e-6);
    expect(along).toBeLessThan(DRAW_SCALE.xy * FALLEN.head + 1e-6);
    const edge = pool.radius * 0.82;
    expect(edge).toBeGreaterThan(0.65);
    expect(along + edge).toBeGreaterThan(DRAW_SCALE.xy * FALLEN.head + 0.3);
  });

  test("a body shot against a wall: its pool stays on its own floor, short of the wall (never on the wall's top)", () => {
    // Regression (user report): 1.46 m along the blow put the pool inside the wall behind the body; it took the
    // wall's height and painted the wall's top. The test yard's wall (x = 27) stands 0.5 m east of the body, which
    // crumples against it, its seat pulled back (rig/fall-room.ts): the pool gathers under it.
    const h = harness();
    const them = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
    h.emit("death", { victimId: them.id, victimKind: "soldier", killerId: h.ctx.localId, source: "carbine", x: 26.5, y: 4.5, angle: 0, headshot: false });
    const pools = stampsOver(h, 6).filter((s) => s.kind === DECAL_KIND.BloodPool);
    expect(pools).toHaveLength(1);
    for (const p of pools) {
      expect(p.z).toBe(0);
      expect(p.x).toBeGreaterThan(26.5 - 0.5);
      expect(p.x).toBeLessThanOrEqual(27 - POOL.wall + 1e-9);
      expect(h.ctx.sim.map.groundAt(p.x, p.y)).toBe(0);
    }
    // In the open it still gathers the full way along the blow.
    expect(onFloor(h.ctx.sim.map, 20.5, 12.5, 1, 0, POOL_ALONG).x).toBeCloseTo(20.5 + POOL_ALONG, 9);
  });

  test("a body shot against a wall splashes the wall's face when the tracer arrives; the blood runs, gathers and dries", () => {
    // The test yard's wall (x = 27, rows 2–5): Viper 0.15 m west of it, the player 12 m west, shooting east.
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const them = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
    Object.assign(them, { x: 26.55, y: 4.5, hp: 1000 });
    Object.assign(me, { x: 14.5, y: 4.5 });
    let hits = 0;
    h.ctx.sim.events.on("hit", () => hits++);
    shootOnce(h, 0);
    expect(hits).toBe(1);
    // Nothing on the wall while the round's tracer is still on its way (11 m at TRACER_SPEED), all of it after.
    const flight = 11 / TRACER_SPEED;
    const first = [...h.build().decals, ...stampsOver(h, flight - TICK_DT - 0.01, 0.005)];
    const later = stampsOver(h, 0.3);
    expect(first.filter((s) => s.face)).toHaveLength(0);
    const faces = later.filter((s) => s.face && !s.face.dry);
    expect(faces.some((s) => s.kind === DECAL_KIND.FaceSpatter)).toBe(true);
    for (const s of faces) {
      expect([s.face!.tx, s.face!.side]).toEqual([27, FACE_SIDE.NegX]);
      expect(s.face!.ty).toBeGreaterThanOrEqual(3);
      expect(s.face!.ty).toBeLessThanOrEqual(5);
    }
    const rest = stampsOver(h, 25);
    // Drips run down in steps, the blood gathers at the wall's foot (on the floor), and the marks dry.
    expect(rest.some((s) => s.kind === DECAL_KIND.FaceDrip)).toBe(true);
    const foot = [...later, ...rest].filter((s) => s.kind === DECAL_KIND.BloodFoot);
    expect(foot.length).toBeGreaterThan(0);
    for (const s of foot) {
      expect(s.z).toBe(0);
      expect(s.x).toBeGreaterThan(26.9);
      expect(s.x).toBeLessThan(27);
    }
    const dry = rest.filter((s) => s.face?.dry);
    expect(dry.length).toBeGreaterThanOrEqual(DRY_STEPS.length);
    expect(h.ctx.sim.map.heightAt(27, 4)).toBeCloseTo(2.2, 5);
  });

  test("a splash the local eye cannot see waits, dry, until it can", () => {
    const h = harness({ fog: true });
    const them = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
    Object.assign(them, { x: 26.55, y: 4.5, hp: 1000 });
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    // The player far off behind the tall blocks: an enemy's hit on Viper cannot be seen from there.
    Object.assign(me, { x: 5.5, y: 4.5 });
    h.tick();
    h.emit("hit", { targetId: them.id, targetKind: "soldier", attackerId: them.id, source: "carbine", damage: 34, armourDamage: 0, hpLeft: 900, x: 26.25, y: 4.5, z: 1.2, angle: 0, headshot: false });
    expect(h.ctx.sim.map.heightAt(8, 4)).toBeGreaterThan(2);
    expect(stampsOver(h, 0.3).filter((s) => s.face)).toHaveLength(0);
    // In the open with a clear view of the wall: the marks show, dry by now, with no wet stage.
    Object.assign(me, { x: 20.5, y: 4.5 });
    const seen = stampsOver(h, 0.3).filter((s) => s.face);
    expect(seen.length).toBeGreaterThan(0);
    for (const s of seen) {
      expect(s.face!.dry).toBeFalsy();
      expect(s.color).toEqual(DRIED);
    }
  });

  test("footsteps print on sand and puff dust when running; walking leaves prints only", () => {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    me.x = 5.5;
    me.y = 3.5;
    me.vx = 4;
    h.emit("step", { soldierId: me.id, x: 5.5, y: 3.5, foot: 0, surface: "sand", speed: 4, loud: true });
    expect(kinds(h.ctx.lit).get(LIT_KIND.Puff) ?? 0).toBeGreaterThan(0);
    h.emit("step", { soldierId: me.id, x: 6.2, y: 3.5, foot: 1, surface: "sand", speed: 2, loud: false });
    const prints = stampsOver(h, 0.05).filter((s) => s.kind === DECAL_KIND.Footprint);
    expect(prints).toHaveLength(2);
    // Left foot left of the heading (+x, y down: left is −y), toe along +x.
    expect(prints[0]!.y).toBeLessThan(3.5);
    expect(prints[1]!.y).toBeGreaterThan(3.5);
    expect(prints[0]!.rot).toBeCloseTo(0, 6);
  });
});

describe("grenades", () => {
  test("an HE: a big shadowed light, a ring and haze, a scorch mark, fire, smoke, dust, debris, and a heavy shake", () => {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    h.emit("explode", { grenadeId: 1, ownerId: me.id, x: me.x + 3, y: me.y, z: 0, radius: 4.5 });
    const view = h.build();
    const light = view.lights.find((l) => l.shadowRow >= 0 && l.color[0] > 5);
    expect(light).toBeDefined();
    expect(view.shocks.some((s) => s.kind === 0)).toBe(true);
    expect(view.shocks.some((s) => s.kind === 1)).toBe(true);
    // The scorch marks the floor it was made on (not the tops of the walls round it).
    expect(view.decals.some((s) => s.kind === DECAL_KIND.Scorch && s.radius > 1 && s.z === 0)).toBe(true);
    const glow = kinds(h.ctx.glow);
    const lit = kinds(h.ctx.lit);
    expect(glow.get(GLOW_KIND.Flame) ?? 0).toBeGreaterThan(4);
    expect(lit.get(LIT_KIND.Fire) ?? 0).toBeGreaterThan(8);
    expect(lit.get(LIT_KIND.Smoke) ?? 0).toBeGreaterThan(10);
    expect(lit.get(LIT_KIND.Puff) ?? 0).toBeGreaterThan(20);
    expect((lit.get(LIT_KIND.Slab) ?? 0) + (lit.get(LIT_KIND.Brick) ?? 0)).toBeGreaterThan(8);
    expect(Math.max(...h.ctx.camera.shakes)).toBeGreaterThan(0.6);
    expect(view.post.flash[3]).toBeGreaterThan(0);
  });

  test("a flashbang: a white light; flashed, the local player whites out through a captured afterimage — a partial flash, a partial whiteout", () => {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    h.emit("flash", { grenadeId: 2, ownerId: me.id, x: me.x + 2, y: me.y, z: 0 });
    const white = h.build().lights.find((l) => l.color[2] >= l.color[0] && l.color[0] > 10);
    expect(white).toBeDefined();
    setBlind(me, 1);
    h.emit("blind", { soldierId: me.id, amount: 1, fromX: me.x + 2, fromY: me.y });
    let view = h.build();
    expect(view.post.captureAfterimage).toBe(true);
    expect(view.post.whiteout).toBeCloseTo(1, 5);
    view = h.build();
    expect(view.post.captureAfterimage).toBe(false);
    setBlind(me, 0.4);
    h.tick();
    view = h.build();
    // No floor under it: 40 % blind is a 40 % whiteout (the sim sizes the light to what should show).
    expect(view.post.whiteout).toBeCloseTo(0.4, 9);
    expect(view.post.afterimage).toBeGreaterThan(0.3);
    setBlind(me, 0.08);
    h.tick();
    expect(h.build().post.whiteout).toBeCloseTo(0.08, 9);
  });

  test("a grenade bouncing on stone sparks; the local player's held grenade draws its arc", () => {
    const h = harness();
    h.emit("bounce", { grenadeId: 5, kind: "he", x: 5, y: 5, z: 0, nx: 0, ny: 0, nz: 1, surface: "stone", speed: 6 });
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Spark) ?? 0).toBeGreaterThan(2);
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    me.activeSlot = 3;
    me.grenadeKind = "he";
    me.drawTimer = 0;
    me.grenadeHold = 1;
    const before = h.ctx.glow.count;
    const view = h.build();
    expect(view.glow.count - before).toBeGreaterThan(10); // dots, bounce marks, the landing ring
  });

  test("grenades in the air and on the ground are drawn with a shadow; a smoke cloud with its canister", () => {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    addGrenade(h.ctx.sim, "he", 5.5, 8.5, { owner: me.id, team: 0, z: 1, vx: 5, vz: 1, fuse: 1, angle: 0.3, spinRate: 5 });
    h.ctx.sim.state.smokes.push({ id: 901, x: 12.5, y: 12.5, age: 4, duration: 16.25, radius: 3.5, carves: [] });
    const view = h.build();
    const grenades = view.entities.filter((e) => e.shader === "grenade");
    expect(grenades).toHaveLength(4); // the HE and its shadow, the canister and its shadow
    expect(view.lit.count).toBeGreaterThan(20); // the cloud's puffs
    const shadow = grenades.find((e) => e.params[3] === 1 && Math.abs(e.x - 5.5) < 3)!;
    expect(shadow.z).toBeLessThan(0.1);
    expect(view.post.whiteout).toBe(0);
  });
});

describe("bounded memory", () => {
  const held = () => (DEBUG_EXT.effects!.stats!() as { held: Record<string, number> }).held;

  test("per-grenade, per-cloud and per-soldier entries go with what they belong to", () => {
    // Regression: headings and canisters grew by one per throw for the whole session; the
    // muzzles and near misses of bots removed from the panel stayed.
    const h = harness();
    const sim = h.ctx.sim;
    const me = sim.soldier(h.ctx.localId)!;
    for (let n = 0; n < 30; n++) {
      const kind = (["he", "flash", "smoke"] as const)[n % 3]!;
      addGrenade(sim, kind, 6.5 + (n % 5), 8.5, { owner: me.id, team: 0, fuse: 0.05, resting: true });
      h.build(); // drawn once: its heading is remembered
      for (let i = 0; i < 8; i++) h.step();
    }
    expect(held().headings).toBe(0);
    expect(held().canisters).toBeGreaterThan(0);
    // Clouds end (or the oldest gives way): their canisters go too.
    for (let i = 0; i < 64 * 20; i++) h.step();
    expect(sim.state.smokes).toHaveLength(0);
    expect(held().canisters).toBe(0);
    // A bot that fired and whizzed a round past, then left the game.
    const bot = sim.state.soldiers.find((s) => s.isBot)!;
    h.emit("shot", { soldierId: bot.id, weapon: "carbine", x: bot.x, y: bot.y, z: 1.2, angle: 0, burst: 0, mag: 29 });
    h.emit("whizz", { soldierId: me.id, shooterId: bot.id, x: me.x, y: me.y, distance: 0.3 });
    expect(held().muzzles).toBeGreaterThan(0);
    sim.removeSoldier(bot.id);
    expect(held().muzzles).toBe(0);
    expect(held().nearMiss).toBe(0);
  });
});
