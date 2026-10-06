/**
 * A blade that drinks, as it is seen (the sim's `leech`, sim/melee/leech.ts: a blow that gave its wielder back a
 * share of what it took; how it looks is its item's: `ItemLook.nature.leech`, a `LeechLook` — a blade without one
 * drinks unseen):
 *
 * - **The motes**: the victim's life torn out of the wound — more of them the more the blow took —, each thrown out
 *   of it along the blow and up, then drawn across to whoever struck, faster as it comes, to its chest wherever it
 *   has moved to meanwhile; a heart of its own colour (it holds by day) in a small glow, its light strung out behind
 *   it. They leave one after another over a third of a second, so it is a stream strung out along the way, not a
 *   puff at the wound.
 * - **As they arrive**: a pulse of their colour on the wielder — a glow at its chest that swells with each mote and
 *   dies away, and a little light.
 *
 * A mote is drawn only where the local eye sees it, unless its wielder is the local player's side's (the rule the
 * other effects keep). Cosmetic: its own RNG, nothing here is the sim's.
 */
import type { RGB } from "../../../core/math";
import { Rng } from "../../../core/rng";
import type { SimEventMap } from "../../../sim/events";
import { chestHeight } from "../../../sim/stance";
import type { DrawLists } from "../../frame-builder";
import type { Pose } from "../../interpolate";
import { lookOf, type LeechLook } from "../../looks";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { seenByEye } from "../../renderers/fog";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { PRIORITY, TimedLights } from "../effects-core";

/** Motes in the air at once, at most (the oldest go first). */
export const MAX_MOTES = 160;
/** The motes of one blow leave the wound over this long (s): a stream of them, strung out along the way. */
const STREAM = 0.3;
/** How far behind its heart each of a mote's after-images is drawn (a share of its way): its light trailing after it. */
const TRAIL = [0.05, 0.1, 0.16] as const;
/** How sharply a mote gathers speed toward the wielder (1: evenly; more: a slow start, a fast arrival). */
const DRAW_IN = 1.25;

/** How white-hot a mote's heart is drawn (the lit core's own measure, 0..1): its own colour mostly — a heart, not a spark. */
export const HEART = 0.12;

/** `c` × `k`. */
const scaled = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** One mote on its way: from the wound, by a point it is thrown out to, to the wielder. */
interface Mote {
  look: LeechLook;
  x: number;
  y: number;
  z: number;
  cx: number;
  cy: number;
  cz: number;
  to: number;
  team: number;
  /** s since it left the wound (negative: not yet), and how long its way takes. */
  age: number;
  life: number;
  size: number;
  seed: number;
}

/** The pulse on a wielder: how strong now (each arrival adds to it), and the look it dies away by. */
interface Pulse {
  look: LeechLook;
  strength: number;
}

