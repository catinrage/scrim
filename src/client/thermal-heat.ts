/**
 * What is hot, as the thermal view sees it (thermal goggles; a drone's thermal camera): heat stamps
 * (render/frame.ts HeatStamp) from what the sim already has, by data, never by id. The thermal system
 * (client/systems/thermal.ts) sends them while the view shows; render/heat.ts draws them and glsl/post.ts thermalView
 * lays them on the cold world. On the view's scale (THERMAL): the world sits at ~0.04–0.30, a body at +0.38–+0.88.
 *
 *  - a living soldier: its whole articulated 3D body from its live RigPose — boots, shins, thighs, pelvis, torso,
 *    shoulders, upper arms, forearms, hands, neck, face, helmet crown, and cold held weapon silhouette — with
 *    anatomical thermal variation (hottest at neck/face/core, warm limbs, slightly insulated armor/helmet/boots, cold
 *    metal gun); burning (StatusDef.heat > 0), blazing white-hot with ground fire; iced over (an ice status look's
 *    `thermal`), cold blue-black across the whole articulated silhouette;
 *  - a fallen one: its articulated fallen body cooling over ~20 s;
 *  - a gun's barrel after firing: its shots, the sim's heat for one that heats (the minigun, a mounted MG, the laser)
 *    and a machine gun's shown heat (client/barrels.ts), glowing hot right over the cold weapon silhouette;
 *  - a beam (the laser's) and a flamethrower's stream: their line and where they strike, a moment;
 *  - a hot area (AreaDef.heat: a fire, a Molotov's pool, a patch, a flare) round itself as it is now; gas (an area drawn
 *    as gas) a faint cool haze, smoke (drawn as a cloud) a thin warm one; frost (drawn as frost) very cold;
 *  - a blast: a flash, then a hot spot fading; a flashbang's pop a small white flash;
 *  - a footprint: warm, gone in a couple of seconds;
 *  - a vehicle's engine warm while it runs (cooling after), its exhaust; a burning hull, a burning wreck, a
 *    smouldering one.
 */
import type { HeatStamp } from "../render/frame";
import { DRAW_SCALE } from "../render/render-constants";
import { itemAnchors } from "./looks";
import type { RigPose } from "./rig/body";
import type { V3 } from "./rig/vec";

