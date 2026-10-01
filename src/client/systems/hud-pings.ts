/**
 * Sound made visible (PLAN §3 "Line of sight", the Sonic Sense touch): a
 * gunshot, a blast or a running footstep the local player hears but cannot
 * see appears as a faint ring where it happened, like Sonic Sense's sound
 * fronts. The pings come from UiEvents (ui/ui-events.ts: in earshot, out of
 * sight, settings.soundPings); this turns each new one into glow fronts
 * (GLOW_KIND.Front: a thin chromatic line with a soft trail, drawn on the
 * floor and never fogged).
 */
import type { RGB } from "../../core/math";
import type { Ping, PingKind } from "../../ui/ui-events";
import { GLOW_KIND, type Particles } from "../particles";

interface RingLook {
  /** Start and end radius (m) of the front, and how long it runs (s). */
  size: number;
  sizeEnd: number;
  life: number;
  color: RGB;
  /** Width of the front's line (m). */
  width: number;
  /** A second, slower front behind the first (Sonic Sense's double ring). */
  echo: boolean;
}

/** Warm and faint: heard, not seen. */
export const PING_LOOK: Readonly<Record<PingKind, RingLook>> = {
  shot: { size: 0.35, sizeEnd: 3.4, life: 0.9, color: [0.2, 0.15, 0.08], width: 0.045, echo: true },
  blast: { size: 0.6, sizeEnd: 7.5, life: 1.3, color: [0.26, 0.17, 0.08], width: 0.07, echo: true },
  step: { size: 0.2, sizeEnd: 1.3, life: 0.6, color: [0.14, 0.11, 0.07], width: 0.03, echo: false },
  // A noise (a door, a switch, a noise maker): its front runs out to the noise's own reach (NOISE_RING), paler and a
  // little brighter than what is only overheard — it says how far the noise carries.
  noise: { size: 0.3, sizeEnd: 6, life: 1.1, color: [0.42, 0.38, 0.27], width: 0.06, echo: true },
};

/** A noise's ring: how long its front takes to reach `reach` m (s) — a door's about 0.8 s, a noise maker's 1.5 s. */
export const NOISE_RING = { base: 0.5, perMetre: 0.07, least: 0.7, most: 1.6 } as const;
export const noiseRingLife = (reach: number): number => Math.min(NOISE_RING.most, Math.max(NOISE_RING.least, NOISE_RING.base + NOISE_RING.perMetre * reach));

/** Ground height the rings are drawn at (just above the floor). */
const RING_Z = 0.06;
/** Where a front's line is, as a share of its size (render/glsl/particles.ts, the sound front: r − 0.9). */
export const FRONT_AT = 0.9;

/** Spawn the rings of the pings raised since the last frame and forget them. */
export function spawnPingRings(glow: Particles, fresh: Ping[]): number {
  let n = 0;
  for (const p of fresh) {
    const look = PING_LOOK[p.kind];
    // A noise's front ends at its reach — the line is drawn at FRONT_AT of a front's size (render/glsl/particles.ts) —,
    // in the time that takes.
    const sizeEnd = p.reach === undefined ? look.sizeEnd : p.reach / FRONT_AT;
    const life = p.reach === undefined ? look.life : noiseRingLife(p.reach);
    glow.spawn({ x: p.x, y: p.y, z: RING_Z, life, size: look.size, sizeEnd, color: look.color, kind: GLOW_KIND.Front, stretch: look.width, fadeIn: 0.04, fadeOut: life * 0.7 });
    n++;
    if (look.echo) {
      glow.spawn({ x: p.x, y: p.y, z: RING_Z, life: life * 1.35, size: look.size * 0.5, sizeEnd: sizeEnd * 0.72, color: scale(look.color, 0.55), kind: GLOW_KIND.Front, stretch: look.width * 0.8, fadeIn: 0.12, fadeOut: life });
      n++;
    }
  }
  fresh.length = 0;
  return n;
}

const scale = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
