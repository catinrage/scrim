/**
 * Client 3D Custom VFX runtime system (Track 3):
 * - Executes multi-layer custom VFX recipes (`scriptMedia` events of kind `"vfx"`) resolved from
 *   both package `data/vfx.json` and runtime `$vfx:defs` — spawning native WebGL2 particles,
 *   `ShockView` distortion rings, dynamic `LightView` flashes, 3D glowing/jittered beams, and ground decals.
 * - Renders persistent script-created `$vfx:lights` (point + spotlight cones with sin-based flicker/pulse),
 *   `$vfx:beams` (segmented ribbons + optional line lights), and `$vfx:decals` (ground runes, rings,
 *   scorches, cracks, splats), automatically expiring timed entries and cleaning up on reset/teardown.
 */
import type { RGB } from "../../core/math";
import { Rng } from "../../core/rng";
import type {
  VfxBeamLayer,
  VfxDecalLayer,
  VfxDecalStyle,
  VfxLightLayer,
  VfxParticleLayer,
  VfxShockLayer,
} from "../../packages/vfx";
import type { DecalStamp } from "../../render/frame";
import type { SimEventMap } from "../../sim/events";
import { ownSoldier } from "../../sim/view";
import { registerDebug } from "../debug-ext";
import type { DrawLists } from "../frame-builder";
import { GLOW_KIND } from "../particles";
import { VFX_SHAPE_LOOKS } from "../looks/vfx-shapes";
import { darkness } from "../sky";
import type { ClientContext, ClientSystem } from "../system";
import { decalStampOf, drawBeamRibbon, drawGroundMark } from "../vfx-draw";
import {
  hexToLinearRgb,
  intToLinearRgb,
  lerpRgb,
  readScriptBeams,
  readScriptDecals,
  readScriptLights,
  resolveVfxRecipe,
  scaleRgb,
  stableSeed,
} from "../vfx-recipes";
import { budgeted, PRIORITY, TIER, TimedShocks } from "./effects-core";

type MediaEvent = SimEventMap["scriptMedia"];

const MAX_TRANSIENT_LIGHTS = 12;
const MAX_TRANSIENT_BEAMS = 24;
const MAX_TRANSIENT_DECALS = 32;
const MAX_PENDING_STAMPS = 64;

interface TransientLight {
  x: number;
  y: number;
  z: number;
  color: RGB;
  radius: number;
  flicker: number;
  seed: number;
  age: number;
  life: number;
}

interface TransientBeam {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  width: number;
  color: RGB;
  colorEnd: RGB;
  glow: number;
  jitter: number;
  seed: number;
  age: number;
  life: number;
}

interface TransientDecal {
  x: number;
  y: number;
  style: VfxDecalStyle;
  radius: number;
  color: RGB;
  angle: number;
  seed: number;
  age: number;
  life: number;
}

function teamVisible(entryTeam: number | undefined, localTeam: number): boolean {
  return entryTeam === undefined || entryTeam < 0 || localTeam < 0 || entryTeam === localTeam;
}

function tintColor(hex: string, override: RGB | null): RGB {
  const base = hexToLinearRgb(hex);
  if (!override) return base;
  const basePeak = Math.max(base[0], base[1], base[2], 0.15);
  const ovPeak = Math.max(override[0], override[1], override[2], 1e-3);
  return [(override[0] / ovPeak) * basePeak, (override[1] / ovPeak) * basePeak, (override[2] / ovPeak) * basePeak];
}

function fadeRemaining(expiresAt: number | undefined, simTime: number): number {
  if (expiresAt === undefined) return 1;
  const left = expiresAt - simTime;
  if (left <= 0) return 0;
  return left < 0.25 ? left / 0.25 : 1;
}

