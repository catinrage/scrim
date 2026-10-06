/**
 * Bolts of light (an item of the `energy` fire style whose look names one: `ItemLook.bolt`, a `BoltLook` — the
 * projectile renderer leaves such a projectile to its fire style):
 *
 * - **As it leaves** (the sim's `launch`): a burst of both strands' sparks out of the muzzle along the shot, a flash of
 *   its light, and for the local player a small kick.
 * - **In flight** (every frame, each projectile of such an item): a white-hot heart in a soft glow, two strands of
 *   light wound round its line — turning as it flies, each laying motes behind it that fade, so the double twist
 *   trails it —, and the light it carries.
 *
 * Where it ends is its payload's to show (a swap's jump or its fizzle: warp-fx.ts). An enemy's bolt the local eye
 * cannot see is not drawn; its light spills. Cosmetic: its own RNG, nothing here is the sim's.
 */
import type { RGB } from "../../../core/math";
import { Rng } from "../../../core/rng";
import { PROJECTILE } from "../../../sim/projectiles/projectile";
import type { DrawLists } from "../../frame-builder";
import type { Pose } from "../../interpolate";
import { lookOf, type BoltLook } from "../../looks";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { seenByEye } from "../../renderers/fog";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { budgeted, TIER, TimedLights } from "../effects-core";

const TAU = Math.PI * 2;
const scaled = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** A bolt's strands as last laid: how far it had flown then (m), by its projectile's id. */
type Laid = Map<number, number>;