export const THERMAL = {
  /** A living body: base heat, fallback shoulder capsule (half length, radius, eyes-below offset: m). */
  body: { heat: 0.8, half: 0.15, r: 0.33, below: 0.35 },
  /** Anatomical thermal multipliers per body part (× `body.heat`), for realistic FLIR contrast across flesh, gear, and boots. */
  part: {
    neck: 1.08,
    face: 1.05,
    head: 0.94,
    crown: 0.85,
    torso: 1.02,
    torsoArmored: 0.92,
    shoulders: 0.94,
    pelvis: 0.88,
    upperArm: 0.86,
    forearm: 0.82,
    hand: 0.84,
    thigh: 0.82,
    shin: 0.72,
    boot: 0.48,
  },
  /** An unfired weapon held in hand: cold metal/polymer silhouette that occludes chest warmth behind it. */
  weapon: { cold: -0.06, r: 0.036 },
  /** A fallen body: as warm as a living one at first, cooling (e-folding `cool` s: nothing left by ~20 s); fallback radius and height (m). */
  corpse: { heat: 0.8, cool: 6.5, r: 0.3, z: 0.2, least: 0.04 },
  /** Burning (a status with StatusDef.heat): the body this much hotter, and the ground round it (out to its heat m) this hot. */
  burning: { body: 0.6, ground: 0.7 },
  /** A gun's barrel: heat a shot and cooling a second (0..1), how hot at the top, its length back from the muzzle and radius (m). */
  barrel: { perShot: 0.09, cool: 0.12, heat: 0.95, length: 0.45, r: 0.052, least: 0.03 },
  /**
   * A beam or a stream: its line's heat and radius (m), its strike's, how long either shows (s); an enemy's is judged
   * for the fog of war in pieces this long (m), as a beam is drawn.
   */
  beam: { heat: 0.7, r: 0.06, strike: 1.6, strikeR: 0.35, fade: 0.2, piece: 2 },
  /** A hot area (AreaDef.heat): its core's heat (× its strength), out to its extent × its heat (m); seen this high (m). */
  area: { heat: 1.35, z: 0.3 },
  /** Gas (an area drawn as gas): a faint cool haze over its extent (× its strength), seen this high (m). */
  gas: { heat: -0.08, z: 0.8 },
  /** Smoke (an area drawn as a cloud): a thin, faintly warm haze over its extent (× its density): all that shows of it. */
  smoke: { heat: 0.06, z: 1.2 },
  // appended (the freeze grenade)
  /** Frost (an area drawn as frost): very cold over its extent (× its strength and density), low on the ground — deep blue to black. */
  frost: { heat: -0.95, z: 0.15 },
  /** A blast: its flash (for `flashTime` s, over this share of its radius, at most `max` m), then a hot spot fading. */
  blast: { flash: 2.4, flashTime: 0.18, share: 0.7, max: 6, spot: 0.8, spotShare: 0.35, spotMin: 0.6, spotMax: 3.5, cool: 2.8, life: 9 },
  /** A flashbang's pop: a small white-hot flash. */
  pop: { heat: 2.2, r: 1.0, time: 0.12 },
  /** A footprint: warm at first, gone in `life` s; at most `max` kept. */
  step: { heat: 0.3, r: 0.11, life: 2.2, max: 128, side: 0.1 },
  /** A vehicle's engine: warming over `warm` s while it runs, cooling over `cool` s; how hot, where (a share of its hull's length ahead). */
  engine: { heat: 0.55, warm: 8, cool: 40, nose: 0.32, exhaust: 0.8, exhaustR: 0.3 },
  /** A burning hull or wreck: how hot on it and on the ground round it; a smouldering wreck's heat. */
  hull: { heat: 1.2, ground: 0.5, smoulder: 0.45 },
  /** Instant muzzle flash gas cone on each shot (unsuppressed vs suppressed: heat, start/end radii, plume length, lifetime s). */
  muzzle: { heat: 1.65, suppressedHeat: 0.55, r: 0.13, r2: 0.23, suppressedR: 0.07, suppressedR2: 0.11, plume: 0.46, life: 0.085, max: 64 },
  /** In-flight hot projectiles: burning rocket exhaust plume, coasting rocket motor, burning/glowing thrown ordnance. */
  projectile: { rocketHeat: 1.85, rocketR: 0.14, plume: 0.55, motorHeat: 0.95, coastHeat: 0.55, motorR: 0.09, fireHeat: 1.25, fireR: 0.17, glowHeat: 0.95, glowR: 0.15 },
  /** Running buildings & machinery: generator core/exhaust, active sentry housing, built lamp head, chimney flue, energy core, smouldering ruin. */
  building: { genHeat: 0.68, genR: 0.34, genExhaust: 0.28, genExhaustR: 0.52, sentryHeat: 0.44, sentryR: 0.24, lampHeat: 0.88, lampR: 0.26, stackHeat: 0.66, stackR: 0.32, energyHeat: 0.40, energyR: 0.24, ruinHeat: 0.52 },
  /** Active drones: warm battery/motor housing in flight, and cooling battery wreck on the ground. */
  drone: { heat: 0.58, r: 0.21, wreckHeat: 0.52, wreckR: 0.25 },
  /** Lit map lamps (lanterns, bulkheads, streetlights, floodlights): bulb/housing warmth and radius (m). */
  lamp: { lanternHeat: 0.62, lanternR: 0.19, streetHeat: 0.68, streetR: 0.23, floodHeat: 0.88, floodR: 0.28 },
} as const;

export interface RigThermalOpts {
  /** Soldier wears ballistic armor (slightly insulates chest core vs neck/arms). */
  armored?: boolean;
  /** Limb radius multiplier (e.g. BONE_THIN for skeleton actors; default 1). */
  thin?: number;
  /** Emit a cold weapon silhouette for the item in hand (default true). */
  weapon?: boolean;
}

