/**
 * Wet through, on the body (surfaces: a status whose look is `wet` — client/looks/status-looks.ts `WetBody`): water
 * running off it in drops that fall round its feet, and a glisten on it — glints on its head, shoulders and kit that
 * come and go as the light catches the water —, where the local eye sees it; less of both as it dries. (The wet it
 * leaves on the ground is the ground stamps': ground-stamps.ts.) Read from the status looks: no status is named here.
 * Cosmetic: its own RNG, nothing here is the sim's.
 */
import { clamp01 } from "../../../core/math";
import { Rng } from "../../../core/rng";
import { eyeHeight } from "../../../sim/stance";
import { friendly } from "../../../sim/teams/teams";
import { statusLookOf, type WetBody } from "../../looks/status-looks";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import type { Pose } from "../../interpolate";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { budgeted, TIER } from "../effects-core";
import type { KnownSoldier } from "../../../sim/known";
import { ownSoldier } from "../../../sim/view";

/** A standing body's top (m), how much lower crouched, and its radius for what runs off it (client/systems/status-fx.ts's). */
const TOP = 1.75;
const CROUCH_DROP = 0.5;
const R = 0.26;
/** How fast a glint comes and goes (per s), and how small it is (m). */
const TWINKLE = 2.6;
const GLINT_SIZE = 0.05;

const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };

/** The wet look soldier `s` carries now and how much of it (0..1), or undefined. */
export function wetOn(s: Pick<KnownSoldier, "status" | "alive">): { look: WetBody; amount: number } | undefined {
  if (!s.alive) return undefined;
  let found: { look: WetBody; amount: number } | undefined;
  for (const inst of s.status) {
    const look = statusLookOf(inst.id)?.body;
    if (look?.kind !== "wet" || inst.amount <= 0) continue;
    const amount = clamp01(inst.amount);
    if (!found || amount > found.amount) found = { look, amount };
  }
  return found;
}

export function wetBodiesSystem(): ClientSystem {
  const rng = new Rng(0x50a4_ed01);
  const offs: (() => void)[] = [];
  /** Drops owed per soldier (fractions carry). */
  const owed = new Map<number, number>();
  let dark = 0;

  const seen = (ctx: ClientContext, s: KnownSoldier, me: KnownSoldier | undefined): boolean =>
    s.id === ctx.localId || (me !== undefined && friendly(ctx.sim.state, me, s)) || ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id);

  return {
    name: "wet-bodies",
    attach(ctx) {
      offs.push(
        ctx.sim.events.on("leave", (e) => owed.delete(e.soldierId)),
        ctx.sim.events.on("reset", () => owed.clear()),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      dark = darkness(ctx.settings.timeOfDay);
      if (frame.dt <= 0) return;
      const me = ownSoldier(ctx.sim, ctx.localId);
      for (const s of ctx.sim.state.soldiers) {
        if (s.status.length === 0 || s.hidden) continue;
        const wet = wetOn(s);
        if (!wet || !seen(ctx, s, me)) continue;
        frame.interp.pose(s.id, s.x, s.y, 0, s.aim, frame.alpha, pose);
        const top = TOP - CROUCH_DROP * s.crouch;
        // Drops off its clothes and its kit, falling round its feet (a little of its own motion in them).
        const due = (owed.get(s.id) ?? 0) + wet.look.drops * wet.amount * frame.dt;
        const n = budgeted(ctx.lit, Math.floor(due), TIER.Cosmetic);
        owed.set(s.id, due - Math.floor(due));
        for (let i = 0; i < n; i++) {
          const p = rng.disc(R);
          const shade = rng.range(0.85, 1.2);
          ctx.lit.spawn({ x: pose.x + p.x, y: pose.y + p.y, z: rng.range(0.55, top - 0.1), vx: s.vx * 0.5 + p.x * 1.2, vy: s.vy * 0.5 + p.y * 1.2, vz: rng.range(-0.4, 0.5), life: rng.range(0.5, 0.8), size: rng.range(0.016, 0.03), color: [wet.look.color[0] * shade, wet.look.color[1] * shade, wet.look.color[2] * shade], kind: LIT_KIND.Droplet, gravity: 9.8, drag: 0.3, fadeIn: 1e-3, fadeOut: 0.15 });
        }
      }
    },
    draw(ctx, frame) {
      const me = ownSoldier(ctx.sim, ctx.localId);
      const k = 0.45 + 0.4 * (1 - dark);
      for (const s of ctx.sim.state.soldiers) {
        if (s.status.length === 0 || s.hidden) continue;
        const wet = wetOn(s);
        if (!wet || !seen(ctx, s, me)) continue;
        frame.interp.pose(s.id, s.x, s.y, 0, s.aim, frame.alpha, pose);
        const top = TOP - CROUCH_DROP * s.crouch;
        const cos = Math.cos(pose.angle);
        const sin = Math.sin(pose.angle);
        // Glints at fixed spots on it (its own, by its id), each coming and going on its own clock.
        for (let i = 0; i < wet.look.glints; i++) {
          const h = ((s.id * 0.6180339 + i * 0.3819660) % 1 + 1) % 1;
          const phase = (frame.time * TWINKLE * (0.7 + 0.6 * h) + h * 7) % 1;
          const shine = Math.max(0, 1 - Math.abs(phase * 2 - 1) * 2.2) * wet.amount;
          if (shine <= 0.02) continue;
          const a = h * Math.PI * 2 + i * 2.399963;
          const r = R * (0.25 + 0.75 * ((h * 13.7) % 1));
          const lx = Math.cos(a) * r;
          const ly = Math.sin(a) * r * 1.25;
          ctx.glow.emit({ x: pose.x + lx * cos - ly * sin, y: pose.y + lx * sin + ly * cos, z: top - 0.05 - 0.3 * ((h * 5.3) % 1), size: GLINT_SIZE * (0.6 + 0.7 * shine), color: [wet.look.glint[0] * shine * k, wet.look.glint[1] * shine * k, wet.look.glint[2] * shine * k], alpha: 1, kind: GLOW_KIND.Glow });
        }
      }
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      owed.clear();
    },
  };
}
