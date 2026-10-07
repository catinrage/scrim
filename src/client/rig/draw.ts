/**
 * Draw calls for the soldier track's bodies: a soldier (its shadow, then the
 * body), a corpse, a training dummy, and a flashlight's cone light. The
 * soldier system (client/systems/soldiers.ts) and the dummy renderer
 * (client/renderers/dummy.ts) decide what to draw; these only turn a pose
 * into entities. They run for every body every frame and allocate nothing:
 * EntityList.add copies its parameters at once (one scratch set serves every
 * draw), while the uExtra arrays and lights it keeps by reference belong to
 * each body (BodyBuffers).
 */
import type { DrawLists, LightInput } from "../frame-builder";
import type { CameraView } from "../../render/frame";
import { traceLine, type HeightQuery } from "../../sim/hitscan";
import type { Anchor } from "./anchors";
import type { RigPose } from "./body";
import type { DummyRig } from "./dummy";
import { boundsOf } from "../looks/model-draw";
import { coverPack, coverPose, EXTRA_FLOATS, packPose, packShadow, QuadCover } from "./pack";
import type { Rgb } from "./skins";
import { DRAW_SCALE } from "./space";
import { soldierShader } from "../looks/model-custom";
import { armourBuffers, cloakShown, drawArmour, hidesOf, packArmour, type ArmourBuffers, type ArmourShown } from "./armour-draw";

/**
 * Draw order: weapons on the floor (client/renderers/pickup.ts), shadows, corpses and dummies, a soldier's ghosts
 * (rig/ghosts.ts), then soldiers (the local one last).
 */
export const ORDER = { drop: 3, shadow: 4, corpse: 4.5, dummy: 5, ghost: 5.5, soldier: 6, local: 6.5 } as const;

/** The ground ring under a body (entity-soldier-shadow.ts): none, the team's, the local player's. */
export const RING = { None: 0, Team: 1, Local: 2 } as const;

/** No ring's paint (a dummy's shadow has no ring). */
export const NO_PAINT: Rgb = [0, 0, 0];

/**
 * Whose a body is, for what it keeps at night (the shaders: render/glsl/entity-soldier-light.ts,
 * entity-soldier-shadow.ts). In the dark a soldier is lit by the world's light like everything else: its team colour
 * gives off nothing of its own, its rim is no stronger than by day and as faint as the moon is, its ring is as dim
 * as the ground it is painted on — so an enemy a few metres off under a low moon is hard to make out, because it is
 * dark. The local player's own body (its hand in the world) and a friend's (the side knows where its own are) keep a
 * quiet mark: the trace their team colour gives off by day, a faint edge in it, a ring that still shows — toned so
 * that none of it lights the scene. By day nobody's differs.
 */
export const MARK = { None: 0, Own: 1, Friend: 2 } as const;
/** How much of the ring's old glow in the dark each keeps (× the shader's): none, the local player's, a friend's. */
export const RING_GLOW: readonly number[] = [0, 0.4, 0.3];

/** A flashlight: a warm-white cone with shadows, from the weapon's light along the barrel. */
export const FLASHLIGHT = {
  color: [2.3, 2.15, 1.85] as const,
  radius: 14,
  inner: Math.cos(0.2),
  outer: Math.cos(0.42),
  priority: 3,
} as const;

type ConeLight = LightInput & { cone: NonNullable<LightInput["cone"]> };

/** What a body keeps between frames for the renderer: its uExtra arrays and its flashlight. */
export interface BodyBuffers {
  pose: Float32Array;
  shadow: Float32Array;
  light: ConeLight;
  /** Scratch for the flashlight's muzzle anchor. */
  muzzle: Anchor;
  // appended (the armours)
  /** Its armour's paints (rig/armour-draw.ts). */
  armour: ArmourBuffers;
}

export const bodyBuffers = (): BodyBuffers => ({
  pose: new Float32Array(EXTRA_FLOATS),
  shadow: new Float32Array(EXTRA_FLOATS),
  light: {
    x: 0,
    y: 0,
    z: 0,
    color: FLASHLIGHT.color,
    radius: FLASHLIGHT.radius,
    cone: { x: 1, y: 0, inner: FLASHLIGHT.inner, outer: FLASHLIGHT.outer },
    shadows: true,
    priority: FLASHLIGHT.priority,
  },
  muzzle: { x: 0, y: 0, z: 0, dirX: 1, dirY: 0, dirZ: 0 },
  armour: armourBuffers(),
});

