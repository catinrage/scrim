/**
 * Spawn protection, seen (sim/spawn-guard.ts): a soldier its spawn still protects wears a soft, shimmering halo in
 * its team's colour — a ring round its body at chest height, a faint glow inside it and glints running round the
 * ring — that pulses gently, fades as the protection runs out and blinks faster in its last half second. A blow it
 * turns away (the sim's `deflect`) throws a spark off the halo where it struck, when its tracer gets there, and the
 * halo flares there.
 *
 * All of it is glow particles (client/particles.ts): the halo drawn afresh every frame (`emit`), the sparks spawned —
 * no shader of its own, nothing in the soldier's. Seen as the soldiers are (client/systems/soldiers.ts): the local
 * player and its friends always, anyone else eye to eye.
 */
import type { RGB } from "../../core/math";
import type { SimEventMap } from "../../sim/events";
import { eyeHeight } from "../../sim/stance";
import { friendly } from "../../sim/teams/teams";
import { TICK_DT } from "../../sim/types";
import type { Pose } from "../interpolate";
import { teamRing } from "../looks/team-looks";
import { GLOW_KIND } from "../particles";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { TracerClock } from "../tracer";
import type { KnownSoldier } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

/** The halo's look. */
export const GUARD_LOOK = {
  /** The ring's radius round the body (m), at this share of the soldier's eye height. */
  radius: 0.62,
  chest: 0.6,
  /** Brightness (× the team's ring colour) of the ring, the glow inside it, and each glint running round it. */
  ring: 2.6,
  fill: 0.28,
  glint: 3.2,
  glints: 3,
  /** The glints' run round the ring (rad/s). */
  spin: 2.2,
  /** The gentle pulse: its rate (Hz) and how much it dims at its low. */
  pulse: 1.3,
  depth: 0.3,
  /** Seconds it takes to come up at the spawn, and to fade out at the end. */
  rise: 0.2,
  fade: 0.9,
  /** Its last seconds, in which it blinks, at this rate (Hz). */
  blinkFrom: 0.5,
  blink: 8,
} as const;

/** The halo's colour when a team has no look: a pale blue. */
const NO_TEAM: RGB = [0.35, 0.55, 0.9];
/** Damage types whose deflect throws sparks (a round, a blade): a blast, fire or gas only flares the halo. */
const SPARKING = new Set(["bullet", "pellet", "melee", "blade", "laser"]);

/**
 * How strongly the halo shows (0..1) with `left` s of protection left out of `total`, at time `t` (s): up as it
 * begins, a gentle pulse, fading as it runs out and blinking fast in its last `blinkFrom` s; 0 once it is over.
 */
export function guardGlow(left: number, total: number, t: number): number {
  if (left <= 0) return 0;
  const L = GUARD_LOOK;
  const rise = Math.min(1, Math.max(0, total - left) / L.rise);
  const pulse = 1 - L.depth * (0.5 + 0.5 * Math.sin(t * 2 * Math.PI * L.pulse));
  const fade = Math.min(1, left / L.fade);
  const blink = left < L.blinkFrom ? 0.55 + 0.45 * Math.cos((L.blinkFrom - left) * 2 * Math.PI * L.blink) : 1;
  return rise * pulse * fade * blink;
}

const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
/** Scratch colours (the halo allocates nothing per frame; emit copies them). */
const ringCol: [number, number, number] = [0, 0, 0];
const fillCol: [number, number, number] = [0, 0, 0];
const glintCol: [number, number, number] = [0, 0, 0];

/** `out` = `c` × `k`. */
function scaled(out: [number, number, number], c: RGB, k: number, add = 0): [number, number, number] {
  out[0] = (c[0] + add) * k;
  out[1] = (c[1] + add) * k;
  out[2] = (c[2] + add) * k;
  return out;
}

