/**
 * What buildings show round them (Buildings; their bodies are the renderers': client/renderers/building.ts, ruin.ts):
 *
 *  - a builder's blows: sparks off steel, chips off timber, dust off cloth where the wrench comes down, on the beat
 *    of the rig's hands (client/rig/kit-hands.ts WORK_BLOW) and of the hammering (audio/build-sounds.ts);
 *  - a site laid (dust kicked up round its footprint), a building finished (a ring of dust settling off it), one
 *    taken down (its loose bits dropped where it stood);
 *  - a blow landing: what it knocks off by what the building is made of; a lamp's head shot out — glass, sparks, a
 *    blue-white pop;
 *  - hurt: smoke leaking from it, sparks now and then from a steel one;
 *  - the break-up: its panels, planks or tatters thrown out, a cloud of dust, a scorch where it stood — and over the
 *    ruin, for as long as it smoulders, flames (a fire volume), embers, smoke and their light.
 *
 * An enemy's the eye cannot see shows nothing (the effects' rule, effects-core.ts `hidden`); a break-up's light and
 * its ruin's are never hidden.
 */
import type { RGB } from "../../../core/math";
import { DECAL_KIND } from "../../../render/decal-layout";
import type { DecalStamp } from "../../../render/frame";
import { BUILDING } from "../../../sim/build/building";
import { nearestOn } from "../../../sim/build/geometry";
import { isLabour } from "../../../sim/build/labour";
import { RUIN } from "../../../sim/build/ruin";
import type { BuildingDef, BuildingEntity, RuinEntity } from "../../../sim/build/types";
import { BUILDINGS } from "../../../sim/content";
import type { SimEventMap } from "../../../sim/events";
import type { Surface } from "../../../sim/map-types";
import { windAt } from "../../../sim/weather";
import { FIRE_MODE, FireVolumes, fireVolume, solidsNear } from "../../fire-volume";
import type { LightInput } from "../../frame-builder";
import { BUILDING_LOOKS, type BuildingLook } from "../../looks/buildings";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { hurtOf } from "../../renderers/building";
import { WORK_BLOW } from "../../rig/kit-hands";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem } from "../../system";
import { fireFlicker, fireSeen } from "../area-fire";
import { FxEnv, PRIORITY, TIER } from "../effects-core";
import { CHIPS, DUST, SCORCH, SPARK, scale } from "../effects-palette";
import { spawnEmber } from "../fire-embers";
import type { Known } from "../../../sim/known";
import { ownSoldier } from "../../../sim/view";

const TAU = Math.PI * 2;
/** What a building's look calls what it is made of, as the effects' surfaces. */
const SURFACE: Readonly<Record<BuildingLook["surface"], Surface>> = { metal: "metal", wood: "wood", canvas: "cloth", sand: "sand", concrete: "stone" };
/** Where a builder's blow lands: this far ahead of the body (m), this high. */
const BLOW = { ahead: 0.5, z: 0.45 } as const;
/** A lamp's head shot out: its pop's light (HDR), reach (m) and life (s). */
const POP = { color: [3.2, 3.6, 4.6] as RGB, radius: 7, life: 0.14 } as const;
/** Smoke off a hurt building (puffs a second at its end) and off a smouldering ruin; a ruin's embers a second. */
const LEAK = { hurt: 5, ruin: 9, embers: 6, from: 0.18 } as const;
/** A ruin's fire: its flames' look, and its light (HDR at full, reach m). */
const RUIN_FIRE = { bright: 2.1, heat: 0.72, soot: 0.55, grain: 1.9, lean: 0.28, maxLean: 0.8, light: [2.4, 0.9, 0.22] as RGB, radius: 8 } as const;
const SOOT: RGB = [0.07, 0.065, 0.06];

/** A channel of work under way: when it began (sim time), and how many of its blows have been shown. */
interface Labour {
  at: number;
  shown: number;
}

