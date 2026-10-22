/**
 * A script's effects (`effects.emit`: the sim's `scriptMedia` events of kind "effect"), drawn by their looks
 * (client/looks/script-media.ts): each layer's particles, laid out round the point or along the line to (`tx`, `ty`),
 * in the script's colour or the recipe's own, and the recipe's flash of light and ring of warped air. What the local
 * eye cannot see of it is not drawn (the fog of war), save its light, as a blast's.
 */
import { SCRIPT_EFFECT_LOOKS, type EffectLayer, type EffectLook } from "../looks/script-media";
import type { RGB } from "../../core/math";
import type { SimEventMap } from "../../sim/events";
import { budgeted, PRIORITY, TIER, type FxEnv } from "./effects-core";

type Media = SimEventMap["scriptMedia"];

/** An sRGB colour (0xrrggbb) as the linear colour the particles and lights are drawn in. */
export function linearOf(hex: number): RGB {
  const c = (v: number): number => Math.pow(v / 255, 2.2);
  return [c((hex >> 16) & 255), c((hex >> 8) & 255), c(hex & 255)];
}

/** A script's colour at about the brightness of the recipe's own (HDR: a glow's core is brighter than white). */
function colourOf(look: EffectLook, e: Media): RGB {
  if (e.color === undefined) return look.color;
  const c = linearOf(e.color);
  const peak = Math.max(c[0], c[1], c[2], 1e-3);
  const want = Math.max(look.color[0], look.color[1], look.color[2]);
  return [(c[0] / peak) * want, (c[1] / peak) * want, (c[2] / peak) * want];
}

/** The layer's colour: the effect's, tinted, a share of white mixed in, and brighter by day (additive glows wash out on sunlit sand). */
function layerColour(base: RGB, l: EffectLayer, day: number): RGB {
  const t = (l.tint ?? 1) * (1 + 0.6 * day);
  const w = l.white ?? 0;
  return [(base[0] * (1 - w) + w) * t, (base[1] * (1 - w) + w) * t, (base[2] * (1 - w) + w) * t];
}

export function onScriptEffect(fx: FxEnv, e: Media): void {
  if (e.kind !== "effect") return;
  const look = SCRIPT_EFFECT_LOOKS.find(e.id);
  if (!look) return;
  const ctx = fx.ctx;
  const k = Math.max(0.1, Math.min(12, e.scale));
  const base = colourOf(look, e);
  const ground = ctx.sim.map.groundAt(e.x, e.y);
  const z0 = Math.max(ground, e.z);
  if (look.light) {
    const L = look.light, s = L.strength * (0.5 + 0.5 * fx.dark) * Math.sqrt(k);
    fx.lights.add({ x: e.x, y: e.y, z: z0 + 1.2, color: [base[0] * s, base[1] * s, base[2] * s], radius: L.radius * Math.sqrt(k), shadows: true, priority: PRIORITY.flash, life: L.life, hold: 0.15 });
  }
  if (!ctx.visibility.canSee(e.x, e.y) && (e.tx === undefined || !ctx.visibility.canSee(e.tx, e.ty!))) return;
  if (look.shock) fx.shocks.ring(e.x, e.y, look.shock.radius * k, look.shock.strength, look.shock.life);
  const day = 1 - fx.dark;
  for (const l of look.layers) {
    const pool = l.layer === "glow" ? ctx.glow : ctx.lit;
    const n = budgeted(pool, l.count, TIER.Normal);
    const color = layerColour(base, l, day);
    const reach = (l.reach ?? 1) * k;
    const lx = (e.tx ?? e.x) - e.x, ly = (e.ty ?? e.y) - e.y;
    for (let i = 0; i < n; i++) {
      const a = fx.rng.next() * Math.PI * 2, u = (i + fx.rng.next()) / Math.max(1, n);
      let x = e.x, y = e.y, vx = Math.cos(a) * l.speed * k, vy = Math.sin(a) * l.speed * k;
      if (l.spread === "disc") {
        const r = Math.sqrt(fx.rng.next()) * reach;
        x += Math.cos(a) * r;
        y += Math.sin(a) * r;
      } else if (l.spread === "ring") {
        const at = (i / Math.max(1, n)) * Math.PI * 2;
        x += Math.cos(at) * reach;
        y += Math.sin(at) * reach;
        vx = Math.cos(at) * l.speed * k;
        vy = Math.sin(at) * l.speed * k;
      } else if (l.spread === "line") {
        x += lx * u;
        y += ly * u;
      } else if (l.count === 1) {
        vx = vy = 0;
      }
      const z = ctx.sim.map.groundAt(x, y) + Math.max(0, e.z - ground) + (l.z ?? 0) * Math.min(1.5, k);
      pool.spawn({
        x, y, z, vx, vy, vz: l.vz * (0.7 + 0.6 * fx.rng.next()), life: l.life * (l.count > 1 ? 0.8 + 0.4 * fx.rng.next() : 1),
        size: l.size * k, sizeEnd: l.sizeEnd * k, color, kind: l.kind, gravity: l.gravity, alpha: l.alpha,
        ...(l.stretch === undefined ? {} : { stretch: l.stretch }), ...(l.drag === undefined ? {} : { drag: l.drag }),
        ...(l.swirl === undefined ? {} : { swirl: l.swirl }), fadeIn: 1e-4,
      });
    }
  }
}