export function spawnGuardFxSystem(): ClientSystem {
  const tracers = new TracerClock();
  const unsub: (() => void)[] = [];
  let seed = 0.61;
  const rand = (): number => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };

  /** Seen by the local eye as the soldiers system shows it: the local player and friends always, else eye to eye. */
  function seen(ctx: ClientContext, s: KnownSoldier): boolean {
    if (s.id === ctx.localId) return true;
    const me = ownSoldier(ctx.sim, ctx.localId);
    return (me !== undefined && friendly(ctx.sim.state, me, s)) || ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id);
  }

  const tint = (ctx: ClientContext, s: KnownSoldier): RGB => teamRing(ctx.sim.state, s.team) ?? NO_TEAM;

  /** A blow the halo turned away, as its tracer gets there: sparks glancing back off it, and a flare of the halo. */
  function deflected(ctx: ClientContext, e: SimEventMap["deflect"]): void {
    const s = ctx.sim.soldier(e.soldierId);
    if (!s || !s.alive || s.hidden || !seen(ctx, s)) return;
    const c = tint(ctx, s);
    // The flare: a ripple of the halo's colour spreading from where it struck, a white-hot flash at its heart.
    ctx.glow.spawn({ x: e.x, y: e.y, z: e.z, life: 0.28, size: 0.08, sizeEnd: 0.42, color: [c[0] * 2.2, c[1] * 2.2, c[2] * 2.2], kind: GLOW_KIND.Ring, fadeIn: 1e-4, fadeOut: 0.2 });
    ctx.glow.spawn({ x: e.x, y: e.y, z: e.z, life: 0.07, size: 0.12, color: [2.6, 2.5, 2.3], kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.05 });
    if (!SPARKING.has(e.damageType)) return;
    // Glancing back the way it came, spread wide, hot white cooling to the halo's colour.
    const n = e.damageType === "pellet" ? 3 : 7;
    for (let i = 0; i < n; i++) {
      const a = e.angle + Math.PI + (rand() - 0.5) * 2.4;
      const v = 2.5 + rand() * 4.5;
      const hot = rand();
      ctx.glow.spawn({
        x: e.x,
        y: e.y,
        z: e.z,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        vz: rand() * 2.4 - 0.6,
        life: 0.12 + rand() * 0.22,
        size: 0.012 + rand() * 0.01,
        color: [2.4 * hot + c[0] * 2 * (1 - hot), 2.3 * hot + c[1] * 2 * (1 - hot), 2.1 * hot + c[2] * 2 * (1 - hot)],
        kind: GLOW_KIND.Spark,
        stretch: 0.045,
        drag: 2.5,
        gravity: 6,
        walls: true,
      });
    }
  }

  /** The halo round soldier `s` this frame, at strength `k`. */
  function halo(ctx: ClientContext, frame: FrameInfo, s: KnownSoldier, k: number): void {
    const L = GUARD_LOOK;
    const c = tint(ctx, s);
    frame.interp.pose(s.id, s.x, s.y, 0, s.aim, frame.alpha, pose);
    const z = eyeHeight(s) * L.chest;
    // The ring (a glow ring's rim is at 0.8 of its size), the glow inside it.
    ctx.glow.emit({ x: pose.x, y: pose.y, z, size: L.radius / 0.8, color: scaled(ringCol, c, L.ring * k), alpha: 1, kind: GLOW_KIND.Ring });
    ctx.glow.emit({ x: pose.x, y: pose.y, z, size: L.radius, color: scaled(fillCol, c, L.fill * k), alpha: 1, kind: GLOW_KIND.Glow });
    // Glints running round the ring, whiter than it: the shimmer.
    const g = L.glint * k;
    for (let i = 0; i < L.glints; i++) {
      const a = frame.time * L.spin + (i * 2 * Math.PI) / L.glints + s.id;
      const tw = 0.6 + 0.4 * Math.sin(frame.time * 7 + i * 2.1);
      ctx.glow.emit({
        x: pose.x + Math.cos(a) * L.radius,
        y: pose.y + Math.sin(a) * L.radius,
        z,
        size: 0.06,
        color: scaled(glintCol, c, g * tw, 0.6),
        alpha: 1,
        kind: GLOW_KIND.Spark,
      });
    }
  }

  return {
    name: "spawn-guard-fx",
    attach(ctx) {
      const ev = ctx.sim.events;
      unsub.push(tracers.follow(ev));
      unsub.push(ev.on("deflect", (e) => tracers.when(`g${e.soldierId}`, e.attackerId, e.source, e.x, e.y, () => deflected(ctx, e))));
      unsub.push(ev.on("leave", (e) => tracers.cancel(`g${e.soldierId}`)));
    },
    update(_ctx, frame) {
      tracers.advance(frame.dt, frame.time);
    },
    draw(ctx, frame) {
      const total = ctx.sim.state.rules.spawnProtection;
      for (const s of ctx.sim.state.soldiers) {
        if (!s.alive || s.hidden || s.spawnGuard <= 0) continue;
        // Where it stands between the last tick and the next: its protection a little further run out.
        const k = guardGlow(s.spawnGuard - frame.alpha * TICK_DT, total, frame.time);
        if (k > 0.005 && seen(ctx, s)) halo(ctx, frame, s, k);
      }
    },
    dispose() {
      for (const u of unsub) u();
      unsub.length = 0;
      tracers.clear();
    },
  };
}
