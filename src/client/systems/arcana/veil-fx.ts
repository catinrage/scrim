/**
 * A veil seen (light and shadow: sim/veil.ts; its look: an item look's `light.veil`, client/looks/light-looks.ts) — by
 * its wearer, its friends and an eye close enough to make the body out, and by nobody else (the fog of war's own
 * rule: client/visibility.ts). The body itself thins and its edge brightens in the soldiers' system
 * (client/veil-body.ts); this one draws what moves round it:
 *
 * - **the shimmer**: the air over the body ripples — a heat-haze blob of the shock pass, as strong as the veil has
 *   gathered — and small cold glints twinkle over it;
 * - **as it settles whole** (the sim's `veil`, on): glints drawn in over it from all round;
 * - **as it breaks** (`veil`, off): its glints thrown off it and gone.
 *
 * No shader of its own and nothing in the soldier's. Cosmetic: its own RNG.
 */
import { Rng } from "../../../core/rng";
import type { ShockView } from "../../../render/frame";
import { eyeHeight } from "../../../sim/stance";
import type { Pose } from "../../interpolate";
import { lookOf } from "../../looks";
import type { VeilLook } from "../../looks/light-looks";
import { GLOW_KIND } from "../../particles";
import { seenByLocal } from "../../seen";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { veilLookOf } from "../../veil-body";
import { budgeted, TIER } from "../effects-core";
import type { KnownSoldier } from "../../../sim/known";

const TAU = Math.PI * 2;
/** At most this many veils shimmer at once (the shock pass's slots are few: the nearest to the camera win). */
const HAZES = 3;
/** How far round the body a glint starts (m), and how high up it (shares of its eye height). */
const GLINT_ROUND = 0.34;
const GLINT_UP = [0.15, 1.05] as const;

export function veilFxSystem(): ClientSystem {
  const rng = new Rng(0x7e11_0a5d);
  const offs: (() => void)[] = [];
  /** Glints owed to each veiled body (fractions of one), by soldier id. */
  const owed = new Map<number, number>();
  const hazes: ShockView[] = [];
  const shown: { s: KnownSoldier; look: VeilLook; d: number }[] = [];
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };

  /** The local eye makes soldier `s` out (itself and its friends always; anyone else by the sight rule, the veil's own test in it). */
  const seen = seenByLocal;

  /** A glint on soldier `s`: a point of cold light at (`r`, `at`) round it, going (`vr` outward, `vz` up). */
  function glint(ctx: ClientContext, s: KnownSoldier, L: VeilLook, r: number, vr: number, vz: number, life: number, k: number): void {
    const at = rng.range(0, TAU);
    const z = ctx.sim.map.groundAt(s.x, s.y) + eyeHeight(s) * rng.range(GLINT_UP[0], GLINT_UP[1]);
    const c = L.glint;
    ctx.glow.spawn({ x: s.x + Math.cos(at) * r, y: s.y + Math.sin(at) * r, z, vx: Math.cos(at) * vr, vy: Math.sin(at) * vr, vz, life, size: rng.range(0.012, 0.024), sizeEnd: 0.004, color: [c[0] * k, c[1] * k, c[2] * k], kind: GLOW_KIND.Spark, stretch: 0.04, swirl: rng.range(-2.5, 2.5), fadeIn: life * 0.3, fadeOut: life * 0.5 });
  }

  /** A glint that stays on the body: a four-pointed twinkle, there and gone. */
  function twinkle(ctx: ClientContext, s: KnownSoldier, L: VeilLook): void {
    const at = rng.range(0, TAU);
    const r = rng.range(0.05, GLINT_ROUND);
    const life = rng.range(0.22, 0.5);
    const k = rng.range(0.5, 1.2);
    const c = L.glint;
    ctx.glow.spawn({ x: s.x + Math.cos(at) * r, y: s.y + Math.sin(at) * r, z: ctx.sim.map.groundAt(s.x, s.y) + eyeHeight(s) * rng.range(GLINT_UP[0], GLINT_UP[1]), vx: s.vx, vy: s.vy, vz: rng.range(0.05, 0.3), life, size: rng.range(0.05, 0.1), sizeEnd: 0.02, color: [c[0] * k, c[1] * k, c[2] * k], kind: GLOW_KIND.Star, fadeIn: life * 0.35, fadeOut: life * 0.5 });
  }

  return {
    name: "veil-fx",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("veil", (e) => {
          const L = lookOf(e.item)?.light?.veil;
          const s = ctx.sim.soldier(e.soldierId);
          if (!L || !s || !seen(ctx, s)) return;
          if (e.on) {
            // Settled: glints drawn in over it from all round.
            for (let n = budgeted(ctx.glow, L.settle, TIER.Cosmetic); n > 0; n--) glint(ctx, s, L, rng.range(0.5, 0.9), -rng.range(0.8, 1.6), rng.range(-0.1, 0.3), rng.range(0.3, 0.5), rng.range(0.5, 1));
          } else if (e.why !== "gone") {
            // Broken: what glinted on it thrown off.
            for (let n = budgeted(ctx.glow, L.scatter, TIER.Cosmetic); n > 0; n--) glint(ctx, s, L, rng.range(0.05, GLINT_ROUND), rng.range(0.6, 2.4), rng.range(0.2, 1.4), rng.range(0.25, 0.6), rng.range(0.6, 1.3));
          }
        }),
        ev.on("reset", () => owed.clear()),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      if (frame.dt <= 0) return;
      for (const s of ctx.sim.state.soldiers) {
        const L = veilLookOf(s);
        if (!L) {
          if (owed.size > 0) owed.delete(s.id);
          continue;
        }
        if (!seen(ctx, s)) continue;
        let due = (owed.get(s.id) ?? 0) + L.glints * s.veil * frame.dt;
        for (let n = budgeted(ctx.glow, Math.floor(due), TIER.Cosmetic); due >= 1; due--) if (n-- > 0) twinkle(ctx, s, L);
        owed.set(s.id, due);
      }
    },
    draw(ctx, frame, out) {
      // The air over each veiled body the eye makes out: the nearest to the camera first.
      shown.length = 0;
      for (const s of ctx.sim.state.soldiers) {
        const L = veilLookOf(s);
        if (L && L.haze > 0 && seen(ctx, s)) shown.push({ s, look: L, d: Math.hypot(s.x - ctx.camera.x, s.y - ctx.camera.y) });
      }
      if (shown.length > HAZES) shown.sort((a, b) => a.d - b.d);
      for (let i = 0; i < shown.length && i < HAZES; i++) {
        const { s, look } = shown[i]!;
        const h = (hazes[i] ??= { x: 0, y: 0, radius: 0, width: 0, strength: 0, kind: 1 });
        frame.interp.pose(s.id, s.x, s.y, s.crouch, s.aim, frame.alpha, pose);
        h.x = pose.x;
        h.y = pose.y;
        h.radius = look.hazeRadius;
        h.width = look.hazeRadius;
        h.strength = look.haze * s.veil;
        out.shocks.push(h);
      }
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      owed.clear();
    },
  };
}
