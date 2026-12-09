/**
 * World thermal sources beyond soldiers, blasts, areas, and vehicles (client/systems/thermal.ts):
 *  - in-flight hot projectiles (burning rocket motors & exhaust plumes, burning Molotovs/flares/meteors, glowing orbs);
 *  - running buildings & machinery (generators + exhaust, active sentries + hot barrels, lit built floodlights,
 *    smoke stacks, active arcane/tech spires, and smouldering building ruins);
 *  - active drones (hot battery/motors in flight and cooling wrecks);
 *  - lit map lamps (lanterns, bulkheads, streetlights, and floodlights — following switches, fuse boxes, shot-out
 *    bulbs, and time of day).
 *
 * Every source is driven strictly by sim data (never by hardcoded id) and obeys fog of war and drone sky occlusion.
 */
import { BUILDING } from "../../sim/build/building";
import { powered } from "../../sim/build/power";
import { RUIN } from "../../sim/build/ruin";
import type { LightState } from "../../sim/build/work-light";
import { LIT } from "../../sim/build/work-light";
import { AREAS, BUILDINGS, DRONES, PROJECTILES } from "../../sim/content";
import { DRONE } from "../../sim/drone/drone";
import { BULKHEAD_OUT, PROP_INFO, STREET_ARM } from "../../sim/map-types";
import { PROJECTILE } from "../../sim/projectiles/projectile";
import { friendly } from "../../sim/teams/teams";
import type { Pose } from "../interpolate";
import { lampPower } from "../lamp-power";
import { hullSeenByEye } from "../renderers/fog";
import type { ClientContext, FrameInfo } from "../system";
import { floodlightPower, lanternPower } from "./map-lights";
import { THERMAL, type HeatWriter } from "../thermal-heat";
import { viewRect } from "../world-props";

export interface ThermalEnv {
  readonly ctx: ClientContext;
  readonly frame: FrameInfo;
  readonly writer: HeatWriter;
  readonly pose: Pose;
  readonly open: (x: number, y: number, z: number) => boolean;
  readonly oursId: (ownerId: number) => boolean;
}

/** In-flight hot projectiles: rocket motors & exhaust plumes, burning Molotovs/flares/meteors, glowing seared orbs. */
export function stampProjectiles(env: ThermalEnv): void {
  const { ctx, frame, writer, pose, open, oursId } = env;
  const vis = ctx.visibility;
  const P = THERMAL.projectile;
  for (const p of ctx.sim.world.all(PROJECTILE)) {
    const def = PROJECTILES.find(p.def);
    if (!def) continue;
    const isRocket = def.motion === "rocket" && p.dudAt < 0;
    const isFire =
      (def.payload.kind === "area" && (AREAS.find(def.payload.area)?.heat ?? 0) > 0) ||
      (def.payload.kind === "blast" && def.payload.leaves !== undefined && (AREAS.find(def.payload.leaves.area)?.heat ?? 0) > 0);
    const isGlow = def.sears !== undefined || (def.light ?? 0) > 0;
    if (!isRocket && !isFire && !isGlow) continue;

    frame.interp.pose(p.id, p.x, p.y, p.z, p.angle, frame.alpha, pose);
    const z = Math.max(0.12, pose.z);
    if (!(oursId(p.owner) || vis.canSee(pose.x, pose.y, z)) || !open(pose.x, pose.y, z)) continue;

    if (isRocket) {
      const burning = p.age <= (def.thrust?.burn ?? 0);
      if (burning) {
        const dx = Math.cos(pose.angle);
        const dy = Math.sin(pose.angle);
        writer.capsule(pose.x, pose.y, pose.x - dx * P.plume, pose.y - dy * P.plume, z, P.rocketR, P.rocketHeat, false, z, P.rocketR * 0.65);
        writer.disc(pose.x, pose.y, z, P.motorR, P.motorHeat, true);
      } else {
        writer.disc(pose.x, pose.y, z, P.motorR, P.coastHeat, true);
      }
      continue;
    }
    if (isFire) {
      writer.disc(pose.x, pose.y, z, P.fireR, P.fireHeat, false);
    } else {
      writer.disc(pose.x, pose.y, z, P.glowR, P.glowHeat, false);
    }
  }
}