export function buildFxSystem(): ClientSystem {
  let fx: FxEnv | null = null;
  const labours = new Map<number, Labour>();
  /** Smoke, sparks and embers owed, by entity. */
  const owed = new Map<number, number>();
  const burning = new Map<number, LightInput & { color: [number, number, number] }>();
  const stamps: DecalStamp[] = [];
  const fires = new FireVolumes(8);
  const vol = fireVolume(FIRE_MODE.Box);
  const gust = { x: 0, y: 0, speed: 0, gust: 0 };
  const at = { x: 0, y: 0 };
  let offs: (() => void)[] = [];

  const range = (a: number, b: number): number => fx!.rng.range(a, b);
  const lookOf = (def: string): BuildingLook | undefined => BUILDING_LOOKS.find(def);

  /** What a blow at (x, y, z) travelling `angle` knocks off something made of `surf`: `n` 0..1 how hard. */
  function knock(ctx: ClientContext, surf: Surface, x: number, y: number, z: number, angle: number, n: number): void {
    const back = angle + Math.PI;
    if (surf === "metal") {
      const sparks = fx!.budget(ctx.glow, Math.round(4 + 8 * n), TIER.Normal);
      for (let i = 0; i < sparks; i++) {
        const a = back + range(-1.2, 1.2);
        const v = range(1.5, 5.5);
        ctx.glow.spawn({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: range(-0.5, 2.5), life: range(0.12, 0.32), size: range(0.014, 0.028), color: scale(SPARK, range(0.7, 1.2)), kind: GLOW_KIND.Spark, stretch: 0.03, gravity: 9.8, drag: 1.5 });
      }
      return;
    }
    const chips = fx!.budget(ctx.lit, Math.round(2 + 4 * n), TIER.Cosmetic);
    for (let i = 0; i < chips; i++) {
      const a = back + range(-1.1, 1.1);
      const v = range(0.8, 3);
      const cloth = surf === "cloth";
      ctx.lit.spawn({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: range(0.4, 2.2), life: range(1.2, 2.4), size: range(0.02, cloth ? 0.05 : 0.035), color: scale(CHIPS[surf], range(0.7, 1.15)), gravity: cloth ? 3.2 : 9.8, drag: cloth ? 2.2 : 0.5, kind: LIT_KIND.Slab, bounce: true, restitution: 0.2, friction: 0.5, angle: a, spin: range(-9, 9), fadeIn: 1e-4, fadeOut: 0.7 });
    }
    if (fx!.budget(ctx.lit, 1, TIER.Cosmetic) > 0) ctx.lit.spawn({ x, y, z, vx: Math.cos(back) * 0.5, vy: Math.sin(back) * 0.5, vz: 0.35, life: range(0.6, 1), size: 0.07, sizeEnd: range(0.3, 0.45), color: scale(DUST[surf], range(0.8, 1.05)), alpha: 0.4, drag: 2.2, kind: LIT_KIND.Dust });
  }

  /** Dust kicked up round the footprint of `def` at (x, y) facing `angle`: `puffs` of it, moving out at `speed`. */
  function dustRound(ctx: ClientContext, def: BuildingDef, x: number, y: number, angle: number, puffs: number, speed: number): void {
    const surf = ctx.sim.map.floorSurface(Math.floor(x), Math.floor(y));
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const n = fx!.budget(ctx.lit, puffs, TIER.Cosmetic);
    for (let i = 0; i < n; i++) {
      // A point on the box's edge, and the way out of it there.
      const a = range(0, TAU);
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const k = 1 / Math.max(Math.abs(ux) / (def.geometry.length / 2), Math.abs(uy) / (def.geometry.width / 2));
      const lx = ux * k;
      const ly = uy * k;
      const out = range(0.6, 1.2) * speed;
      ctx.lit.spawn({ x: x + c * lx - s * ly, y: y + s * lx + c * ly, z: range(0.05, 0.25), vx: (c * ux - s * uy) * out, vy: (s * ux + c * uy) * out, vz: range(0.15, 0.5), life: range(0.9, 1.7), size: range(0.12, 0.2), sizeEnd: range(0.5, 0.85), color: scale(DUST[surf], range(0.8, 1.05)), alpha: 0.42, drag: 2.2, kind: LIT_KIND.Dust, fadeIn: 0.05, fadeOut: 0.8 });
    }
  }

  function onBuilding(ctx: ClientContext, e: SimEventMap["building"]): void {
    const def = BUILDINGS.find(e.def);
    const look = lookOf(e.def);
    const thing = ctx.sim.world.get(e.entityId);
    if (!def || !look) return;
    const side = thing ? fx!.ownerOf(thing) : null;
    if (fx!.hidden(side, e.x, e.y, 0.6)) return;
    fx!.count(`building:${e.what}`);
    switch (e.what) {
      case "site":
        dustRound(ctx, def, e.x, e.y, e.angle, 8, 0.7);
        return;
      case "built":
        dustRound(ctx, def, e.x, e.y, e.angle, 14, 1.3);
        return;
      case "dismantled": {
        dustRound(ctx, def, e.x, e.y, e.angle, 10, 1);
        const surf = SURFACE[look.surface];
        const bits = fx!.budget(ctx.lit, 8, TIER.Cosmetic);
        for (let i = 0; i < bits; i++) {
          const a = range(0, TAU);
          ctx.lit.spawn({ x: e.x + Math.cos(a) * range(0, def.geometry.length / 2), y: e.y + Math.sin(a) * range(0, def.geometry.width / 2), z: range(0.3, 1), vx: Math.cos(a) * range(0.3, 1.4), vy: Math.sin(a) * range(0.3, 1.4), vz: range(0.5, 1.8), life: range(1.4, 2.4), size: range(0.04, 0.09), color: scale(CHIPS[surf], range(0.6, 1.1)), gravity: 9.8, drag: 0.4, kind: LIT_KIND.Slab, bounce: true, restitution: 0.25, friction: 0.5, angle: a, spin: range(-7, 7), fadeIn: 1e-4, fadeOut: 0.8 });
        }
        return;
      }
      case "head": {
        // The lamp shot out: its glass, a shower of sparks, a blue-white pop.
        const lamp = look.lamp;
        if (!lamp) return;
        const c = Math.cos(e.angle);
        const s = Math.sin(e.angle);
        const x = e.x + c * lamp.at.x - s * lamp.at.y;
        const y = e.y + s * lamp.at.x + c * lamp.at.y;
        fx!.lights.add({ x, y, z: lamp.at.z, color: POP.color, radius: POP.radius, life: POP.life, priority: PRIORITY.muzzle });
        const sparks = fx!.budget(ctx.glow, 26, TIER.Normal);
        for (let i = 0; i < sparks; i++) {
          const a = range(0, TAU);
          const v = range(0.8, 4.5);
          ctx.glow.spawn({ x, y, z: lamp.at.z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: range(-1, 2.5), life: range(0.3, 0.9), size: range(0.014, 0.03), color: scale([3.4, 3.6, 4.4], range(0.6, 1.2)), kind: GLOW_KIND.Spark, stretch: 0.03, gravity: 9.8, drag: 0.9, bounce: true, restitution: 0.3 });
        }
        const glass = fx!.budget(ctx.lit, 12, TIER.Normal);
        for (let i = 0; i < glass; i++) {
          const a = e.angle + range(-1.3, 1.3);
          const v = range(0.5, 2.6);
          ctx.lit.spawn({ x, y, z: lamp.at.z + range(-0.2, 0.2), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: range(-0.5, 1.5), life: range(2.5, 4), size: range(0.02, 0.045), color: [0.75, 0.82, 0.86], gravity: 9.8, drag: 0.2, kind: LIT_KIND.Slab, bounce: true, restitution: 0.35, friction: 0.5, angle: a, spin: range(-14, 14), fadeIn: 1e-4, fadeOut: 1 });
        }
        return;
      }
      default:
    }
  }

  function onHit(ctx: ClientContext, e: SimEventMap["buildingHit"]): void {
    const look = lookOf(e.def);
    if (!look || e.damage <= 0 || e.damageType === "explosive") return;
    if (ctx.visibility.enabled && !ctx.visibility.canSee(e.x, e.y, e.z)) return;
    fx!.count("buildingHit");
    knock(ctx, e.head ? "metal" : SURFACE[look.surface], e.x, e.y, e.z, e.angle, Math.min(1, e.damage / 12));
  }

  function onWrecked(ctx: ClientContext, e: SimEventMap["buildingWrecked"]): void {
    const def = BUILDINGS.find(e.def);
    const look = lookOf(e.def);
    if (!def || !look) return;
    const geo = def.geometry;
    const reach = Math.hypot(geo.length, geo.width) / 2;
    stamps.push({ x: e.x, y: e.y, z: 0, radius: reach * 1.15, rot: e.angle, kind: DECAL_KIND.Scorch, color: SCORCH, alpha: 0.55 + 0.35 * e.progress, seed: fx!.rng.next() });
    const me = ownSoldier(ctx.sim, ctx.localId);
    const d = me ? Math.hypot(me.x - e.x, me.y - e.y) : Math.hypot(ctx.camera.x - e.x, ctx.camera.y - e.y);
    ctx.camera.shake((0.12 + 0.2 * e.progress) * Math.max(0, 1 - d / 18));
    if (ctx.visibility.enabled && !ctx.visibility.canSee(e.x, e.y, 1)) return;
    fx!.count("buildingWrecked");
    const surf = SURFACE[look.surface];
    const tall = geo.kind === "object" ? geo.height * e.progress : 1;
    const c = Math.cos(e.angle);
    const s = Math.sin(e.angle);
    // What it was made of, thrown out: panels, planks, tatters of cloth floating down.
    const cloth = surf === "cloth";
    const bits = fx!.budget(ctx.lit, Math.round((cloth ? 22 : 18) * (0.4 + 0.6 * e.progress)), TIER.Normal);
    for (let i = 0; i < bits; i++) {
      const a = range(0, TAU);
      const v = range(1.2, cloth ? 4 : 7);
      const lx = range(-geo.length / 2, geo.length / 2);
      const ly = range(-geo.width / 2, geo.width / 2);
      ctx.lit.spawn({ x: e.x + c * lx - s * ly, y: e.y + s * lx + c * ly, z: range(0.2, Math.max(0.5, tall)), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: range(1.5, cloth ? 4 : 6.5), life: range(4, 8), size: range(0.05, cloth ? 0.2 : 0.13), color: scale(CHIPS[surf], range(0.5, 1.15)), gravity: cloth ? 2.6 : 9.8, drag: cloth ? 1.8 : 0.2, kind: surf === "metal" && range(0, 1) < 0.4 ? LIT_KIND.Brick : LIT_KIND.Slab, walls: true, restitution: 0.22, friction: 0.5, slide: 7, angle: a, spin: range(-9, 9), fadeIn: 1e-4, fadeOut: 1.5 });
    }
    const dust = fx!.budget(ctx.lit, Math.round(10 + 8 * e.progress), TIER.Normal);
    const floor = ctx.sim.map.floorSurface(Math.floor(e.x), Math.floor(e.y));
    for (let i = 0; i < dust; i++) {
      const a = range(0, TAU);
      const r = range(0, reach);
      ctx.lit.spawn({ x: e.x + Math.cos(a) * r, y: e.y + Math.sin(a) * r, z: range(0.2, 0.9), vx: Math.cos(a) * range(0.6, 2.4), vy: Math.sin(a) * range(0.6, 2.4), vz: range(0.3, 1.6), life: range(1.6, 3.2), size: range(0.35, 0.6), sizeEnd: range(1.3, 2.2), color: scale(DUST[floor], range(0.75, 1)), alpha: 0.4, drag: 1.4, kind: LIT_KIND.Dust, fadeIn: 0.06, fadeOut: 1.4 });
    }
    if (surf === "metal") {
      const sparks = fx!.budget(ctx.glow, 34, TIER.Normal);
      for (let i = 0; i < sparks; i++) {
        const a = range(0, TAU);
        const v = range(1.5, 8);
        ctx.glow.spawn({ x: e.x, y: e.y, z: range(0.3, Math.max(0.6, tall)), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: range(0, 4), life: range(0.2, 0.7), size: 0.024, color: scale(SPARK, range(0.7, 1.2)), kind: GLOW_KIND.Spark, stretch: 0.03, gravity: 9.8, drag: 1.1, walls: true, restitution: 0.3 });
      }
    }
  }

  /** A builder's blows, each as its time comes: where the wrench lands on what it works. */
  function blows(ctx: ClientContext, time: number): void {
    for (const [id, w] of labours) {
      const s = ctx.sim.soldier(id);
      const b = s?.alive ? s.busy : null;
      if (!s || !b || !isLabour(b.what)) {
        labours.delete(id);
        continue;
      }
      const landed = Math.floor((time - w.at - WORK_BLOW.settle) / WORK_BLOW.every - WORK_BLOW.lands) + 1;
      if (landed <= w.shown) continue;
      w.shown = landed;
      const e = ctx.sim.world.get(b.entity ?? -1) as Known<BuildingEntity> | undefined;
      const look = e?.kind === BUILDING.id ? lookOf(e.def) : undefined;
      if (!e || !look) continue;
      nearestOn(BUILDINGS.get(e.def), e, s.x + Math.cos(s.aim) * BLOW.ahead, s.y + Math.sin(s.aim) * BLOW.ahead, at);
      if (fx!.hiddenSoldier(s, s.x, s.y)) continue;
      fx!.count("blow");
      knock(ctx, SURFACE[look.surface], at.x, at.y, BLOW.z, s.aim, 0.35);
    }
  }

  /** What entity `id` is owed of `rate` a second over `dt`: how many to make now. */
  function due(id: number, rate: number, dt: number): number {
    const t = (owed.get(id) ?? 0) + rate * dt;
    const n = Math.floor(t);
    owed.set(id, t - n);
    return n;
  }

  /** Smoke off the hurt, and a spark now and then off steel. */
  function leaks(ctx: ClientContext, dt: number): void {
    for (const e of ctx.sim.world.all(BUILDING)) {
      const def = BUILDINGS.get(e.def);
      const look = lookOf(e.def);
      const hurt = hurtOf(e, def.damaged, def.hp);
      if (!look || hurt < LEAK.from || def.geometry.kind !== "object") continue;
      if (fx!.hidden(fx!.ownerOf(e), e.x, e.y, 1)) continue;
      const n = fx!.budget(ctx.lit, due(e.id, LEAK.hurt * hurt, dt), TIER.Cosmetic);
      const top = def.geometry.height * e.progress;
      for (let i = 0; i < n; i++) {
        const lx = range(-0.4, 0.4) * def.geometry.length;
        const ly = range(-0.4, 0.4) * def.geometry.width;
        const c = Math.cos(e.angle);
        const s = Math.sin(e.angle);
        ctx.lit.spawn({ x: e.x + c * lx - s * ly, y: e.y + s * lx + c * ly, z: range(0.3, Math.max(0.5, top * 0.8)), vx: gust.x * 0.25 + range(-0.15, 0.15), vy: gust.y * 0.25 + range(-0.15, 0.15), vz: range(0.5, 1.3), life: range(1.6, 3), size: range(0.12, 0.2), sizeEnd: range(0.6, 1), color: scale(SOOT, range(0.8, 1.6)), alpha: 0.32 + 0.25 * hurt, drag: 0.9, kind: LIT_KIND.Smoke, fadeIn: 0.25, fadeOut: 1.4 });
        if (look.surface === "metal" && range(0, 1) < 0.25) knock(ctx, "metal", e.x + c * lx - s * ly, e.y + s * lx + c * ly, range(0.3, Math.min(1.2, top)), range(0, TAU), 0.1);
      }
    }
  }

  /** A ruin while it smoulders: its smoke and its embers (its flames and their light are drawn: `draw`). */
  function smoulder(ctx: ClientContext, r: Readonly<Known<RuinEntity>>, dt: number): number {
    const def = BUILDINGS.get(r.def);
    const fire = Math.max(0, 1 - r.age / Math.max(1e-6, def.wreck.burn)) * (0.35 + 0.65 * r.progress);
    if (fire <= 0) return 0;
    const reach = Math.hypot(def.geometry.length, def.geometry.width) / 2;
    const smoke = fx!.budget(ctx.lit, due(r.id, LEAK.ruin * (0.3 + 0.7 * fire), dt), TIER.Cosmetic);
    for (let i = 0; i < smoke; i++) {
      const a = range(0, TAU);
      const d = range(0, reach * 0.6);
      ctx.lit.spawn({ x: r.x + Math.cos(a) * d, y: r.y + Math.sin(a) * d, z: range(0.4, 1.1), vx: gust.x * 0.35 + range(-0.2, 0.2), vy: gust.y * 0.35 + range(-0.2, 0.2), vz: range(0.9, 2.2), life: range(2.6, 4.6), size: range(0.3, 0.5), sizeEnd: range(1.4, 2.4), color: scale(SOOT, range(0.7, 1.4)), alpha: 0.5, drag: 0.7, kind: LIT_KIND.Smoke, fadeIn: 0.4, fadeOut: 2 });
    }
    const embers = fx!.budget(ctx.glow, due(-r.id - 1, LEAK.embers * fire, dt), TIER.Cosmetic);
    for (let i = 0; i < embers; i++) {
      const a = range(0, TAU);
      const d = range(0, reach * 0.55);
      spawnEmber(ctx.glow, range, r.x + Math.cos(a) * d, r.y + Math.sin(a) * d, range(0.2, 0.7), gust.x, gust.y, 2.4);
    }
    return fire;
  }

  /** What a restart, or a new round, takes (client/round-clean.ts): the lights, the marks waiting, the work going on, the fires, the stamps. */
  const clear = (): void => {
    fx?.reset();
    labours.clear();
    owed.clear();
    burning.clear();
    stamps.length = 0;
  };
  return {
    name: "build-fx",
    attach(ctx) {
      fx = new FxEnv(ctx);
      const ev = ctx.sim.events;
      offs = [
        ev.on("busy", (e) => {
          if (e.state === "start" && isLabour(e.what)) labours.set(e.soldierId, { at: ctx.sim.state.time, shown: 0 });
          else if (e.state !== "start") labours.delete(e.soldierId);
        }),
        ev.on("building", (e) => onBuilding(ctx, e)),
        ev.on("buildingHit", (e) => onHit(ctx, e)),
        ev.on("buildingWrecked", (e) => onWrecked(ctx, e)),
        ev.on("entityEnd", (e) => {
          owed.delete(e.entityId);
          owed.delete(-e.entityId - 1);
          burning.delete(e.entityId);
        }),
        ev.on("reset", clear),
      ];
    },
    update(ctx, frame) {
      const dt = frame.dt;
      if (!fx || dt <= 0) return;
      fx.update(dt);
      windAt(ctx.sim.rules, ctx.sim.state.time, gust);
      blows(ctx, frame.time);
      leaks(ctx, dt);
      for (const r of ctx.sim.world.all(RUIN)) {
        const fire = smoulder(ctx, r, dt);
        if (fire <= 0) {
          burning.delete(r.id);
          continue;
        }
        let l = burning.get(r.id);
        if (!l) {
          l = { x: r.x, y: r.y, z: 1.1, color: [0, 0, 0], radius: RUIN_FIRE.radius, shadows: true, priority: PRIORITY.embers };
          burning.set(r.id, l);
        }
        const k = (0.35 + 0.65 * fire) * (0.62 + 0.38 * fireFlicker(ctx.sim.state.time, r.id + 211));
        l.color[0] = RUIN_FIRE.light[0] * k;
        l.color[1] = RUIN_FIRE.light[1] * k;
        l.color[2] = RUIN_FIRE.light[2] * k;
      }
    },
    draw(ctx, _frame, out) {
      if (!fx) return;
      for (const s of stamps) out.decals.push(s);
      stamps.length = 0;
      fx.lights.draw(out.lights);
      fx.shocks.draw(out.shocks);
      for (const l of burning.values()) out.lights.add(l);
      // The flames over each ruin that still burns.
      fires.begin();
      const cam = ctx.camera.view();
      const dim = fireSeen(darkness(ctx.settings.timeOfDay));
      const t = ctx.sim.state.time;
      const lean = Math.min(RUIN_FIRE.maxLean, RUIN_FIRE.lean * gust.speed) / Math.max(gust.speed, 1e-6);
      for (const r of ctx.sim.world.all(RUIN)) {
        const def = BUILDINGS.get(r.def);
        const look = lookOf(r.def);
        const fire = Math.max(0, 1 - r.age / Math.max(1e-6, def.wreck.burn)) * (0.35 + 0.65 * r.progress);
        if (!look || look.flames <= 0 || fire <= 0) continue;
        const fl = fireFlicker(t, r.id + 211);
        vol.x = r.x;
        vol.y = r.y;
        vol.ground = ctx.sim.map.groundAt(r.x, r.y);
        vol.seed = (((r.id * 0.754877666) % 1) + 1) % 1;
        vol.turn = r.angle;
        vol.a = (def.geometry.length / 2) * 0.85;
        vol.b = (def.geometry.width / 2) * 0.85;
        vol.height = look.flames * (0.4 + 0.6 * fire) * (0.82 + 0.36 * fl);
        vol.bright = RUIN_FIRE.bright * (0.65 + 0.35 * fire) * (0.85 + 0.3 * fl) * dim;
        vol.heat = RUIN_FIRE.heat;
        vol.soot = RUIN_FIRE.soot;
        vol.grain = RUIN_FIRE.grain;
        vol.fade = Math.min(1, fire * 4);
        vol.leanX = gust.x * lean;
        vol.leanY = gust.y * lean;
        vol.m0 = 0.3;
        vol.m1 = 0.25;
        vol.m2 = 0;
        vol.top = vol.m1 + vol.height * 1.65;
        vol.bottom = 0;
        vol.reach = Math.hypot(vol.a, vol.b) + 0.5 + 0.15 * vol.top;
        vol.steps = 20;
        vol.walls = solidsNear(ctx.sim.map, vol.x, vol.y, vol.reach + Math.hypot(vol.leanX, vol.leanY) * vol.top, vol.ground);
        fires.draw(out.entities, cam, vol);
      }
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs = [];
      fx = null;
    },
  };
}
