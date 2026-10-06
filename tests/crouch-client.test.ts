/**
 * The crouch round, client half: the crouched eye (the fog of war, sight),
 * the key and its hold / toggle modes, the HUD's stance, the remembered mode,
 * and the rig's crouched pose (a kneel still, a low walk moving).
 */
import { describe, expect, test } from "bun:test";
import { CommandSampler } from "../src/client/controls";
import { Interpolator } from "../src/client/interpolate";
import { CROUCH_POSE } from "../src/client/rig/crouch";
import { BODY, clonePose } from "../src/client/rig/body";
import { EXTRA_FLOATS, packPose, TOES_PITCH } from "../src/client/rig/pack";
import { SoldierRig, type RigInput } from "../src/client/rig/rig";
import { dist3 } from "../src/client/rig/vec";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { canSeePoint, eyeRow, rowSees, rowSeesAt, shadowEnd, SIGHT_EPS, sightAlong } from "../src/client/sight";
import { Visibility } from "../src/client/visibility";
import { KEY_BINDINGS, PAD_BINDINGS, type Action, type InputSource } from "../src/core/input";
import { Rng } from "../src/core/rng";
import { DUST_YARD } from "../src/maps/dust-yard";
import { OCCLUSION_FS } from "../src/render/glsl/occlusion";
import { OCC_ANGLES } from "../src/render/occlusion-layout";
import { BUTTON } from "../src/sim/command";
import { lineOfSight, soldiersSee } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { eyeAt } from "../src/sim/stance";
import { AIM_HEIGHT, EYE_HEIGHT } from "../src/sim/types";
import { hudModel } from "../src/ui/format";
import { SETTINGS_KEY, SettingsStore, type SettingStorage } from "../src/client/config/store";

const DUST = parseMap(DUST_YARD);
/** Just south of the night report's low wall (tiles x 18–20, y 18: 0.95 m), facing north over it. */
const SOUTH = { x: 19.4, y: 19.75 } as const;
const CROUCHED_EYE = eyeAt(1);

/** A Dust Yard sim with the local player at `at`, down by `crouch`, and fog of war on. */
function sighted(at: { x: number; y: number }, crouch: number): { sim: Sim; v: Visibility; me: number } {
  const sim = new Sim(DUST, { seed: 5, rules: { botsAi: false } });
  const me = sim.addSoldier({ name: "me", team: 0 });
  sim.addSoldier({ name: "Viper", team: 1, isBot: true });
  me.x = at.x;
  me.y = at.y;
  me.crouch = crouch;
  const v = new Visibility();
  v.update(sim, me.id);
  return { sim, v, me: me.id };
}