const SX = DRAW_SCALE.xy;
const SZ = DRAW_SCALE.z;

/** How warm a body is `age` s after it fell (0: gone). */
export function corpseHeat(age: number): number {
  const C = THERMAL.corpse;
  const h = C.heat * Math.exp(-Math.max(0, age) / C.cool);
  return h < C.least ? 0 : h;
}

/** A blast `age` s old of `radius` m: its flash (radius, heat; 0 once over) and its hot spot (radius, heat; 0 once cold). */
export function blastHeat(age: number, radius: number): { flashR: number; flash: number; spotR: number; spot: number } {
  const B = THERMAL.blast;
  const k = age / B.flashTime;
  const flashR = k < 1 ? Math.min(B.max, radius * B.share) * (0.45 + 0.55 * k) : 0;
  const spot = age < B.life ? B.spot * Math.exp(-age / B.cool) * Math.min(1, age / B.flashTime) : 0;
  return { flashR, flash: k < 1 ? B.flash * (1 - 0.5 * k) : 0, spotR: Math.min(B.spotMax, Math.max(B.spotMin, radius * B.spotShare)), spot };
}

/** An engine's warmth after `dt` s, running or not (0..1). */
export const engineWarmth = (warmth: number, running: boolean, dt: number): number =>
  running ? Math.min(1, warmth + dt / THERMAL.engine.warm) : Math.max(0, warmth - dt / THERMAL.engine.cool);

/**
 * Writes a frame's stamps into a list, from a pool of its own (no garbage once warm): `begin` each frame with the
 * frame's list, then `disc`, `capsule`, `limb`, `body`, and `rigBody`.
 */
export class HeatWriter {
  private readonly pool: HeatStamp[] = [];
  private used = 0;
  private out: HeatStamp[] = [];

  begin(out: HeatStamp[]): void {
    this.out = out;
    this.used = 0;
  }

  /** A capsule from (x, y, z) to (x2, y2, z2) with radii (r, r2), `heat` at its core (`body`: 3D depth-tested solid). */
  capsule(x: number, y: number, x2: number, y2: number, z: number, r: number, heat: number, body: boolean, z2 = z, r2 = r): void {
    if (heat === 0 || !(r > 0) || !(r2 > 0)) return;
    let s = this.pool[this.used];
    if (!s) this.pool.push((s = { x: 0, y: 0, x2: 0, y2: 0, z: 0, r: 0, heat: 0, body: false, z2: 0, r2: 0 }));
    this.used++;
    s.x = x;
    s.y = y;
    s.x2 = x2;
    s.y2 = y2;
    s.z = z;
    s.z2 = z2;
    s.r = r;
    s.r2 = r2;
    s.heat = heat;
    s.body = body;
    this.out.push(s);
  }

  disc(x: number, y: number, z: number, r: number, heat: number, body: boolean): void {
    this.capsule(x, y, x, y, z, r, heat, body, z, r);
  }

  /** Fallback single-capsule body (used when no RigPose is published yet). */
  body(x: number, y: number, angle: number, eye: number, extra = 0): void {
    const B = THERMAL.body;
    const px = -Math.sin(angle) * B.half;
    const py = Math.cos(angle) * B.half;
    this.capsule(x - px, y - py, x + px, y + py, Math.max(0.3, eye - B.below), B.r, B.heat + extra, true);
  }

  /** Helper: 3D tapered body-space capsule scaled to world coordinates. */
  private bodyLimb(a: V3, b: V3, ra: number, rb: number, heat: number): void {
    this.capsule(a.x * SX, a.y * SX, b.x * SX, b.y * SX, a.z * SZ, ra * SX, heat, true, b.z * SZ, rb * SX);
  }

