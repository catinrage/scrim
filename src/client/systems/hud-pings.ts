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
};

/** Ground height the rings are drawn at (just above the floor). */
const RING_Z = 0.06;

/** Spawn the rings of the pings raised since the last frame and forget them. */
export function spawnPingRings(glow: Particles, fresh: Ping[]): number {
  let n = 0;
  for (const p of fresh) {
    const look = PING_LOOK[p.kind];
    glow.spawn({ x: p.x, y: p.y, z: RING_Z, life: look.life, size: look.size, sizeEnd: look.sizeEnd, color: look.color, kind: GLOW_KIND.Front, stretch: look.width, fadeIn: 0.04, fadeOut: look.life * 0.7 });
    n++;
    if (look.echo) {
      glow.spawn({ x: p.x, y: p.y, z: RING_Z, life: look.life * 1.35, size: look.size * 0.5, sizeEnd: look.sizeEnd * 0.72, color: scale(look.color, 0.55), kind: GLOW_KIND.Front, stretch: look.width * 0.8, fadeIn: 0.12, fadeOut: look.life });
      n++;
    }
  }
  fresh.length = 0;
  return n;
}

const scale = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