describe("the crouched eye", () => {
  test("the eye follows the local soldier's stance: EYE_HEIGHT standing (exactly), 0.75 m crouched, the interpolated crouch between", () => {
    expect(sighted(SOUTH, 0).v.eyeZ).toBe(EYE_HEIGHT);
    expect(sighted(SOUTH, 1).v.eyeZ).toBeCloseTo(0.75, 12);
    const { sim, v, me } = sighted(SOUTH, 1);
    v.update(sim, me, { x: SOUTH.x, y: SOUTH.y, z: 0.5 });
    expect(v.eyeZ).toBeCloseTo(eyeAt(0.5), 12);
  });

  test("canSee from a crouched eye is the sim's lineOfSight from 0.75 m; canSeeSoldier is soldiersSee at both stances' eyes", () => {
    const { sim, v } = sighted(SOUTH, 1);
    const rng = new Rng(21);
    let over = 0;
    for (let i = 0; i < 1200; i++) {
      const x = rng.range(10, 30);
      const y = rng.range(10, 26);
      const z = [0, AIM_HEIGHT, EYE_HEIGHT][i % 3]!;
      const near = Math.hypot(x - SOUTH.x, y - SOUTH.y) <= v.sight;
      expect(v.canSee(x, y, z)).toBe(near && lineOfSight(sim.map, [], SOUTH.x, SOUTH.y, x, y, CROUCHED_EYE, z));
      const theirEye = i % 2 === 0 ? EYE_HEIGHT : CROUCHED_EYE;
      const seen = v.canSeeSoldier(x, y, theirEye);
      expect(seen).toBe(near && soldiersSee(sim.map, [], SOUTH.x, SOUTH.y, x, y, CROUCHED_EYE, theirEye));
      // Mutual: they see the crouched player exactly when he sees them.
      expect(seen).toBe(near && soldiersSee(sim.map, [], x, y, SOUTH.x, SOUTH.y, theirEye, CROUCHED_EYE));
      if (seen && !lineOfSight(sim.map, [], SOUTH.x, SOUTH.y, x, y)) over++;
    }
    expect(over).toBeGreaterThan(20);
  });

  test("crouched behind the low wall, the eye is under its top: the row stops at it as at a wall, the floor beyond hidden all along, as canSee says", () => {
    const map = new Sim(DUST).map;
    const standing = sightAlong(map, SOUTH.x, SOUTH.y, 0, -1, [], undefined, undefined, undefined, EYE_HEIGHT);
    // Standing it looks over the wall (a low run from 0.75 to 1.75 m): the floor just beyond is hidden, then seen.
    expect([standing.near, standing.far]).toEqual([expect.closeTo(0.75, 6), expect.closeTo(1.75, 6)] as unknown as number[]);
    expect(standing.hard).toBeGreaterThan(shadowEnd(standing, EYE_HEIGHT) + 1);
    const r = sightAlong(map, SOUTH.x, SOUTH.y, 0, -1, [], undefined, undefined, undefined, CROUCHED_EYE);
    expect(r.hard).toBeCloseTo(0.75, 6);
    expect(r.height).toBe(0);
    const { v } = sighted(SOUTH, 1);
    for (let d = 0.2; d < 12; d += 0.05) {
      if (Math.abs(d - 0.75) < 0.06) continue;
      expect(rowSees(r, d, CROUCHED_EYE, 0)).toBe(v.canSee(SOUTH.x, SOUTH.y - d));
      if (d > 0.8) expect(v.canSee(SOUTH.x, SOUTH.y - d)).toBe(false);
    }
  });

  test("round every low solid on Dust Yard a crouched eye's row, read as the shader reads it, is the line rule from 0.75 m but on edges (up to the eye's height)", () => {
    const map = new Sim(DUST).map;
    const rng = new Rng(23);
    let checked = 0;
    let disagree = 0;
    for (let ty = 0; ty < map.h; ty++) {
      for (let tx = 0; tx < map.w; tx++) {
        const h = map.heightAt(tx, ty);
        if (h <= 0 || h >= 1) continue;
        const a = rng.range(-Math.PI, Math.PI);
        const k = rng.range(0.9, 2.5);
        const ex = tx + 0.5 + Math.cos(a) * k;
        const ey = ty + 0.5 + Math.sin(a) * k;
        if (map.isSolid(Math.floor(ex), Math.floor(ey))) continue;
        const row = eyeRow(map, ex, ey, [], OCC_ANGLES, undefined, undefined, CROUCHED_EYE);
        for (let j = 0; j < 40; j++) {
          const b = a + Math.PI + rng.range(-0.8, 0.8);
          const d = rng.range(0.6, 12);
          const x = ex + Math.cos(b) * d;
          const y = ey + Math.sin(b) * d;
          const top = map.heightAt(Math.floor(x), Math.floor(y));
          if (top > 1) continue;
          // (The row is a light's, from the eye's height: it is the line rule for what is no higher than the eye. Past a
          // solid taller than the eye — a low wall, crouched — it sees nothing; the bodies' rule is the sim's line.)
          const z = top > 0 ? top : [0, 0.3, 0.5, CROUCHED_EYE][j % 4]!;
          if (z > CROUCHED_EYE) continue;
          const want = lineOfSight(map, [], ex, ey, x, y, CROUCHED_EYE, z);
          const got = rowSeesAt(row, Math.atan2(y - ey, x - ex), d, CROUCHED_EYE, z);
          checked++;
          if (want === got) continue;
          disagree++;
          const step = (Math.PI * 2) / OCC_ANGLES;
          const exact = (dj: number, dd: number) => canSeePoint(map, ex, ey, ex + Math.cos(b + dj * step) * dd, ey + Math.sin(b + dj * step) * dd, [], z, undefined, CROUCHED_EYE);
          expect([-1, 1].some((dj) => exact(dj, d) !== want) || exact(0, d - SIGHT_EPS * 2) !== want || exact(0, d + SIGHT_EPS * 2) !== want).toBe(true);
        }
      }
    }
    expect(checked).toBeGreaterThan(700);
    expect(disagree / checked).toBeLessThan(0.03);
  });

  test("the GPU builds the eye's row from uEye.z and cuts it at the sim's stems (a standing eye's height), whatever the stance", () => {
    expect(OCCLUSION_FS).toContain("marchRow(uEye.xy, d, eyeSightMax(), uEye.z)");
    expect(OCCLUSION_FS).toContain("stemCut(uEye.xy, d, STEM_H, m.x)");
    expect(OCCLUSION_FS).toContain(`#define STEM_H ${EYE_HEIGHT.toFixed(3)}`);
  });
});

