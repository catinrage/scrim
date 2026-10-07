/**
 * Where a shell will land, marked on the ground (a projectile whose look has a `warn`, client/looks/types.ts
 * `WarnLook`: the Spotter Mortar's): from the sim's `incoming` — where, and in how long — until it lands or is gone.
 * What the whistle says to the ears, for the eyes of whoever sees that ground, friend or foe:
 *
 * - **the ring**: as wide as the look's share of the shell's burst (its payload's radius), a thin line of light with
 *   a gap at each quarter, beating faster as the shell comes down;
 * - **the closing ring**: dashes turning inside it, drawn in from the ring to the middle over the shell's last
 *   seconds — where they meet, it lands;
 * - **the cross** at the middle, and the ground inside the ring tinted, deeper as the shell nears.
 *
 * Lines of the lit batch's light (they keep their colour on sunlit sand, where a glow washes out) with a soft glow
 * under them for the bloom, fuller by night. Cosmetic: it reads the sim and writes nothing.
 */
import { PROJECTILES } from "../../../sim/content";
import type { DrawLists } from "../../frame-builder";
import { projectileLookOf, type WarnLook } from "../../looks";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../../particles";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";

const TAU = Math.PI * 2;
/** The ring: its chords (a gap at each quarter: `gap` chords left out), its line's half width (m), how high over the ground (m). */
const RING = { chords: 48, gap: 1, width: 0.04, z: 0.05 } as const;
/** The closing ring: its dashes (every other chord), how fast they turn (rad/s), where it ends (the share of the ring's radius). */
const CLOSING = { chords: 24, turn: 1.4, end: 0.06, width: 0.05 } as const;
/** The cross at the middle: from and to (m). */
const CROSS = { from: 0.14, to: 0.42 } as const;
/** Its beat: beats a second as it is announced, and as it lands; how deep (0..1). */
const BEAT = { slow: 2.2, fast: 7, depth: 0.45 } as const;
/** The glow under the lines: its width × the line's, its strength by day and by night. */
const GLOW = { width: 3.2, day: 0.1, night: 0.5 } as const;
/** The ground inside the ring, tinted with its colour: how opaque as it is announced, and as the shell lands. */
const FILL = { from: 0.05, to: 0.2 } as const;
/** A burst without a blast is marked this wide (m). */
const NO_BLAST = 2.5;

/** A shell on its way down: where it will land, when it was announced (sim time) and how long it had then, how wide its mark. */
interface Warned {
  look: WarnLook;
  x: number;
  y: number;
  z: number;
  since: number;
  eta: number;
  radius: number;
}

type Line = FrameParticle & { color: [number, number, number] };

