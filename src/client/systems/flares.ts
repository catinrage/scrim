/**
 * Burning things (ROADMAP Phase 5: the flare; BURN_LOOKS, by the area they
 * light — a flare's projectile burns in the air too, its payload naming the
 * area): a bright, flickering light that really lights the place round it (a
 * point light shadowed like the others), the burning end's flame, sparks
 * spitting off it and bouncing on the floor, and a plume of smoke drifting
 * away on the one wind (sim/weather.ts windAt). Where it lies, the stick
 * itself (its model, its end lit); it dies down over the area's fade. In the
 * air (thrown lit): the flame, a light and a trail of sparks round it — its
 * body is the projectile renderer's.
 *
 * The light always shows (it lights what the eye sees); the stick, the flame,
 * the sparks and the smoke of an enemy's flare the eye cannot see do not.
 */
import { AREA, areaExtent, type AreaEntity } from "../../sim/areas/area";
import { PROJECTILES } from "../../sim/content";
import { PROJECTILE, type ProjectileEntity } from "../../sim/projectiles/projectile";
import { windAt, type WindNow } from "../../sim/weather";
import { friendly } from "../../sim/teams/teams";
import type { CameraView } from "../../render/frame";
import type { DrawLists } from "../frame-builder";
import { BURN_LOOKS, type BurnLook } from "../looks";
import { drawModel, placeOf } from "../looks/model-draw";
import { itemModelRow } from "../looks/model-items";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import { darkness } from "../sky";
import type { ClientContext, ClientSystem } from "../system";
import { budgeted, TIER } from "./effects-core";

/** Sparks and smoke puffs a second off a burning end, and the smoke's share of the wind. */
const RATE = { sparks: 38, smoke: 7, flying: 60 } as const;
const WIND_SHARE = 0.35;
/** The stick drawn larger than life (as a thrown one), its end this far along it (m, life size). */
const STICK = { scale: 1.5, tip: 0.12, radius: 0.018 } as const;
/** Its light's strength by day, as a share of the night's. */
const DAY_LIGHT = 0.3;
/** Priority of its light: under explosions and flashes, over lamps. */
const LIGHT_PRIORITY = 3;

const place = placeOf();
const ANIM: [number, number, number, number] = [0, 1, 0, 0];
place.anim = ANIM;
const FLAME: [number, number, number] = [0, 0, 0];
const flame: FrameParticle = { x: 0, y: 0, z: 0, size: 0, color: FLAME, alpha: 1, kind: GLOW_KIND.Flame };
const extent = { radius: 0, density: 0 };
const wind: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };

/** What a projectile burns as while it flies (its payload's area's look), if anything. */
function burnOf(p: ProjectileEntity): BurnLook | undefined {
  const payload = PROJECTILES.get(p.def).payload;
  return payload.kind === "area" ? BURN_LOOKS.find(payload.area) : undefined;
}