class Keys implements InputSource {
  readonly down = new Set<Action>();
  readonly now = new Set<Action>();
  mouseX = 0;
  mouseY = 0;
  mouseInside = false;
  viewWidth = 100;
  viewHeight = 100;
  isDown = (a: Action) => this.down.has(a);
  pressed = (a: Action) => this.now.has(a);
  released = () => false;
  moveVector = () => ({ x: 0, y: 0 });
  aimStick = () => null;
  press(a: Action): void {
    this.down.add(a);
    this.now.add(a);
  }
}

/** One frame: latch, then one tick's command; returns whether it crouches. */
function frame(s: CommandSampler, k: Keys): boolean {
  s.latch(k);
  k.now.clear();
  return (s.next(k, { angle: 0, dist: 4 }).buttons & BUTTON.Crouch) !== 0;
}

describe("the crouch key", () => {
  test("C crouches (not Ctrl: Ctrl+W closes the tab); on a gamepad, R3", () => {
    expect(KEY_BINDINGS.KeyC).toContain("crouch");
    for (const code of ["ControlLeft", "ControlRight"]) expect(KEY_BINDINGS[code] ?? []).not.toContain("crouch");
    expect(PAD_BINDINGS).toContainEqual([11, "crouch"]);
  });

  test("hold: crouched while C is down", () => {
    const s = new CommandSampler();
    const k = new Keys();
    expect(frame(s, k)).toBe(false);
    k.press("crouch");
    expect(frame(s, k)).toBe(true);
    expect(frame(s, k)).toBe(true);
    k.down.delete("crouch");
    expect(frame(s, k)).toBe(false);
  });

  test("toggle: each press flips it; a menu keeps it; a death (standUp) ends it", () => {
    const s = new CommandSampler();
    s.crouchToggle = true;
    const k = new Keys();
    k.press("crouch");
    expect(frame(s, k)).toBe(true);
    k.down.delete("crouch");
    expect(frame(s, k)).toBe(true);
    expect(frame(s, k)).toBe(true);
    s.enabled = false;
    expect(frame(s, k)).toBe(true);
    s.enabled = true;
    k.press("crouch");
    expect(frame(s, k)).toBe(false);
    k.down.delete("crouch");
    k.press("crouch");
    expect(frame(s, k)).toBe(true);
    s.standUp();
    expect(frame(s, k)).toBe(false);
  });

  test("a held C drives the sim's stance through the sampler: down, then up", () => {
    const sim = new Sim(DUST, { seed: 3, rules: { botsAi: false } });
    const me = sim.addSoldier({ name: "me", team: 0 });
    const s = new CommandSampler();
    const k = new Keys();
    k.press("crouch");
    for (let i = 0; i < 16; i++) {
      s.latch(k);
      k.now.clear();
      sim.step(new Map([[me.id, s.next(k, { angle: 0, dist: 4 })]]));
    }
    expect(me.crouch).toBe(1);
    k.down.delete("crouch");
    for (let i = 0; i < 16; i++) sim.step(new Map([[me.id, s.next(k, { angle: 0, dist: 4 })]]));
    expect(me.crouch).toBe(0);
  });
});

describe("the HUD and the settings", () => {
  test("the HUD model carries how far down the player is (0 when dead)", () => {
    const sim = new Sim(DUST, { seed: 3 });
    const me = sim.addSoldier({ name: "me", team: 0 });
    me.crouch = 0.75;
    expect(hudModel(me, sim.rules).crouch).toBe(0.75);
    me.alive = false;
    expect(hudModel(me, sim.rules).crouch).toBe(0);
  });

  test("the crouch mode is remembered, and a bad stored value falls back", () => {
    const store = (value: unknown): SettingStorage => ({ getItem: (k) => (k === SETTINGS_KEY ? JSON.stringify({ "controls.crouch": value }) : null), setItem: () => {} });
    expect(new SettingsStore(store("toggle")).fields().crouch).toBe("toggle");
    expect(new SettingsStore(store("crawl")).fields().crouch).toBeUndefined();
    expect(DEFAULT_SETTINGS.crouch).toBe("hold");
  });
});

const DT = 1 / 60;

/** Drive a rig at (vx, vy) aiming east, crouched by `crouch`, for `seconds`. */
function drive(rig: SoldierRig, at: { x: number; y: number; t: number }, vx: number, vy: number, crouch: number, seconds: number) {
  const poses = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    at.x += vx * DT;
    at.y += vy * DT;
    at.t += DT;
    const inp: RigInput = { x: at.x, y: at.y, aim: 0, aimX: at.x + 6, aimY: at.y, inHand: "carbine", grenadeHold: 0, time: at.t, dt: DT, crouch };
    // A living rig's pose is live (rewritten every frame): keep copies.
    poses.push(clonePose(rig.update(inp)));
  }
  return poses;
}

