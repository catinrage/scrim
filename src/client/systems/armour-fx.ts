/**
 * What the armours show beside the body itself (client/looks/armour/; the body: client/rig/armour-draw.ts), each where
 * the local eye makes its wearer out (client/seen.ts) — and nothing glows:
 *
 * - **a heavy step** (an armour whose gait throws dust: client/rig/gait-styles.ts): a ring of dust kicked off the
 *   ground at each footfall, the surface's own colour, grit with the juggernaut's;
 * - **a stealth suit seen by an enemy** (its `stealth`): the ground behind the body is bent through it — a lens of
 *   the shock pass over it, and a heat haze shimmering the ground under it, as strong as the sim leaves it hidden —
 *   and a ripple runs out of it as it moves (every `ripple.every` m) and when it is hit;
 * - **thorns dealt back** (the sim's `thorns`): a hard glint on the vest's spikes, and sparks off whoever struck it.
 *
 * No shader of its own. Cosmetic: its own dice.
 */
import { Rng } from "../../core/rng";
import type { ShockView } from "../../render/frame";
import { friendly } from "../../sim/teams/teams";
import type { KnownSoldier } from "../../sim/known";
import { ownSoldier } from "../../sim/view";
import type { Pose } from "../interpolate";
import { wornArmour } from "../looks/armour/worn";
import { gaitStyleOf } from "../rig/gait-styles";
import { GLOW_KIND, LIT_KIND } from "../particles";
import { seenByLocal } from "../seen";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { budgeted, TIER } from "./effects-core";
import { DUST, scale } from "./effects-palette";

/** At most this many cloaked bodies bend the air at once (the shock pass's slots are few: the nearest win). */
const HAZES = 2;
/** At most this many ripples run at once. */
const RIPPLES = 2;
/**
 * The lens a cloaked body makes of the ground behind it (a ring of the shock pass drawn in to a blob over the body):
 * its radius and width (m), its bend × the haze's — the ground through it a few centimetres displaced.
 */
const LENS = { radius: 0.04, width: 0.34, bend: 1.8 } as const;

interface Ripple {
  x: number;
  y: number;
  age: number;
  life: number;
  reach: number;
  bend: number;
  view: ShockView;
}