export function flaresSystem(): ClientSystem {
  /** Each burning area's stick: which way it lies (the heading it was thrown on, handed over as it lands). */
  const sticks = new Map<number, number>();
  /** Each burning projectile's heading while it flies. */
  const headings = new Map<number, number>();
  /** Fractions of a spark or a puff owed, by entity. */
  const owed = new Map<number, { sparks: number; smoke: number }>();
  const offs: (() => void)[] = [];
  const owedOf = (id: number) => {
    let o = owed.get(id);
    if (!o) owed.set(id, (o = { sparks: 0, smoke: 0 }));
    return o;
  };
  return {
    name: "flares",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("area", (e) => {
          if (BURN_LOOKS.find(e.def)) sticks.set(e.areaId, headings.get(e.sourceId) ?? (e.areaId * 2.39996) % (Math.PI * 2));
        }),
        ev.on("entityEnd", (e) => {
          sticks.delete(e.entityId);
          owed.delete(e.entityId);
          // A projectile's heading stays a frame for its area to take (the `area` event comes after its `entityEnd`).
          if (e.kind !== PROJECTILE.id) headings.delete(e.entityId);
        }),
        ev.on("reset", () => {
          sticks.clear();
          headings.clear();
          owed.clear();
        }),
      );
    },
    update(ctx, frame) {
      if (frame.dt <= 0) return;
      for (const p of ctx.sim.world.all(PROJECTILE)) {
        const look = burnOf(p);
        if (!look) continue;
        if (Math.hypot(p.vx, p.vy) > 0.3) headings.set(p.id, Math.atan2(p.vy, p.vx));
        if (!hidden(ctx, p.owner, p.team, p.x, p.y, p.z)) spit(ctx, p.id, owedOf(p.id), look, p.x, p.y, p.z + 0.03, frame.dt, 1, true);
      }
      for (const a of ctx.sim.world.all(AREA)) {
        const look = BURN_LOOKS.find(a.def);
        if (!look) continue;
        const k = areaExtent(a, extent).density;
        const tip = tipOf(ctx, a, sticks.get(a.id) ?? 0);
        if (k > 0 && !hidden(ctx, a.owner, a.team, tip.x, tip.y, tip.z)) spit(ctx, a.id, owedOf(a.id), look, tip.x, tip.y, tip.z, frame.dt, k, false);
      }
    },
    draw(ctx, frame, out) {
      const cam = ctx.camera.view();
      const t = frame.time;
      // By day a flare's light is a glow against the sun; at night it lights the place.
      const day = DAY_LIGHT + (1 - DAY_LIGHT) * darkness(ctx.settings.timeOfDay);
      for (const p of ctx.sim.world.all(PROJECTILE)) {
        const look = burnOf(p);
        if (!look) continue;
        const pose = frame.interp.pose(p.id, p.x, p.y, p.z, p.angle, frame.alpha, POSE);
        const f = flicker(look, t, p.id);
        out.lights.add({ x: pose.x, y: pose.y, z: pose.z + 0.25, color: tint(look.light, f * 0.7 * day), radius: look.radius * 0.6, shadows: true, priority: LIGHT_PRIORITY });
        if (!hidden(ctx, p.owner, p.team, pose.x, pose.y, pose.z)) burn(ctx, look, pose.x, pose.y, pose.z + 0.03, f, 1);
      }
      for (const a of ctx.sim.world.all(AREA)) {
        const look = BURN_LOOKS.find(a.def);
        if (!look) continue;
        const k = areaExtent(a, extent).density;
        if (k <= 0) continue;
        const yaw = sticks.get(a.id) ?? 0;
        const tip = tipOf(ctx, a, yaw);
        const f = flicker(look, t, a.id) * k;
        out.lights.add({ x: tip.x, y: tip.y, z: tip.z + 0.32, color: tint(look.light, f * day), radius: look.radius * (0.75 + 0.25 * k), shadows: true, priority: LIGHT_PRIORITY });
        if (hidden(ctx, a.owner, a.team, tip.x, tip.y, tip.z)) continue;
        stick(ctx, out, cam, a, yaw, k);
        burn(ctx, look, tip.x, tip.y, tip.z, f, k);
      }
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}

const POSE = { x: 0, y: 0, z: 0, angle: 0 };
const TIP = { x: 0, y: 0, z: 0 };

/** Where a lying flare's burning end is: its origin (where it came to rest) along its yaw. */
function tipOf(ctx: ClientContext, a: AreaEntity, yaw: number): typeof TIP {
  const ground = ctx.sim.map.groundAt(a.originX, a.originY);
  TIP.x = a.originX + Math.cos(yaw) * STICK.tip * STICK.scale;
  TIP.y = a.originY + Math.sin(yaw) * STICK.tip * STICK.scale;
  TIP.z = ground + STICK.radius * STICK.scale;
  return TIP;
}

/** Its light's flicker now (0..1+): a burning flare sputters. */
function flicker(look: BurnLook, t: number, id: number): number {
  const wobble = Math.sin(t * 13.1 + id) * Math.sin(t * 7.7 + id * 1.7) * 0.5 + 0.5;
  return 1 - look.flicker * (0.55 * wobble + 0.45 * Math.random());
}

const tint = (c: readonly number[], k: number): [number, number, number] => [c[0]! * k, c[1]! * k, c[2]! * k];