describe("the crouched pose", () => {
  test("still, a kneel: the pelvis and head low, the rear knee on the ground and its shin behind, the front knee ahead; limbs whole", () => {
    const rig = new SoldierRig(4, 5, 5, 0);
    const at = { x: 5, y: 5, t: 0 };
    const p = drive(rig, at, 0, 0, 1, 1.5).at(-1)!;
    expect(p.pelvis.z).toBeCloseTo(BODY.pelvisHeight - CROUCH_POSE.pelvisDrop, 2);
    expect(p.head.z).toBeLessThan(BODY.headHeight - 0.5);
    expect(p.kneeR.z).toBeLessThan(0.12);
    expect(p.ankleR.x).toBeLessThan(p.pelvis.x - 0.2);
    expect(p.kneeL.x).toBeGreaterThan(p.pelvis.x + 0.3);
    expect(p.chest.x).toBeGreaterThan(p.pelvis.x + 0.1);
    expect(p.toes).toBeCloseTo(1, 3);
    expect(dist3(p.hipL, p.kneeL)).toBeCloseTo(BODY.thigh, 5);
    expect(dist3(p.kneeR, p.ankleR)).toBeCloseTo(BODY.shin, 5);
    expect(dist3(p.shoulderL, p.elbowL)).toBeCloseTo(BODY.upperArm, 5);
    // The gun comes down with the chest.
    expect(p.weapon.origin.z).toBeLessThan(1.0);
    const buf = packPose(p, new Float32Array(EXTRA_FLOATS));
    expect(buf[31]).toBeCloseTo(TOES_PITCH, 3);
  });

  test("moving, a low walk: no knee on the ground, the pelvis above the kneel's and below standing; limbs whole all along", () => {
    const rig = new SoldierRig(5, 5, 5, 0);
    const at = { x: 5, y: 5, t: 0 };
    const poses = drive(rig, at, 1.36, 0, 1, 2).slice(40);
    for (const p of poses) {
      // Well off the ground (a kneeling knee rests at ~0.07 m).
      expect(p.kneeL.z).toBeGreaterThan(0.15);
      expect(p.kneeR.z).toBeGreaterThan(0.15);
      expect(p.pelvis.z).toBeLessThan(BODY.pelvisHeight - 0.25);
      expect(p.pelvis.z).toBeGreaterThan(BODY.pelvisHeight - CROUCH_POSE.pelvisDrop);
      expect(dist3(p.hipL, p.kneeL)).toBeCloseTo(BODY.thigh, 5);
      expect(dist3(p.kneeR, p.ankleR)).toBeCloseTo(BODY.shin, 5);
      expect(p.ankleL.z).toBeGreaterThanOrEqual(BODY.ankleHeight - 1e-9);
    }
    expect(poses.at(-1)!.toes).toBeLessThan(0.05);
  });

  test("going down and back up is smooth (no jump between frames), and the same inputs give the same poses", () => {
    const run = (): number[] => {
      const rig = new SoldierRig(6, 5, 5, 0);
      const at = { x: 5, y: 5, t: 0 };
      const heads: number[] = [];
      for (let i = 0; i < 60; i++) heads.push(drive(rig, at, 0, 0, Math.min(1, i / 11), DT)[0]!.head.z);
      for (let i = 0; i < 60; i++) heads.push(drive(rig, at, 0, 0, Math.max(0, 1 - i / 11), DT)[0]!.head.z);
      return heads;
    };
    const heads = run();
    for (let i = 1; i < heads.length; i++) expect(Math.abs(heads[i]! - heads[i - 1]!)).toBeLessThan(0.1);
    expect(Math.min(...heads)).toBeLessThan(BODY.headHeight - 0.5);
    expect(heads.at(-1)!).toBeCloseTo(BODY.headHeight, 1);
    expect(run()).toEqual(heads);
  });

  test("standing, the pose is what it was: the toes flat and packed as 0", () => {
    const rig = new SoldierRig(7, 5, 5, 0);
    const p = drive(rig, { x: 5, y: 5, t: 0 }, 0, 0, 0, 0.5).at(-1)!;
    expect(p.toes).toBe(0);
    expect(p.pelvis.z).toBeCloseTo(BODY.pelvisHeight, 6);
    expect(packPose(p, new Float32Array(EXTRA_FLOATS))[31]).toBe(0);
  });
});

describe("interpolation", () => {
  test("a soldier's pose z is its crouch, blended between ticks", () => {
    const sim = new Sim(DUST, { seed: 3, rules: { botsAi: false } });
    const me = sim.addSoldier({ name: "me", team: 0 });
    const interp = new Interpolator();
    interp.capture(sim.state);
    me.crouch = 0.5;
    const out = { x: 0, y: 0, z: 0, angle: 0 };
    interp.pose(me.id, me.x, me.y, me.crouch, me.aim, 0.5, out);
    expect(out.z).toBeCloseTo(0.25, 12);
  });
});