  /**
   * Full articulated 3D human thermal signature from a live `RigPose` (standing, crouched, aiming, sprinting, or fallen):
   * boots, shins, thighs, pelvis, torso, shoulders, upper arms, forearms, hands, neck, face, insulated headgear crown,
   * and cold held weapon silhouette. `scale` is 1 for living soldiers and `corpseHeat / body.heat` for cooling corpses;
   * `extra` shifts temperature for burning (> 0) or chilled/frozen (< 0).
   */
  rigBody(pose: RigPose, scale = 1, extra = 0, opts?: RigThermalOpts): void {
    const P = THERMAL.part;
    const base = THERMAL.body.heat * scale;
    const thin = opts?.thin ?? 1;
    const h = (mult: number): number => base * mult + extra;

    // Spine axis U (pelvis -> chest) and head facing fh (mirrors render/glsl/entity-soldier.ts).
    let ux = pose.chest.x - pose.pelvis.x;
    let uy = pose.chest.y - pose.pelvis.y;
    let uz = pose.chest.z - pose.pelvis.z + 1e-4;
    const ul = Math.hypot(ux, uy, uz);
    ux /= ul;
    uy /= ul;
    uz /= ul;
    const hfx = Math.cos(pose.headYaw) * (1 - pose.fallen) + pose.chestForward.x * pose.fallen;
    const hfy = Math.sin(pose.headYaw) * (1 - pose.fallen) + pose.chestForward.y * pose.fallen;
    const hfz = pose.chestForward.z * pose.fallen;
    const fd = hfx * ux + hfy * uy + hfz * uz;
    let fx = hfx - ux * fd + 1e-4;
    let fy = hfy - uy * fd;
    let fz = hfz - uz * fd;
    const fl = Math.hypot(fx, fy, fz);
    fx /= fl;
    fy /= fl;
    fz /= fl;

    // Boots (cool insulated footwear extending slightly forward along footYaw).
    const bootH = h(P.boot);
    const blx = Math.cos(pose.footYawL) * 0.13;
    const bly = Math.sin(pose.footYawL) * 0.13;
    this.capsule(
      pose.ankleL.x * SX,
      pose.ankleL.y * SX,
      (pose.ankleL.x + blx) * SX,
      (pose.ankleL.y + bly) * SX,
      pose.ankleL.z * SZ,
      0.056 * SX * thin,
      bootH,
      true,
      Math.max(0.03, pose.ankleL.z - 0.02) * SZ,
      0.046 * SX * thin,
    );
    const brx = Math.cos(pose.footYawR) * 0.13;
    const bry = Math.sin(pose.footYawR) * 0.13;
    this.capsule(
      pose.ankleR.x * SX,
      pose.ankleR.y * SX,
      (pose.ankleR.x + brx) * SX,
      (pose.ankleR.y + bry) * SX,
      pose.ankleR.z * SZ,
      0.056 * SX * thin,
      bootH,
      true,
      Math.max(0.03, pose.ankleR.z - 0.02) * SZ,
      0.046 * SX * thin,
    );

    // Legs: shins and thighs.
    const shinH = h(P.shin);
    this.bodyLimb(pose.kneeL, pose.ankleL, 0.062 * thin, 0.052 * thin, shinH);
    this.bodyLimb(pose.kneeR, pose.ankleR, 0.062 * thin, 0.052 * thin, shinH);
    const thighH = h(P.thigh);
    this.bodyLimb(pose.hipL, pose.kneeL, 0.084 * thin, 0.066 * thin, thighH);
    this.bodyLimb(pose.hipR, pose.kneeR, 0.084 * thin, 0.066 * thin, thighH);

    // Pelvis / hips, torso core, and shoulders.
    this.bodyLimb(pose.hipL, pose.hipR, 0.12 * thin, 0.12 * thin, h(P.pelvis));
    this.capsule(
      (pose.pelvis.x + ux * 0.03) * SX,
      (pose.pelvis.y + uy * 0.03) * SX,
      (pose.chest.x + ux * 0.09) * SX,
      (pose.chest.y + uy * 0.09) * SX,
      (pose.pelvis.z + uz * 0.03) * SZ,
      0.145 * SX * thin,
      h(opts?.armored ? P.torsoArmored : P.torso),
      true,
      (pose.chest.z + uz * 0.09) * SZ,
      0.174 * SX * thin,
    );
    this.bodyLimb(pose.shoulderL, pose.shoulderR, 0.096 * thin, 0.096 * thin, h(P.shoulders));

    // Upper arms, forearms, and warm hands.
    const upArmH = h(P.upperArm);
    this.bodyLimb(pose.shoulderL, pose.elbowL, 0.068 * thin, 0.056 * thin, upArmH);
    this.bodyLimb(pose.shoulderR, pose.elbowR, 0.068 * thin, 0.056 * thin, upArmH);
    const foreH = h(P.forearm);
    this.bodyLimb(pose.elbowL, pose.handL, 0.055 * thin, 0.046 * thin, foreH);
    this.bodyLimb(pose.elbowR, pose.handR, 0.055 * thin, 0.046 * thin, foreH);
    const handH = h(P.hand);
    const handR = 0.048 * SX * thin;
    this.disc(pose.handL.x * SX, pose.handL.y * SX, (pose.handL.z + 0.015) * SZ, handR, handH, true);
    this.disc(pose.handR.x * SX, pose.handR.y * SX, (pose.handR.z + 0.015) * SZ, handR, handH, true);

    // Neck (hot exposed skin), face (hot front of head), and headgear crown (slightly insulated).
    this.capsule(
      (pose.chest.x + ux * 0.17) * SX,
      (pose.chest.y + uy * 0.17) * SX,
      (pose.head.x - ux * 0.02) * SX,
      (pose.head.y - uy * 0.02) * SX,
      (pose.chest.z + uz * 0.17) * SZ,
      0.06 * SX * thin,
      h(P.neck),
      true,
      (pose.head.z - uz * 0.02) * SZ,
      0.056 * SX * thin,
    );
    const bob = 1 + pose.bob;
    this.disc(pose.head.x * SX, pose.head.y * SX, pose.head.z * SZ, 0.098 * bob * SX, h(P.head), true);
    this.disc(
      (pose.head.x + fx * 0.032) * SX,
      (pose.head.y + fy * 0.032) * SX,
      (pose.head.z + fz * 0.032) * SZ,
      0.082 * bob * SX,
      h(P.face),
      true,
    );
    this.disc(
      (pose.head.x + ux * 0.038 - fx * 0.012) * SX,
      (pose.head.y + uy * 0.038 - fy * 0.012) * SX,
      (pose.head.z + uz * 0.038 - fz * 0.012) * SZ,
      0.102 * bob * SX,
      h(P.crown),
      true,
    );

    // Cold weapon silhouette in hand (occludes chest heat behind the gun; hot fired barrel overlays it from thermal.ts).
    if (opts?.weapon !== false && pose.weapon.id) {
      const g = itemAnchors(pose.weapon.id, pose.weapon.mode);
      if (g && g.muzzle > 0.1) {
        const w = pose.weapon;
        const cp = Math.cos(w.pitch);
        const sp = Math.sin(w.pitch);
        const cy = Math.cos(w.yaw);
        const sy = Math.sin(w.yaw);
        const alongA = g.butt;
        const alongB = Math.max(g.muzzle, g.tip ?? g.muzzle);
        const fA = alongA * cp - g.bore * sp;
        const fB = alongB * cp - g.bore * sp;
        this.capsule(
          (w.origin.x + cy * fA) * SX,
          (w.origin.y + sy * fA) * SX,
          (w.origin.x + cy * fB) * SX,
          (w.origin.y + sy * fB) * SX,
          (w.origin.z + alongA * sp + g.bore * cp) * SZ,
          THERMAL.weapon.r * SX,
          THERMAL.weapon.cold,
          true,
          (w.origin.z + alongB * sp + g.bore * cp) * SZ,
          THERMAL.weapon.r * 0.85 * SX,
        );
      }
    }
  }
}
