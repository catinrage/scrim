/**
 * The taser's one-off particles (client/systems/taser.ts drives them; its look's `wires`): the shot — a blue-white
 * spark at the cartridge's face, a breath of nitrogen, the cartridge's confetti tags fluttering down to lie on the
 * floor —, a drive stun's contact — sparks bursting where the contacts pressed in, a flash —, and the spent cartridge
 * falling from the bay on a reload.
 */
import type { RGB } from "../../core/math";
import type { Rng } from "../../core/rng";
import type { WireLook } from "../looks";
import { GLOW_KIND, LIT_KIND } from "../particles";
import type { Anchor } from "../rig/anchors";
import type { ClientContext } from "../system";
import type { KnownSoldier } from "../../sim/known";

/** The tag confetti's colours (paper dots: yellow, white, pink, green). */
const TAG_COLORS: readonly RGB[] = [
  [0.72, 0.62, 0.12],
  [0.78, 0.78, 0.74],
  [0.7, 0.32, 0.42],
  [0.3, 0.6, 0.3],
];
/** A contact's sparks when the stun took (a third of them when it did not). */
const CONTACT_SPARKS = 22;
/** The nitrogen's grey. */
const GAS: RGB = [0.62, 0.64, 0.66];

/** The shot at the cartridge's face (x, y, z) of `s`'s taser: the spark, the gas, the confetti tags. */
export function shotFx(ctx: ClientContext, rng: Rng, s: KnownSoldier, look: WireLook, x: number, y: number, z: number): void {
  const dx = Math.cos(s.aim);
  const dy = Math.sin(s.aim);
  ctx.glow.spawn({ x: x + dx * 0.02, y: y + dy * 0.02, z, life: 0.07, size: 0.07, sizeEnd: 0.12, color: look.arc, kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.05 });
  for (let i = 0; i < 5; i++) {
    const a = s.aim + rng.range(-0.5, 0.5);
    const v = rng.range(2, 5);
    ctx.glow.spawn({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.3, 0.6), life: rng.range(0.05, 0.12), size: 0.012, color: look.arc, kind: GLOW_KIND.Spark, stretch: 0.015, drag: 5 });
  }
  ctx.lit.spawn({ x: x + dx * 0.05, y: y + dy * 0.05, z, vx: dx * 1.2 + s.vx * 0.5, vy: dy * 1.2 + s.vy * 0.5, vz: 0.2, life: 1.1, size: 0.05, sizeEnd: 0.35, color: GAS, alpha: 0.18, drag: 2.5, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.03 });
  for (let i = 0; i < look.tags; i++) {
    const a = s.aim + rng.range(-0.7, 0.7);
    const v = rng.range(0.8, 3.2);
    const life = rng.range(7, 11);
    ctx.lit.spawn({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.2, 1.4), life, size: 0.016, color: TAG_COLORS[i % TAG_COLORS.length]!, gravity: 2.2, drag: 3.2, kind: LIT_KIND.Slab, walls: true, restitution: 0.1, friction: 0.9, angle: rng.range(0, 6.28), spin: rng.range(-18, 18), fadeIn: 1e-4, fadeOut: 1.5 });
  }
}

/** A drive stun's contact at (x, y, z): sparks bursting off it and a flash (`took`: the stun took — a fuller burst). */
export function contactFx(ctx: ClientContext, rng: Rng, look: WireLook, x: number, y: number, z: number, took: boolean): void {
  const n = took ? CONTACT_SPARKS : Math.round(CONTACT_SPARKS / 3);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, 6.28);
    const v = rng.range(1.5, 4.5);
    ctx.glow.spawn({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.5, 2), life: rng.range(0.1, 0.3), size: 0.013, color: look.arc, kind: GLOW_KIND.Spark, stretch: 0.02, gravity: 9.8, drag: 3, walls: true });
  }
  ctx.glow.spawn({ x, y, z, life: 0.12, size: took ? 0.2 : 0.1, sizeEnd: 0.05, color: look.arc, kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.1 });
}

/** The spent cartridge falling from `s`'s bay (`well`) on a reload: it drops, tumbles and lies a while. */
export function spentCartridge(ctx: ClientContext, rng: Rng, s: KnownSoldier, look: WireLook, well: Anchor): void {
  ctx.lit.spawn({
    x: well.x,
    y: well.y,
    z: well.z,
    vx: Math.cos(s.aim) * 0.4 + s.vx,
    vy: Math.sin(s.aim) * 0.4 + s.vy,
    vz: -0.2,
    life: 20,
    size: 0.017,
    color: look.cartridge,
    gravity: 9.8,
    kind: LIT_KIND.Brick,
    stretch: 1.25,
    walls: true,
    restitution: 0.2,
    friction: 0.7,
    angle: s.aim + rng.range(-0.4, 0.4),
    spin: rng.range(-6, 6),
    fadeIn: 1e-4,
    fadeOut: 2,
  });
}