/** The stick lying where it came to rest, its end lit while it burns. */
function stick(ctx: ClientContext, out: DrawLists, cam: CameraView, a: AreaEntity, yaw: number, k: number): void {
  const row = itemModelRow(a.item);
  if (row === 0) return;
  const ground = ctx.sim.map.groundAt(a.originX, a.originY);
  place.x = a.originX;
  place.y = a.originY;
  place.z = ground + STICK.radius * STICK.scale;
  place.yaw = yaw;
  place.pitch = 0;
  place.roll = Math.PI / 2;
  place.scale = STICK.scale;
  ANIM[1] = k > 0.05 ? 1 : 0;
  place.baseX = a.originX;
  place.baseY = a.originY;
  place.floor = ground;
  place.shadow = 0.25;
  drawModel(out, cam, row, place, 3);
}

/** The burning end's flame this frame: a hot core and a softer lick round it, as strong as it burns. */
function burn(ctx: ClientContext, look: BurnLook, x: number, y: number, z: number, f: number, k: number): void {
  flame.x = x;
  flame.y = y;
  flame.z = z + 0.02;
  flame.size = look.size * (0.85 + 0.3 * f) * (0.4 + 0.6 * k);
  FLAME[0] = look.flame[0] * f;
  FLAME[1] = look.flame[1] * f;
  FLAME[2] = look.flame[2] * f;
  flame.kind = GLOW_KIND.Glow;
  ctx.glow.emit(flame);
  flame.size *= 2.6;
  FLAME[0] *= 0.3;
  FLAME[1] *= 0.22;
  FLAME[2] *= 0.2;
  flame.z = z + 0.06;
  flame.kind = GLOW_KIND.Flame;
  flame.seed = Math.random();
  ctx.glow.emit(flame);
}

/** Sparks spat off a burning end (bouncing on the floor), and smoke drifting off downwind, at their rates × `k`. */
function spit(ctx: ClientContext, _id: number, o: { sparks: number; smoke: number }, look: BurnLook, x: number, y: number, z: number, dt: number, k: number, flying: boolean): void {
  o.sparks += (flying ? RATE.flying : RATE.sparks) * k * dt;
  o.smoke += (flying ? RATE.smoke * 0.5 : RATE.smoke) * k * dt;
  const sparks = budgeted(ctx.glow, Math.floor(o.sparks), TIER.Cosmetic);
  o.sparks -= Math.floor(o.sparks);
  for (let i = 0; i < sparks; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = flying ? 0.4 + Math.random() * 0.8 : 0.6 + Math.random() * 1.8;
    const s = 0.7 + Math.random() * 0.6;
    ctx.glow.spawn({ x, y, z: z + 0.02, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 0.8 + Math.random() * 2.2, life: 0.25 + Math.random() * 0.7, size: 0.011 + Math.random() * 0.008, color: [look.spark[0] * s, look.spark[1] * s, look.spark[2] * s], kind: GLOW_KIND.Spark, stretch: 0.02, gravity: 9.8, drag: 0.6, bounce: true, restitution: 0.35, friction: 0.5 });
  }
  const puffs = budgeted(ctx.lit, Math.floor(o.smoke), TIER.Cosmetic);
  o.smoke -= Math.floor(o.smoke);
  if (puffs === 0) return;
  windAt(ctx.sim.rules, ctx.sim.state.time, wind);
  for (let i = 0; i < puffs; i++) {
    const s = 0.85 + Math.random() * 0.3;
    ctx.lit.spawn({ x, y, z: z + 0.08, vx: wind.x * WIND_SHARE + (Math.random() - 0.5) * 0.15, vy: wind.y * WIND_SHARE + (Math.random() - 0.5) * 0.15, vz: 0.35 + Math.random() * 0.35, life: 3 + Math.random() * 2.5, size: 0.08 + Math.random() * 0.05, sizeEnd: 0.7 + Math.random() * 0.5, color: [look.smoke[0] * s, look.smoke[1] * s, look.smoke[2] * s], alpha: 0.42, drag: 0.4, kind: LIT_KIND.Smoke, fadeIn: 0.15, fadeOut: 2.2 });
  }
}

const side = { id: -1, team: -1 };

/** Is an enemy's burning thing at (x, y, z) out of the local eye's sight? (Its light still shows.) */
function hidden(ctx: ClientContext, owner: number, team: number, x: number, y: number, z: number): boolean {
  const vis = ctx.visibility;
  if (!vis.enabled || team < 0) return false;
  const me = ctx.sim.soldier(ctx.localId);
  if (!me) return false;
  side.id = owner;
  side.team = team;
  return !friendly(ctx.sim.state, me, side) && !vis.canSee(x, y, z + 0.1);
}