export function leechSystem(): ClientSystem {
  const rng = new Rng(0xb100_d5ed);
  const lights = new TimedLights();
  const motes: Mote[] = [];
  const pulses = new Map<number, Pulse>();
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  const offs: (() => void)[] = [];
  let dark = 0;

  /** How bright a glow shows now: fuller by night, held back against the sun. */
  const glowScale = (): number => 0.5 + 0.5 * dark;

  function drawn(ctx: ClientContext, e: SimEventMap["leech"], L: LeechLook): void {
    const s = ctx.sim.soldier(e.soldierId);
    if (!s) return;
    const n = motesFor(L, e.taken);
    // Out of the wound: along the blow (away from whoever struck), fanned wide, and up.
    const along = Math.atan2(e.y - s.y, e.x - s.x);
    for (let i = 0; i < n; i++) {
      const a = along + rng.range(-1.25, 1.25);
      const out = L.burst * rng.range(0.5, 1.2);
      motes.push({
        look: L,
        x: e.x + rng.range(-0.05, 0.05),
        y: e.y + rng.range(-0.05, 0.05),
        z: e.z + rng.range(-0.15, 0.2),
        cx: e.x + Math.cos(a) * out,
        cy: e.y + Math.sin(a) * out,
        cz: e.z + rng.range(0.25, 0.95),
        to: e.soldierId,
        team: s.team,
        age: -STREAM * (i / n) - rng.range(0, 0.02),
        life: L.time * rng.range(0.78, 1.22),
        size: L.size * rng.range(0.75, 1.3),
        seed: rng.next(),
      });
    }
    if (motes.length > MAX_MOTES) motes.splice(0, motes.length - MAX_MOTES);
  }

  /** Where mote `m` is `u` of its way along (0 the wound .. 1 the wielder at (tx, ty, tz)), into `out`. */
  function at(m: Mote, u: number, tx: number, ty: number, tz: number, out: { x: number; y: number; z: number }): void {
    const k = Math.pow(Math.min(1, Math.max(0, u)), DRAW_IN);
    const a = (1 - k) * (1 - k);
    const b = 2 * k * (1 - k);
    const c = k * k;
    out.x = a * m.x + b * m.cx + c * tx;
    out.y = a * m.y + b * m.cy + c * ty;
    out.z = a * m.z + b * m.cz + c * tz;
  }

  const p = { x: 0, y: 0, z: 0 };

  function clear(): void {
    lights.clear();
    motes.length = 0;
    pulses.clear();
  }

  return {
    name: "leeches",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("leech", (e) => {
          const L = lookOf(e.item)?.nature?.leech;
          if (L) drawn(ctx, e, L);
        }),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      dark = darkness(ctx.settings.timeOfDay);
      lights.update(frame.dt);
      for (const [id, pulse] of pulses) {
        pulse.strength -= frame.dt / Math.max(pulse.look.pulse, 1e-3);
        if (pulse.strength <= 0) pulses.delete(id);
      }
      for (let i = motes.length - 1; i >= 0; i--) {
        const m = motes[i]!;
        m.age += frame.dt;
        const s = ctx.sim.soldier(m.to);
        // Its wielder gone or fallen: it has nowhere to go, and is gone too.
        if (!s || !s.alive) {
          motes.splice(i, 1);
          continue;
        }
        if (m.age < m.life) continue;
        motes.splice(i, 1);
        // Arrived: the pulse on its wielder swells (and its light, with the first of a blow's motes).
        const pulse = pulses.get(m.to);
        if (pulse) pulse.strength = Math.min(1, pulse.strength + 0.3);
        else {
          pulses.set(m.to, { look: m.look, strength: 0.5 });
          lights.add({ x: s.x, y: s.y, z: chestHeight(s), color: m.look.light, radius: m.look.reach, shadows: false, priority: PRIORITY.muzzle, life: m.look.pulse * 1.6, hold: 0.4 });
        }
      }
    },
    draw(ctx: ClientContext, frame: FrameInfo, out: DrawLists) {
      lights.draw(out.lights);
      const k = glowScale();
      for (const m of motes) {
        if (m.age < 0) continue;
        const s = ctx.sim.soldier(m.to);
        if (!s) continue;
        frame.interp.pose(s.id, s.x, s.y, 0, s.aim, frame.alpha, pose);
        const tz = chestHeight(s);
        const u = m.age / m.life;
        at(m, u, pose.x, pose.y, tz, p);
        if (!seenByEye(ctx, m.to, m.team, p.x, p.y, p.z)) continue;
        const L = m.look;
        // Brighter as it gathers speed; its heart holds its colour by day, its glow blooms by night.
        const quick = 0.6 + 0.4 * u;
        ctx.lit.emit({ x: p.x, y: p.y, z: p.z, size: m.size * 0.62, color: L.core, alpha: HEART, kind: LIT_KIND.Core, seed: m.seed });
        ctx.glow.emit({ x: p.x, y: p.y, z: p.z, size: m.size * 1.6, color: scaled(L.color, 0.7 * quick * k), alpha: 1, kind: GLOW_KIND.Glow });
        for (let i = 0; i < TRAIL.length; i++) {
          const back = u - TRAIL[i]! * (0.4 + 0.6 * u);
          if (back <= 0) break;
          at(m, back, pose.x, pose.y, tz, p);
          const fade = 0.7 - 0.2 * i;
          ctx.lit.emit({ x: p.x, y: p.y, z: p.z, size: m.size * 0.55 * fade, color: L.color, alpha: HEART / 2, kind: LIT_KIND.Core, seed: (m.seed + 0.3 * (i + 1)) % 1 });
        }
      }
      for (const [id, pulse] of pulses) {
        const s = ctx.sim.soldier(id);
        if (!s || !s.alive) continue;
        frame.interp.pose(s.id, s.x, s.y, 0, s.aim, frame.alpha, pose);
        const z = chestHeight(s);
        if (!seenByEye(ctx, s.id, s.team, pose.x, pose.y, z)) continue;
        const L = pulse.look;
        const e = pulse.strength * pulse.strength;
        ctx.glow.emit({ x: pose.x, y: pose.y, z, size: 0.26 + 0.24 * pulse.strength, color: scaled(L.color, 0.4 * e * k), alpha: 1, kind: GLOW_KIND.Glow });
        ctx.glow.emit({ x: pose.x, y: pose.y, z: 0.05, size: (0.42 + 0.26 * (1 - pulse.strength)) / 0.8, color: scaled(L.color, 0.22 * e * k), alpha: 1, kind: GLOW_KIND.Ring, seed: 0.2 });
      }
    },
    // A new round takes the same (client/round-clean.ts).
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      clear();
    },
  };
}

/** How many motes a blow that took `taken` points sends (its look's count: so many for every ten, within its bounds). */
export const motesFor = (L: LeechLook, taken: number): number => Math.min(L.most, Math.max(L.least, Math.round((taken / 10) * L.per10)));