/** Running buildings & machinery (generators, sentries + hot barrels, lit floodlights, smokestacks, energy cores) and smouldering ruins. */
export function stampBuildings(env: ThermalEnv): void {
  const { ctx, writer, open } = env;
  const vis = ctx.visibility;
  const B = THERMAL.building;
  for (const b of ctx.sim.world.all(BUILDING)) {
    if (b.progress < 1) continue;
    const def = BUILDINGS.find(b.def);
    if (!def || def.works.length === 0) continue;
    const g = def.geometry;
    const hull = g.kind === "object" ? g : { length: g.length, width: g.width, height: g.height };
    if (!hullSeenByEye(ctx, b.owner, b.team, b.x, b.y, b.angle, hull)) continue;
    const isPowered = powered(ctx.sim, b, def);
    let mountIdx = 0;
    for (let i = 0; i < def.works.length; i++) {
      const w = def.works[i]!;
      const st = b.work[i];
      if (w.kind === "power") {
        const z = hull.height * 0.78;
        if (!open(b.x, b.y, z)) continue;
        writer.disc(b.x, b.y, z, B.genR, B.genHeat, true);
        writer.disc(b.x, b.y, hull.height * 0.92, B.genExhaustR, B.genExhaust, false);
      } else if (w.kind === "sentry") {
        const mount = b.mounts[mountIdx++];
        const z = hull.height * 0.72;
        if (isPowered && open(b.x, b.y, z)) {
          writer.disc(b.x, b.y, z, B.sentryR, B.sentryHeat, true);
        }
        if (mount && mount.item.heat >= THERMAL.barrel.least && open(b.x, b.y, z + 0.15)) {
          const dx = Math.cos(mount.yaw);
          const dy = Math.sin(mount.yaw);
          writer.capsule(b.x + dx * 0.18, b.y + dy * 0.18, b.x + dx * 0.65, b.y + dy * 0.65, z + 0.15, THERMAL.barrel.r, THERMAL.barrel.heat * mount.item.heat, true);
        }
      } else if (w.kind === "light") {
        const ls = st as LightState | undefined;
        const warm = ls?.warm ?? 0;
        if (warm <= 0.05) continue;
        const lx = b.x + Math.cos(b.angle) * LIT.out;
        const ly = b.y + Math.sin(b.angle) * LIT.out;
        if (!open(lx, ly, w.z)) continue;
        writer.disc(lx, ly, w.z, B.lampR, B.lampHeat * warm, false);
      } else if (w.kind === "smokestack") {
        if (!isPowered || !open(b.x, b.y, hull.height)) continue;
        writer.disc(b.x, b.y, hull.height, B.stackR, B.stackHeat, false);
      } else if (w.kind === "mirror" || w.kind === "obelisk" || w.kind === "ward") {
        if (!isPowered) continue;
        const z = hull.height * 0.68;
        if (!open(b.x, b.y, z)) continue;
        writer.disc(b.x, b.y, z, B.energyR, B.energyHeat, true);
      }
    }
  }
  for (const r of ctx.sim.world.all(RUIN)) {
    const def = BUILDINGS.find(r.def);
    if (!def || def.wreck.burn <= 0 || r.age > def.wreck.burn) continue;
    if (!vis.canSee(r.x, r.y, 0.3) || !open(r.x, r.y, 0.3)) continue;
    const g = def.geometry;
    const radius = Math.max(0.4, Math.hypot(g.length, g.width) * 0.38);
    const k = 1 - r.age / def.wreck.burn;
    writer.disc(r.x, r.y, 0.25, radius, B.ruinHeat * k, false);
  }
}

/** Active drones (warm battery & motors in flight, and cooling wrecks on the floor). */
export function stampDrones(env: ThermalEnv): void {
  const { ctx, frame, writer, pose, open, oursId } = env;
  const vis = ctx.visibility;
  const D = THERMAL.drone;
  const me = ctx.localId >= 0 ? ctx.sim.soldier(ctx.localId) : undefined;
  for (const d of ctx.sim.world.all(DRONE)) {
    if (d.mode === "idle") continue;
    const def = DRONES.find(d.def);
    if (!def) continue;
    frame.interp.pose(d.id, d.x, d.y, d.z, d.angle, frame.alpha, pose);
    const z = Math.max(0.15, pose.z);
    const allied = oursId(d.owner) || (me !== undefined && friendly(ctx.sim.state, me, d));
    if (!(allied || vis.canSee(pose.x, pose.y, z)) || !open(pose.x, pose.y, z)) continue;
    if (d.mode === "wreck") {
      const k = Math.max(0, 1 - d.timer / Math.max(0.1, def.wreckTime));
      if (k > 0.03) writer.disc(pose.x, pose.y, 0.15, D.wreckR, D.wreckHeat * k, false);
    } else {
      writer.disc(pose.x, pose.y, z, D.r, D.heat, true);
    }
  }
}

/** Lit map lamps (lanterns, bulkheads, streetlights, floodlights) visible inside the camera view. */
export function stampLamps(env: ThermalEnv): void {
  const { ctx, writer, open } = env;
  const vis = ctx.visibility;
  const L = THERMAL.lamp;
  const cam = ctx.camera.view();
  const rect = viewRect(cam.x, cam.y, cam.viewHeight, ctx.aspect(), 2);
  const power = lampPower(ctx.sim);
  const hours = ctx.settings.timeOfDay;
  const flood = floodlightPower(hours);
  const lantern = lanternPower(hours);
  for (const p of ctx.sim.map.data.props) {
    const light = PROP_INFO[p.kind].light;
    if (!light) continue;
    if (p.x < rect.x0 || p.x > rect.x1 || p.y < rect.y0 || p.y > rect.y1) continue;
    const on = power.ofProp(p.id);
    if (on <= 0.05) continue;
    let lx = p.x;
    let ly = p.y;
    let lz = light.height;
    let heat = 0;
    let r: number = L.lanternR;
    if (p.kind === "streetlight") {
      if (flood <= 0.01) continue;
      lx += Math.cos(p.rot) * STREET_ARM * p.scale;
      ly += Math.sin(p.rot) * STREET_ARM * p.scale;
      lz = light.height * p.scale;
      heat = L.streetHeat * on * flood;
      r = L.streetR;
    } else if (p.kind === "floodlight") {
      if (flood <= 0.01) continue;
      lx += Math.cos(p.rot) * 0.35;
      ly += Math.sin(p.rot) * 0.35;
      heat = L.floodHeat * on * flood;
      r = L.floodR;
    } else {
      const hung = p.kind === "bulkhead" ? BULKHEAD_OUT : 0;
      lx += Math.cos(p.rot) * hung;
      ly += Math.sin(p.rot) * hung;
      heat = L.lanternHeat * on * lantern;
      r = L.lanternR;
    }
    if (heat <= 0.04) continue;
    // Check sight at the lamp's bulb (or just below ceiling height for hanging lanterns).
    const sightZ = Math.min(lz, 1.8);
    if (!vis.canSee(lx, ly, sightZ) || !open(lx, ly, lz)) continue;
    writer.disc(lx, ly, lz, r, heat, false);
  }
}