export function boltSystem(): ClientSystem {
  const rng = new Rng(0xb017_c4a6);
  const lights = new TimedLights();
  const laid: Laid = new Map();
  const offs: (() => void)[] = [];
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  let dark = 0;

  const glowScale = (): number => 0.5 + 0.5 * dark;

  /** Where strand `i` (0 or 1) is, `along` m down a bolt's flight from (x, y, z) heading (ux, uy): into `at`. */
  const at = { x: 0, y: 0, z: 0 };
  function strand(L: BoltLook, i: number, along: number, x: number, y: number, z: number, ux: number, uy: number): void {
    const phase = along * L.turns * TAU + i * Math.PI;
    const side = Math.sin(phase) * L.twist;
    at.x = x - uy * side;
    at.y = y + ux * side;
    at.z = z + Math.cos(phase) * L.twist;
  }

  /** What a restart, or a new round, takes (client/round-clean.ts): the lights, what the bolts laid. */
  const clear = (): void => {
    lights.clear();
    laid.clear();
  };
  return {
    name: "bolts",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("launch", (e) => {
          const L = lookOf(e.item)?.bolt;
          if (!L) return;
          const speed = Math.hypot(e.vx, e.vy) || 1;
          const ux = e.vx / speed;
          const uy = e.vy / speed;
          const s = ctx.sim.soldier(e.soldierId);
          lights.add({ x: e.x, y: e.y, z: e.z, color: scaled(L.light, 1.6), radius: L.reach, shadows: true, priority: 2, life: 0.12, hold: 0.3 });
          if (e.soldierId === ctx.localId) {
            ctx.camera.kick(-ux * L.kick, -uy * L.kick);
            ctx.camera.shake(L.shake);
          }
          if (!seenByEye(ctx, e.soldierId, s?.team ?? -1, e.x, e.y, e.z)) return;
          const k = glowScale();
          ctx.glow.spawn({ x: e.x, y: e.y, z: e.z, life: 0.14, size: L.size * 2.4, sizeEnd: L.size * 6, color: scaled(L.core, 0.5 * k), kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.12 });
          const n = budgeted(ctx.glow, L.sparks, TIER.Normal);
          for (let i = 0; i < n; i++) {
            const a = Math.atan2(uy, ux) + rng.range(-0.7, 0.7);
            const v = rng.range(1.5, 5.5);
            const life = rng.range(0.18, 0.42);
            ctx.glow.spawn({ x: e.x, y: e.y, z: e.z + rng.range(-0.05, 0.05), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.6, 1.2), drag: 2.2, gravity: 3, life, size: rng.range(0.014, 0.026), color: scaled(L.strands[i % 2]!, k * rng.range(0.7, 1.2)), kind: GLOW_KIND.Spark, stretch: 0.03, fadeIn: 1e-3, fadeOut: life * 0.7 });
          }
        }),
        ev.on("entityEnd", (e) => laid.delete(e.entityId)),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      dark = darkness(ctx.settings.timeOfDay);
      lights.update(frame.dt);
      if (frame.dt <= 0) return;
      // The strands' motes, laid every `every` m of flight behind each bolt: they stay where they were laid and fade.
      for (const p of ctx.sim.world.all(PROJECTILE)) {
        const L = lookOf(p.item)?.bolt;
        if (!L || p.dudAt >= 0) continue;
        const speed = Math.hypot(p.vx, p.vy);
        if (speed < 1e-3) continue;
        const ux = p.vx / speed;
        const uy = p.vy / speed;
        const from = laid.get(p.id) ?? 0;
        // Never more than a frame's worth of catching up (a bolt first seen far into its flight starts here).
        let d = Math.max(from, p.travelled - 1.2);
        if (!seenByEye(ctx, p.owner, p.team, p.x, p.y, p.z)) {
          laid.set(p.id, p.travelled);
          continue;
        }
        const k = glowScale();
        for (; d + L.every <= p.travelled; d += L.every) {
          const back = p.travelled - (d + L.every);
          for (let i = 0; i < 2; i++) {
            strand(L, i, d + L.every, p.x - ux * back, p.y - uy * back, p.z, ux, uy);
            ctx.glow.spawn({ x: at.x, y: at.y, z: at.z, life: L.trail, size: 0.05, sizeEnd: 0.012, color: scaled(L.strands[i]!, 0.75 * k), kind: GLOW_KIND.Glow, fadeIn: 1e-3, fadeOut: L.trail * 0.9 });
          }
        }
        laid.set(p.id, d);
      }
    },
    draw(ctx: ClientContext, frame: FrameInfo, out: DrawLists) {
      lights.draw(out.lights);
      for (const p of ctx.sim.world.all(PROJECTILE)) {
        const L = lookOf(p.item)?.bolt;
        if (!L || p.dudAt >= 0) continue;
        frame.interp.pose(p.id, p.x, p.y, p.z, p.angle, frame.alpha, pose);
        out.lights.add({ x: pose.x, y: pose.y, z: pose.z, color: L.light, radius: L.reach, shadows: false, priority: 2 });
        if (!seenByEye(ctx, p.owner, p.team, pose.x, pose.y, pose.z)) continue;
        const speed = Math.hypot(p.vx, p.vy) || 1;
        const ux = p.vx / speed;
        const uy = p.vy / speed;
        const k = glowScale();
        const flick = 0.88 + 0.12 * Math.sin(frame.time * 53 + p.id);
        ctx.glow.emit({ x: pose.x, y: pose.y, z: pose.z, size: L.size * 4.2 * flick, color: L.core, alpha: 0.4 * k, kind: GLOW_KIND.Glow, seed: 0.4 });
        ctx.lit.emit({ x: pose.x, y: pose.y, z: pose.z, size: L.size, color: L.core, alpha: 1, kind: LIT_KIND.Core, seed: 0.3 });
        // How far along its flight it is drawn (between ticks: by its age then).
        const along = p.travelled - Math.hypot(p.x - pose.x, p.y - pose.y);
        for (let i = 0; i < 2; i++) {
          strand(L, i, along, pose.x, pose.y, pose.z, ux, uy);
          ctx.glow.emit({ x: at.x, y: at.y, z: at.z, size: L.size * 2.1, color: L.strands[i]!, alpha: 0.9 * k, kind: GLOW_KIND.Glow, seed: 0.1 + i * 0.5 });
          ctx.lit.emit({ x: at.x, y: at.y, z: at.z, size: L.size * 0.5, color: L.strands[i]!, alpha: 0.75, kind: LIT_KIND.Core, seed: 0.2 + i * 0.5 });
        }
      }
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      lights.clear();
      laid.clear();
    },
  };
}