export interface SoldierLook {
  /** Its palette row: its team look's first row + the skin it wears (client/looks/team-looks.ts paletteRow). */
  row: number;
  /** The ring's paint round its feet: its team look's (linear). */
  ring: Rgb;
  local: boolean;
  seed: number;
  /** 0..1 fade (fog of war, a corpse going). */
  alpha: number;
  /** Rim light strength (scaled up by the shader at night). */
  rim: number;
  flashlight: boolean;
  /**
   * Where a fallen body lies (world, rig/fallen.ts lyingPoint): its fog of war, roof and contact shadow are judged
   * there, not where it stood. null: standing, at its feet.
   */
  lie: { x: number; y: number } | null;
  /** The atlas row its hands are drawn with instead of its item's own model (0: its item's; client/looks/model-items.ts wield). */
  held: number;
  /**
   * How far down it is (Soldier.crouch, the crouch round): the shader judges its fog of war at its eyes (lower
   * crouched, as `canSeeSoldier` does) and shades its lower body as a standing one's.
   */
  crouch: number;
  // appended (the Phase 3 heavies)
  /** Its gun's barrels as shown (client/barrels.ts): how far the rotary ones have turned (rad), and their heat (0..1). */
  spin: number;
  heat: number;
  /** The atlas row of what it wears on its back for what it carries (a minigun's ammo pack; 0: nothing). */
  worn: number;
  // appended (Phase 6: equipment)
  /** What it wears, as drawn (client/kit-worn.ts packKit: its two floats in [2] and [3] → uP[2].z, uP[3].w); null: nothing. */
  kit: readonly number[] | null;
  // appended (the actors' looks: bare bones)
  /** How thin its limbs are drawn (its row's kit: rig/skins.ts BONE_THIN for bare bones): its shadow's capsules are as thin. Absent: 1. */
  thin?: number;
  // appended (no glow at night)
  /** Whose it is, for the quiet mark it keeps at night (MARK; the local player's is always its own). Absent: anyone's — lit by the world alone. */
  mark?: number;
  // appended (the armours)
  /** The armour it wears, as it shows now (client/armour-wear.ts; rig/armour-draw.ts draws it). Absent or null: none. */
  armour?: ArmourShown | null;
}

const SX = DRAW_SCALE.xy;
/** Room round a worn pack's bounds in its quad (world m): its edge's anti-aliasing and outline. */
const PACK_PAD = 0.04 * SX;
const P0 = [0, 0, 0, 0];
const P1 = [0, 0, 0, 0];
const P2 = [0, 0, 0, 0];
const P3 = [0, 0, 0, 0];
const quad = new QuadCover();

function set4(a: number[], x: number, y: number, z: number, w: number): number[] {
  a[0] = x;
  a[1] = y;
  a[2] = z;
  a[3] = w;
  return a;
}

/**
 * The sun shadow and contact shadow of the `n` capsules packed in `buf`
 * (world) for a body standing at (x, y), and its ground ring (`ring`: RING's kind, painted `paint`; `glow`: how much
 * of its old glow in the dark it keeps — RING_GLOW: none, and it is as dim as the ground it is painted on).
 */
export function drawShadow(out: DrawLists, cam: CameraView, buf: Float32Array, n: number, x: number, y: number, contact: number, alpha: number, ring: number, paint: Rgb, crouch = 0, glow = 0): void {
  const sun = out.sky.sunDir;
  const pad = Math.max(contact, 0.2 / Math.max(sun[2], 0.2)) + 0.1;
  quad.begin(Math.atan2(-sun[1], -sun[0]), cam.x, cam.y, cam.height).point(x, y, 0, pad);
  if (sun[2] > 0.03) {
    // Each capsule end, cast along the sun onto the floor.
    const d = Math.hypot(sun[0], sun[1]) || 1;
    const slope = d / sun[2];
    const kx = (sun[0] / d) * slope;
    const ky = (sun[1] / d) * slope;
    for (let i = 0; i < n; i++) {
      const k = i * 8;
      quad.point(buf[k]! - kx * buf[k + 2]!, buf[k + 1]! - ky * buf[k + 2]!, 0, pad);
      quad.point(buf[k + 4]! - kx * buf[k + 6]!, buf[k + 5]! - ky * buf[k + 6]!, 0, pad);
    }
  }
  quad.end();
  out.entities.add("soldier-shadow", quad.cx, quad.cy, 0, quad.rot, quad.hw, quad.hh, ORDER.shadow, set4(P0, x, y, contact, ring), set4(P1, n, alpha, glow, crouch), set4(P2, paint[0], paint[1], paint[2], 0), undefined, buf);
}