export function shellWarningSystem(): ClientSystem {
  const warned = new Map<number, Warned>();
  const offs: (() => void)[] = [];
  const core: Line = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: LIT_KIND.Beam, dirX: 1, dirY: 0, stretch: 1, seed: 0 };
  const halo: Line = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: GLOW_KIND.Beam, dirX: 1, dirY: 0, stretch: 1, seed: 0 };
  const fill: Line = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 0, kind: LIT_KIND.Shade };

  /** A line of the mark's light from (ax, ay) to (bx, by) at height `z`: `k` bright, its glow `g`. */
  const line = (ctx: ClientContext, ax: number, ay: number, bx: number, by: number, z: number, width: number, k: number, g: number): void => {
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-4) return;
    const dx = (bx - ax) / len;
    const dy = (by - ay) / len;
    for (const p of [core, halo]) {
      p.x = bx;
      p.y = by;
      p.z = z;
      p.dirX = dx;
      p.dirY = dy;
      p.stretch = len;
    }
    core.size = width;
    core.alpha = k;
    ctx.lit.emit(core);
    halo.size = width * GLOW.width;
    halo.alpha = g;
    ctx.glow.emit(halo);
  };

  /** A circle of `n` chords of radius `r` round (x, y), turned by `turn`, every chord `i` for which `skip(i)` left out. */
  const circle = (ctx: ClientContext, x: number, y: number, z: number, r: number, n: number, turn: number, width: number, k: number, g: number, skip: (i: number) => boolean): void => {
    for (let i = 0; i < n; i++) {
      if (skip(i)) continue;
      const a0 = turn + (i / n) * TAU;
      const a1 = turn + ((i + 1) / n) * TAU;
      line(ctx, x + Math.cos(a0) * r, y + Math.sin(a0) * r, x + Math.cos(a1) * r, y + Math.sin(a1) * r, z, width, k, g);
    }
  };

  const quarterGap = (i: number): boolean => i % (RING.chords / 4) < RING.gap;
  const everyOther = (i: number): boolean => (i & 1) === 1;

  /** What a restart, or a new round, takes (client/round-clean.ts): the shells warned of. */
  const clear = (): void => {
    warned.clear();
  };
  return {
    name: "shell-warning",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("incoming", (e) => {
          const look = projectileLookOf(e.def)?.warn;
          if (!look) return;
          const payload = PROJECTILES.find(e.def)?.payload;
          const burst = payload?.kind === "blast" ? payload.radius : NO_BLAST;
          warned.set(e.projectileId, { look, x: e.x, y: e.y, z: e.z, since: ctx.sim.state.time, eta: Math.max(e.eta, 1e-3), radius: burst * look.share });
        }),
        ev.on("entityEnd", (e) => warned.delete(e.entityId)),
        ev.on("reset", clear),
      );
    },
    draw(ctx: ClientContext, frame: FrameInfo, _out: DrawLists) {
      if (warned.size === 0) return;
      const dark = darkness(ctx.settings.timeOfDay);
      const glow = GLOW.day + (GLOW.night - GLOW.day) * dark;
      for (const w of warned.values()) {
        if (ctx.visibility.enabled && !ctx.visibility.canSee(w.x, w.y, w.z + 0.1)) continue;
        const t = Math.max(0, frame.time - w.since);
        const u = Math.min(1, t / w.eta);
        // Its beat quickens as it comes down (the phase is the beat's integral: no jump as it speeds up).
        const beats = BEAT.slow * t + ((BEAT.fast - BEAT.slow) * t * t) / (2 * w.eta);
        const beat = 1 - BEAT.depth * (0.5 + 0.5 * Math.cos(beats * TAU));
        const c = w.look.color;
        for (const p of [core, halo]) {
          p.color[0] = c[0];
          p.color[1] = c[1];
          p.color[2] = c[2];
        }
        const z = w.z + RING.z;
        // It comes up as it is announced.
        const there = Math.min(1, t / 0.12);
        // The ground it will take, tinted (the lit batch: it darkens in shade as the ground does).
        const lum = Math.max(c[0], c[1], c[2], 1e-6);
        fill.x = w.x;
        fill.y = w.y;
        fill.z = w.z + RING.z * 0.5;
        fill.size = w.radius;
        fill.color[0] = c[0] / lum;
        fill.color[1] = c[1] / lum;
        fill.color[2] = c[2] / lum;
        fill.alpha = there * (FILL.from + (FILL.to - FILL.from) * u * u);
        ctx.lit.emit(fill);
        circle(ctx, w.x, w.y, z, w.radius, RING.chords, 0, RING.width, there * (0.45 + 0.4 * beat), glow * there * beat, quarterGap);
        const r = w.radius * (1 - (1 - CLOSING.end) * u);
        circle(ctx, w.x, w.y, z, r, CLOSING.chords, t * CLOSING.turn, CLOSING.width, there * (0.55 + 0.45 * u), glow * there, everyOther);
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * TAU + Math.PI / 4;
          line(ctx, w.x + Math.cos(a) * CROSS.from, w.y + Math.sin(a) * CROSS.from, w.x + Math.cos(a) * CROSS.to, w.y + Math.sin(a) * CROSS.to, z, RING.width, there * (0.5 + 0.5 * beat), glow * there);
        }
      }
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      warned.clear();
    },
  };
}