export function customVfxSystem(): ClientSystem {
  let rng = new Rng(0x7f3a19);
  const shocks = new TimedShocks();
  const transientLights: TransientLight[] = [];
  const transientBeams: TransientBeam[] = [];
  const transientDecals: TransientDecal[] = [];
  const pendingStamps: DecalStamp[] = [];
  const stampedPersistent = new Set<string>();
  const offs: (() => void)[] = [];
  let dark = 0;
  const stats = { emitted: 0, particles: 0, shocks: 0, transientLights: 0, persistentLights: 0, beams: 0, decals: 0 };

  const clear = (): void => {
    shocks.clear();
    transientLights.length = 0;
    transientBeams.length = 0;
    transientDecals.length = 0;
    pendingStamps.length = 0;
    stampedPersistent.clear();
    rng = new Rng(0x7f3a19);
  };

  const spawnParticleLayer = (
    ctx: ClientContext,
    e: MediaEvent,
    layer: VfxParticleLayer,
    k: number,
    ground: number,
    override: RGB | null,
  ): void => {
    const look = VFX_SHAPE_LOOKS[layer.shape];
    const emissive = layer.emissive ?? look.defaultEmissive;
    const useGlow = look.pool === "glow" || (look.pool === "emissive" && emissive > 0);
    const pool = useGlow ? ctx.glow : ctx.lit;
    const kind = useGlow ? (look.glowKind ?? GLOW_KIND.Glow) : (look.litKind ?? 0);
    const n = budgeted(pool, layer.count, TIER.Normal);
    const c0 = tintColor(layer.colorStart, override);
    const c1 = layer.colorEnd ? tintColor(layer.colorEnd, override) : c0;
    const spread = layer.spread ?? Math.PI * 2;
    const baseAngle = e.angle ?? 0;
    const dayBoost = useGlow ? (1 + 0.55 * (1 - dark)) * Math.max(0.5, emissive) : 1;
    const spawnRad = (layer.radius ?? 0) * k;
    const baseZ = Math.max(ground, e.z) + (layer.z ?? 0) * Math.min(1.5, k);

    for (let i = 0; i < n; i++) {
      const a = baseAngle + (rng.next() - 0.5) * spread;
      const spd = (layer.speed[0] + rng.next() * (layer.speed[1] - layer.speed[0])) * k;
      const life = layer.life[0] + rng.next() * (layer.life[1] - layer.life[0]);
      const vz = layer.zSpeed ? layer.zSpeed[0] + rng.next() * (layer.zSpeed[1] - layer.zSpeed[0]) : 0;
      let px = e.x;
      let py = e.y;
      if (spawnRad > 0) {
        const ra = rng.next() * Math.PI * 2;
        const rr = Math.sqrt(rng.next()) * spawnRad;
        px += Math.cos(ra) * rr;
        py += Math.sin(ra) * rr;
      }
      const mix = n > 1 ? i / (n - 1) : 0;
      const col = scaleRgb(lerpRgb(c0, c1, mix), dayBoost);
      pool.spawn({
        x: px,
        y: py,
        z: baseZ,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz,
        life,
        size: layer.sizeStart * k,
        sizeEnd: layer.sizeEnd * k,
        color: col,
        alpha: look.alpha,
        kind,
        gravity: layer.gravity ?? 0,
        drag: layer.drag ?? 0,
        ...(look.stretch !== undefined ? { stretch: look.stretch } : {}),
        ...(look.shard ? { walls: true, bounce: true, angle: rng.next() * Math.PI * 2, spin: (rng.next() - 0.5) * 14 } : {}),
        fadeIn: 1e-4,
      });
      stats.particles++;
    }
  };

  const onVfxMedia = (ctx: ClientContext, e: MediaEvent): void => {
    if (e.kind !== "vfx") return;
    const recipe = resolveVfxRecipe(ctx.sim.state, e.script, e.id);
    if (!recipe) return;
    stats.emitted++;
    const k = Math.max(0.1, Math.min(12, e.scale));
    const override = e.color !== undefined ? intToLinearRgb(e.color) : null;
    const ground = ctx.sim.map.groundAt(e.x, e.y);
    const z0 = Math.max(ground, e.z);
    const canSee =
      !ctx.visibility.enabled ||
      ctx.visibility.canSee(e.x, e.y, z0) ||
      (e.tx !== undefined && e.ty !== undefined && ctx.visibility.canSee(e.tx, e.ty, e.tz ?? ctx.sim.map.groundAt(e.tx, e.ty)));

    for (const layer of recipe.layers) {
      if (layer.kind === "light") {
        const L: VfxLightLayer = layer;
        const col = tintColor(L.color, override);
        const strength = (L.intensity ?? 2) * (0.55 + 0.45 * dark) * Math.sqrt(k);
        if (transientLights.length >= MAX_TRANSIENT_LIGHTS) transientLights.shift();
        transientLights.push({
          x: e.x,
          y: e.y,
          z: z0 + (L.z ?? 1.2),
          color: scaleRgb(col, strength),
          radius: L.radius * Math.sqrt(k),
          flicker: L.flicker ?? 0,
          seed: rng.next(),
          age: 0,
          life: L.duration ?? 0.35,
        });
        continue;
      }
      if (!canSee) continue;
      if (layer.kind === "particles") {
        spawnParticleLayer(ctx, e, layer, k, ground, override);
      } else if (layer.kind === "shock") {
        const S: VfxShockLayer = layer;
        const dur = S.duration ?? 0.4;
        shocks.ring(e.x, e.y, S.radius * k, S.strength ?? 0.5, dur);
        if (S.color || override) {
          const col = S.color ? tintColor(S.color, override) : override!;
          ctx.glow.spawn({
            x: e.x,
            y: e.y,
            z: ground + 0.12,
            life: dur,
            size: 0.25 * k,
            sizeEnd: S.radius * k,
            color: scaleRgb(col, 1.35 * (1 + 0.45 * (1 - dark))),
            kind: GLOW_KIND.Front,
            stretch: 0.08 * k,
            fadeIn: 1e-4,
          });
        }
      } else if (layer.kind === "beam") {
        const B: VfxBeamLayer = layer;
        const angle = e.angle ?? 0;
        const tx = e.tx ?? e.x + Math.cos(angle) * 4 * k;
        const ty = e.ty ?? e.y + Math.sin(angle) * 4 * k;
        const tz = e.tz ?? ctx.sim.map.groundAt(tx, ty) + Math.max(0.8, e.z - ground);
        const col = tintColor(B.color, override);
        const colEnd = B.colorEnd ? tintColor(B.colorEnd, override) : col;
        if (transientBeams.length >= MAX_TRANSIENT_BEAMS) transientBeams.shift();
        transientBeams.push({
          x: e.x,
          y: e.y,
          z: z0 + (e.z > 0 ? 0 : 0.9),
          tx,
          ty,
          tz,
          width: B.width * k,
          color: col,
          colorEnd: colEnd,
          glow: B.glow ?? 1,
          jitter: B.jitter ?? 0,
          seed: rng.next(),
          age: 0,
          life: B.duration ?? 0.3,
        });
      } else if (layer.kind === "decal") {
        const D: VfxDecalLayer = layer;
        const col = tintColor(D.color, override);
        const rad = D.radius * k;
        const angle = e.angle ?? 0;
        const seed = rng.next();
        const stamp = decalStampOf(e.x, e.y, ground, D.style, rad, col, angle, seed);
        if (stamp && pendingStamps.length < MAX_PENDING_STAMPS) pendingStamps.push(stamp);
        const markDur = D.duration ?? (D.style === "rune" || D.style === "ring" ? 4 : 0);
        if (markDur > 0) {
          if (transientDecals.length >= MAX_TRANSIENT_DECALS) transientDecals.shift();
          transientDecals.push({ x: e.x, y: e.y, style: D.style, radius: rad, color: col, angle, seed, age: 0, life: markDur });
        }
      }
    }
  };

  return {
    name: "custom-vfx",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("scriptMedia", (e) => onVfxMedia(ctx, e)),
        ev.on("reset", clear),
        registerDebug("customVfx", { stats: () => ({ ...stats }) }),
      );
    },
    update(ctx, frame) {
      dark = darkness(ctx.settings.timeOfDay);
      shocks.update(frame.dt);
      for (let i = transientLights.length - 1; i >= 0; i--) {
        const l = transientLights[i]!;
        l.age += frame.dt;
        if (l.age >= l.life) transientLights.splice(i, 1);
      }
      for (let i = transientBeams.length - 1; i >= 0; i--) {
        const b = transientBeams[i]!;
        b.age += frame.dt;
        if (b.age >= b.life) transientBeams.splice(i, 1);
      }
      for (let i = transientDecals.length - 1; i >= 0; i--) {
        const d = transientDecals[i]!;
        d.age += frame.dt;
        if (d.age >= d.life) transientDecals.splice(i, 1);
      }
    },
    draw(ctx, frame, out: DrawLists) {
      const day = 1 - dark;
      const simTime = ctx.sim.state.time;
      const localTeam = ownSoldier(ctx.sim, ctx.localId)?.team ?? -1;

      shocks.draw(out.shocks);
      stats.shocks = shocks.count;

      if (pendingStamps.length > 0) {
        for (const s of pendingStamps) out.decals.push(s);
        pendingStamps.length = 0;
      }

      stats.transientLights = transientLights.length;
      for (const l of transientLights) {
        const t = l.age / l.life;
        const decay = t <= 0.2 ? 1 : Math.pow(Math.max(0, 1 - (t - 0.2) / 0.8), 2);
        const flick =
          l.flicker > 0
            ? 1 - l.flicker * (0.5 - 0.5 * Math.sin(frame.time * 37 + l.seed * 19) * Math.sin(frame.time * 17 + l.seed * 7))
            : 1;
        out.lights.add({
          x: l.x,
          y: l.y,
          z: l.z,
          color: scaleRgb(l.color, decay * flick),
          radius: l.radius,
          shadows: true,
          priority: PRIORITY.flash,
        });
      }

      const pLights = readScriptLights(ctx.sim.state);
      let drawnPLights = 0;
      for (const l of pLights) {
        if (!teamVisible(l.team, localTeam)) continue;
        const fade = fadeRemaining(l.expiresAt, simTime);
        if (fade <= 0) continue;
        const seed = stableSeed(l.id);
        const pulse = l.pulseSpeed > 0 ? 0.65 + 0.35 * Math.sin(frame.time * l.pulseSpeed * Math.PI * 2 + seed * 6.2832) : 1;
        const flick =
          l.flicker > 0
            ? 1 - l.flicker * (0.5 - 0.5 * Math.sin(frame.time * 41 + seed * 13) * Math.sin(frame.time * 19 + seed * 29))
            : 1;
        const rgb = hexToLinearRgb(l.color);
        const ground = ctx.sim.map.groundAt(l.x, l.y);
        let cone: { x: number; y: number; inner: number; outer: number } | undefined;
        if (l.coneAngle !== undefined) {
          const dir = l.coneDir ?? 0;
          const halfOuter = Math.min(Math.PI * 0.49, Math.max(0.05, l.coneAngle * 0.5));
          const halfInner = halfOuter * 0.65;
          cone = { x: Math.cos(dir), y: Math.sin(dir), inner: Math.cos(halfInner), outer: Math.cos(halfOuter) };
        }
        out.lights.add({
          x: l.x,
          y: l.y,
          z: ground + l.z,
          color: scaleRgb(rgb, l.intensity * pulse * flick * fade),
          radius: l.radius,
          shadows: true,
          priority: PRIORITY.muzzle,
          ...(cone ? { cone } : {}),
        });
        drawnPLights++;
      }
      stats.persistentLights = drawnPLights;

      let drawnBeams = 0;
      for (const b of transientBeams) {
        const fade = Math.max(0, 1 - b.age / b.life);
        if (drawBeamRibbon(ctx, out.lights, b, fade, frame.time, day) > 0) drawnBeams++;
      }
      for (const b of readScriptBeams(ctx.sim.state)) {
        if (!teamVisible(b.team, localTeam)) continue;
        const fade = fadeRemaining(b.expiresAt, simTime);
        if (fade <= 0) continue;
        const rgb = hexToLinearRgb(b.color);
        const groundA = ctx.sim.map.groundAt(b.x, b.y);
        const groundB = ctx.sim.map.groundAt(b.tx, b.ty);
        if (
          drawBeamRibbon(
            ctx,
            out.lights,
            {
              x: b.x,
              y: b.y,
              z: groundA + b.z,
              tx: b.tx,
              ty: b.ty,
              tz: groundB + b.tz,
              width: b.width,
              color: rgb,
              colorEnd: rgb,
              glow: b.glow,
              jitter: b.jitter,
              seed: stableSeed(b.id),
            },
            fade,
            frame.time,
            day,
          ) > 0
        ) {
          drawnBeams++;
        }
      }
      stats.beams = drawnBeams;

      let drawnDecals = 0;
      for (const d of transientDecals) {
        if (ctx.visibility.enabled && !ctx.visibility.canSee(d.x, d.y)) continue;
        const left = d.life - d.age;
        const fade = left < 0.35 ? Math.max(0, left / 0.35) : 1;
        drawGroundMark(ctx, out.lights, d, fade, frame.time, day);
        drawnDecals++;
      }
      const activeStampKeys = new Set<string>();
      for (const d of readScriptDecals(ctx.sim.state)) {
        if (!teamVisible(d.team, localTeam)) continue;
        const fade = fadeRemaining(d.expiresAt, simTime);
        if (fade <= 0) continue;
        if (ctx.visibility.enabled && !ctx.visibility.canSee(d.x, d.y)) continue;
        const rgb = hexToLinearRgb(d.color);
        const seed = stableSeed(d.id);
        if (d.expiresAt === undefined) {
          const stampKey = `${d.id}@${d.createdAt}`;
          activeStampKeys.add(stampKey);
          if (!stampedPersistent.has(stampKey)) {
            const ground = ctx.sim.map.groundAt(d.x, d.y);
            const stamp = decalStampOf(d.x, d.y, ground, d.style, d.radius, rgb, d.angle, seed);
            if (stamp) {
              out.decals.push(stamp);
              stampedPersistent.add(stampKey);
            }
          }
        }
        drawGroundMark(ctx, out.lights, { x: d.x, y: d.y, style: d.style, radius: d.radius, color: rgb, angle: d.angle, seed }, fade, frame.time, day);
        drawnDecals++;
      }
      for (const key of stampedPersistent) {
        if (!activeStampKeys.has(key)) stampedPersistent.delete(key);
      }
      stats.decals = drawnDecals;
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      clear();
    },
  };
}