/** A soldier (standing or dead) from its pose (body space, rig/space.ts). */
export function drawSoldier(out: DrawLists, cam: CameraView, pose: RigPose, look: SoldierLook, buf: BodyBuffers, time: number, order: number, shadow = true): void {
  const ring = pose.fallen > 0.5 ? RING.None : look.local ? RING.Local : RING.Team;
  const mark = look.local ? MARK.Own : (look.mark ?? MARK.None);
  const x = look.lie ? look.lie.x : pose.x * SX;
  const y = look.lie ? look.lie.y : pose.y * SX;
  const armour = look.armour ?? null;
  if (shadow) {
    const n = packShadow(pose, buf.shadow);
    // Bare bones throw thin shadows (each capsule's radius is its fourth float); a bulky suit, thick ones.
    const thin = (look.thin ?? 1) * (armour?.look.bulk ?? 1);
    if (thin !== 1) for (let i = 0; i < n; i++) buf.shadow[i * 8 + 3]! *= thin;
    // (A cloaked body's shadow fades as the body does, and it shows no ring: its side's mark would give it away.)
    const cloak = armour?.cloak ?? 0;
    drawShadow(out, cam, buf.shadow, n, x, y, (0.45 + pose.fallen * 0.5) * SX, look.alpha * cloakShown(cloak), cloak > 0.3 ? RING.None : ring, look.ring, look.crouch, RING_GLOW[mark] ?? 0);
  }
  packPose(pose, buf.pose);
  packArmour(armour, buf.pose);
  if (look.held > 0 && pose.weapon.id) buf.pose[60] = look.held;
  coverPose(quad.begin(pose.aim, cam.x, cam.y, cam.height), pose, 0.16 * SX);
  // What it wears on its back for what it carries, which reaches past the joints' cover.
  const pack = look.worn > 0 ? boundsOf(look.worn) : null;
  if (pack) coverPack(quad, pose, pack, PACK_PAD);
  quad.end();
  // A legacy look in the hands (a custom part) is drawn by the soldier program that has it (client/looks/model-custom.ts).
  out.entities.add(
    soldierShader(buf.pose[60]!),
    quad.cx,
    quad.cy,
    0,
    quad.rot,
    quad.hw,
    quad.hh,
    order,
    set4(P0, x, y, look.row, mark),
    set4(P1, time, look.alpha, look.seed, pose.fallen),
    set4(P2, look.rim, look.flashlight ? 1 : 0, (look.kit?.[2] ?? 0) + hidesOf(armour), look.crouch),
    set4(P3, look.spin, look.heat, look.worn, look.kit?.[3] ?? 0),
    buf.pose,
  ).depth = true;
  if (armour) drawArmour(out, cam, pose, armour, buf.armour, x, y, look.crouch, look.alpha, order);
}

/** A training dummy standing (or lying) at (x, y); `buf` holds its shadow's capsules. */
export function drawDummy(out: DrawLists, cam: CameraView, rig: DummyRig, x: number, y: number, facing: number, seed: number, time: number, buf: Float32Array): void {
  const n = rig.packShadow(x, y, facing, buf);
  drawShadow(out, cam, buf, n, x, y, 0.36, 1, RING.None, NO_PAINT);
  quad.begin(facing, cam.x, cam.y, cam.height).point(x, y, 0, 0.36);
  for (let i = 0; i < n; i++) {
    const k = i * 8;
    quad.point(buf[k]!, buf[k + 1]!, buf[k + 2]!, 0.36).point(buf[k + 4]!, buf[k + 5]!, buf[k + 6]!, 0.36);
  }
  quad.end();
  out.entities.add("dummy", quad.cx, quad.cy, 0, quad.rot, quad.hw, quad.hh, ORDER.dummy, set4(P0, x, y, facing, 1), set4(P1, rig.tiltDir, rig.tilt, time, seed)).depth = true;
}

/** How far a gun's light stays from the face of a wall its barrel pokes into (m). */
const LIGHT_CLEARANCE = 0.04;

/**
 * A light on a soldier's gun (a flashlight, a muzzle flash) held from the soldier's centre (x, y): flush against
 * a wall the barrel pokes into it, so a light inside a solid at least as tall as itself is pulled back along the
 * line from the centre to just in front of the face (the one 2.5D line rule, level at the light's height) — it
 * lights the room, not the far side of the wall. Over a lower solid (a crate) it stays: the light rows count that
 * tile, so the crate still shadows the floor behind it.
 */
export function keepLightOut(map: HeightQuery, x: number, y: number, light: { x: number; y: number; z: number }): void {
  const len = Math.hypot(light.x - x, light.y - y);
  if (len < 1e-6) return;
  const hit = traceLine(map, x, y, light.z, (light.x - x) / len, (light.y - y) / len, 0, len);
  if (!hit) return;
  const t = Math.max(0, hit.t - LIGHT_CLEARANCE) / len;
  light.x = x + (light.x - x) * t;
  light.y = y + (light.y - y) * t;
}

/** A weapon's light sits this far behind its muzzle (m). */
const LIGHT_BACK = 0.25;

/**
 * A flashlight's cone from `muzzle` (the weapon's light, `back` m behind its muzzle; 0: the lens of a torch itself)
 * along the barrel, into the body's own light; with `map` and the body's centre (x, y), kept out of the walls the
 * barrel pokes into (keepLightOut).
 */
export function addFlashlight(out: DrawLists, muzzle: Anchor, light: ConeLight, map?: HeightQuery, x = 0, y = 0, back = LIGHT_BACK): void {
  const d = Math.hypot(muzzle.dirX, muzzle.dirY) || 1;
  light.x = muzzle.x - (muzzle.dirX / d) * back;
  light.y = muzzle.y - (muzzle.dirY / d) * back;
  light.z = muzzle.z;
  light.cone.x = muzzle.dirX / d;
  light.cone.y = muzzle.dirY / d;
  if (map) keepLightOut(map, x, y, light);
  out.lights.add(light);
}