export function armourFxSystem(): ClientSystem {
  const rng = new Rng(0xa2_40_77);
  const offs: (() => void)[] = [];
  const hazes: ShockView[] = [];
  const lenses: ShockView[] = [];
  const ripples: Ripple[] = [];
  /** How far each cloaked soldier has walked since its last ripple (m), by id. */
  const walked = new Map<number, number>();
  const shown: { s: KnownSoldier; d: number; bend: number; lens: number }[] = [];
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };

  /** Soldier `s` cloaked to the local eye now: how hidden (0: not; the sim's `stealth`, to an enemy). */
  function cloakTo(ctx: ClientContext, s: KnownSoldier): number {
    if (!(s.stealth > 0) || !s.alive) return 0;
    const me = ownSoldier(ctx.sim, ctx.localId);
    return me && me.id !== s.id && !friendly(ctx.sim.state, me, s) ? s.stealth : 0;
  }

  function ripple(x: number, y: number, reach: number, bend: number, life: number): void {
    if (ripples.length >= RIPPLES) ripples.shift();
    ripples.push({ x, y, age: 0, life, reach, bend, view: { x, y, radius: 0, width: 0.16, strength: 0, kind: 0 } });
  }

  /** A heavy footfall: dust off the ground round the boot, and grit thrown with it. */
  function stomp(ctx: ClientContext, s: KnownSoldier, x: number, y: number, surface: keyof typeof DUST, loud: boolean): void {
    const g = gaitStyleOf(wornArmour(s)?.gait);
    if (!g?.dust) return;
    const n = budgeted(ctx.lit, Math.round(g.dust.count * (loud ? 1 : 0.5)), TIER.Cosmetic);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2);
      const v = rng.range(0.5, 1.4);
      ctx.lit.spawn({ x: x + Math.cos(a) * 0.06, y: y + Math.sin(a) * 0.06, z: 0.03, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.05, 0.3), life: rng.range(0.7, 1.3), size: g.dust.size * 0.4, sizeEnd: g.dust.size * rng.range(0.9, 1.3), color: scale(DUST[surface], rng.range(0.8, 1)), alpha: rng.range(0.28, 0.42), drag: 3.2, walls: true, kind: LIT_KIND.Dust, fadeIn: 0.03, fadeOut: 0.8 });
    }
    const grit = loud ? budgeted(ctx.lit, Math.round(g.dust.count * 0.5), TIER.Cosmetic) : 0;
    for (let i = 0; i < grit; i++) {
      const a = rng.range(0, Math.PI * 2);
      const v = rng.range(0.6, 1.6);
      ctx.lit.spawn({ x, y, z: 0.02, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.8, 1.8), life: rng.range(0.5, 0.9), size: rng.range(0.008, 0.016), color: scale(DUST[surface], rng.range(0.45, 0.7)), gravity: 9.8, drag: 0.4, kind: LIT_KIND.Slab, walls: true, restitution: 0.25, friction: 0.6, slide: 10, angle: a, spin: rng.range(-12, 12), fadeIn: 1e-4, fadeOut: 0.3 });
    }
  }

  /** Thorns dealt back by `wearer` to whoever stands at (x, y): a glint on the spikes, sparks off the struck. */
  function thorns(ctx: ClientContext, wearer: KnownSoldier, x: number, y: number): void {
    const t = wornArmour(wearer)?.thorns;
    if (!t) return;
    const dx = x - wearer.x;
    const dy = y - wearer.y;
    const d = Math.hypot(dx, dy) || 1;
    // The glint: a hard four-pointed star on the shoulder toward the blow.
    ctx.glow.spawn({ x: wearer.x + (dx / d) * 0.22, y: wearer.y + (dy / d) * 0.22, z: 1.48, life: 0.16, size: 0.16, sizeEnd: 0.05, color: t.glint, kind: GLOW_KIND.Star, fadeIn: 1e-4, fadeOut: 0.12 });
    const n = budgeted(ctx.glow, t.sparks, TIER.Normal);
    for (let i = 0; i < n; i++) {
      const a = Math.atan2(dy, dx) + rng.range(-0.9, 0.9);
      const v = rng.range(1.5, 4.5);
      ctx.glow.spawn({ x: x - (dx / d) * 0.15, y: y - (dy / d) * 0.15, z: rng.range(1.0, 1.4), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.5, 2), life: rng.range(0.12, 0.3), size: rng.range(0.012, 0.02), color: scale(t.spark, rng.range(0.6, 1.2)), kind: GLOW_KIND.Spark, stretch: 0.035, gravity: 9.8, drag: 1, fadeIn: 1e-4 });
    }
  }

  return {
    name: "armour-fx",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("step", (e) => {
          const s = ctx.sim.soldier(e.soldierId);
          if (!s || !seenByLocal(ctx, s)) return;
          stomp(ctx, s, e.x, e.y, e.surface, e.loud);
          // A cloaked body's ripple, every few metres it walks.
          const st = wornArmour(s)?.stealth;
          const k = st ? cloakTo(ctx, s) : 0;
          if (!st || k <= 0) return;
          const w = (walked.get(s.id) ?? st.ripple.every) + 0.7;
          if (w < st.ripple.every) walked.set(s.id, w);
          else {
            walked.set(s.id, 0);
            ripple(e.x, e.y, st.ripple.reach, st.ripple.bend * k, st.ripple.life);
          }
        }),
        ev.on("hit", (e) => {
          if (e.targetKind !== "soldier") return;
          const s = ctx.sim.soldier(e.targetId);
          const st = s ? wornArmour(s)?.stealth : undefined;
          if (!s || !st || cloakTo(ctx, s) <= 0 || !seenByLocal(ctx, s)) return;
          ripple(s.x, s.y, st.ripple.reach * 1.3, st.ripple.bend * 1.6, st.ripple.life * 1.2);
        }),
        ev.on("thorns", (e) => {
          const wearer = ctx.sim.soldier(e.soldierId);
          if (wearer && seenByLocal(ctx, wearer)) thorns(ctx, wearer, e.x, e.y);
        }),
        ev.on("reset", () => {
          ripples.length = 0;
          walked.clear();
        }),
      );
    },
    update(_ctx, frame: FrameInfo) {
      for (let i = ripples.length - 1; i >= 0; i--) {
        const r = ripples[i]!;
        r.age += frame.dt;
        if (r.age >= r.life) ripples.splice(i, 1);
      }
    },
    draw(ctx, frame, out) {
      // The air over each cloaked body the eye makes out bends: the nearest to the camera first.
      shown.length = 0;
      for (const s of ctx.sim.state.soldiers) {
        const k = cloakTo(ctx, s);
        const st = k > 0 ? wornArmour(s)?.stealth : undefined;
        if (st && seenByLocal(ctx, s)) shown.push({ s, d: Math.hypot(s.x - ctx.camera.x, s.y - ctx.camera.y), bend: st.bend * k, lens: st.lens });
      }
      if (shown.length > HAZES) shown.sort((a, b) => a.d - b.d);
      for (let i = 0; i < shown.length && i < HAZES; i++) {
        const { s, bend, lens } = shown[i]!;
        frame.interp.pose(s.id, s.x, s.y, s.crouch, s.aim, frame.alpha, pose);
        // The lens: the ground behind the body bent through it, breathing.
        const ring = (lenses[i] ??= { x: 0, y: 0, radius: 0, width: 0, strength: 0, kind: 0 });
        ring.x = pose.x;
        ring.y = pose.y;
        ring.radius = LENS.radius;
        ring.width = LENS.width;
        ring.strength = bend * LENS.bend * (0.85 + 0.15 * Math.sin(frame.time * 2.3 + s.id));
        out.shocks.push(ring);
        // And the air over it shimmering (the nearest body's alone: the pass's slots are few).
        if (i > 0) continue;
        const h = (hazes[i] ??= { x: 0, y: 0, radius: 0, width: 0, strength: 0, kind: 1 });
        h.x = pose.x;
        h.y = pose.y;
        h.radius = lens;
        h.width = lens;
        h.strength = bend;
        out.shocks.push(h);
      }
      for (const r of ripples) {
        const t = r.age / r.life;
        r.view.radius = r.reach * Math.sqrt(t);
        r.view.strength = r.bend * (1 - t) * (1 - t);
        out.shocks.push(r.view);
      }
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      ripples.length = 0;
      walked.clear();
    },
  };
}
