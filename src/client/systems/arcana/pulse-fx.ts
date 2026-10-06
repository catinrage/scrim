/**
 * A wave seen (sound made visible: an item whose look has `sonic.pulse`, on the sim's `pulse` and `echo` — a bell
 * rung, sim/pulse.ts):
 *
 * - **The front**: a ring of light running out over the world at the wave's own speed to its reach — the event's
 *   numbers —, drawn afresh each frame in short pieces, each at the height of what is under it: on the floor in the
 *   open, on top of a wall or a crate where it crosses one. Seen from above the ring bends over the walls it goes
 *   through, as a wave of sound would lie over them. Fainter rings follow in its wake.
 * - **Round it**: the picture bends a little along the front (the shock pass), light where it left, motes thrown
 *   off what rang.
 * - **Echoes**: where the front found an enemy — its maker's side's to see (the pings' rule), over the fog of war: a
 *   point of light at a body's height and rings going out from it one after another (sound fronts, as the sound
 *   pings are) while its mark holds.
 *
 * Whose eyes: the maker's side sees the whole of the wave, wherever it goes — it is their sense. Anyone else sees
 * of it what its eye sees: the pieces in its sight, no more (the toll's own ring, the HUD's, tells it where it was
 * rung). Cosmetic: its own RNG, nothing here is the sim's; no item is named.
 */
import { Rng } from "../../../core/rng";
import type { ShockView } from "../../../render/frame";
import type { SimEventMap } from "../../../sim/events";
import { pingSeenBy } from "../../../sim/pings";
import type { DrawLists, LightInput } from "../../frame-builder";
import { lookOf, type EchoLook, type PulseLook } from "../../looks";
import { GLOW_KIND } from "../../particles";
import { seenByEye } from "../../renderers/fog";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { budgeted, TIER } from "../effects-core";
import { FRONT_AT } from "../hud-pings";
import { ownSoldier } from "../../../sim/view";

/** The front as it is drawn. */
export const WAVE = {
  /** m over the floor (and over what stands on it) its line is drawn at. */
  z: 0.07,
  /** s it takes to come up to its brightness as it leaves, and the share of its reach over which it thins away. */
  rise: 0.06,
  thin: 0.35,
  /** Its pieces: about this long (m), no more than this many round a ring (its wakes: this share of them). */
  piece: 0.4,
  pieces: 150,
  wake: 0.6,
  /** How bright its light is by full day, of what it is at night (an additive glow washes out on sunlit sand). */
  day: 0.62,
  /** The light where it left: how long it lasts (s). */
  light: 0.45,
  /** How wide the bend in the picture is (m). */
  bend: 0.7,
} as const;

interface Wave {
  x: number;
  y: number;
  z: number;
  speed: number;
  reach: number;
  age: number;
  look: PulseLook;
  /** The local player is of its maker's side: it sees all of it. */
  mine: boolean;
  owner: number;
  team: number;
  shock: ShockView;
  light: LightInput & { color: [number, number, number] };
}

interface Echo {
  x: number;
  y: number;
  age: number;
  hold: number;
  /** s until its next ring. */
  next: number;
  look: EchoLook;
}

const TAU = Math.PI * 2;
/** The height an echo's point hangs at (m): a body's middle. */
const BODY_Z = 1;

export function pulseFxSystem(): ClientSystem {
  const rng = new Rng(0xec_40_be_11);
  const waves: Wave[] = [];
  const echoes: Echo[] = [];
  const offs: (() => void)[] = [];
  let dark = 0;

  /** How bright a glow is drawn now (less by day: it washes out on sunlit sand). */
  const lift = (): number => WAVE.day + (1 - WAVE.day) * dark;

  /** Is what soldier `by` (of `team`) made the local player's side's to see whole? No local player: everyone's. */
  const onSide = (ctx: ClientContext, by: number, team: number): boolean => {
    const me = ownSoldier(ctx.sim, ctx.localId);
    return !me || pingSeenBy(ctx.sim.state, me, { by, team });
  };

  function onPulse(ctx: ClientContext, e: SimEventMap["pulse"]): void {
    const look = lookOf(e.item)?.sonic?.pulse;
    if (!look) return;
    const team = ctx.sim.soldier(e.soldierId)?.team ?? -1;
    const mine = onSide(ctx, e.soldierId, team);
    waves.push({
      x: e.x,
      y: e.y,
      z: e.z,
      speed: e.speed,
      reach: e.reach,
      age: 0,
      look,
      mine,
      owner: e.soldierId,
      team,
      shock: { x: e.x, y: e.y, radius: 0, width: WAVE.bend, strength: 0, kind: 0 },
      light: { x: e.x, y: e.y, z: e.z, color: [0, 0, 0], radius: look.reach, shadows: false, priority: 2 },
    });
    if (!seenByEye(ctx, e.soldierId, team, e.x, e.y, e.z)) return;
    // Motes thrown off what rang: a ring of sparks leaving level, slowing as they go.
    const n = budgeted(ctx.glow, look.motes, TIER.Cosmetic);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rng.range(-0.1, 0.1);
      const v = rng.range(2.2, 4.4);
      const life = rng.range(0.3, 0.6);
      ctx.glow.spawn({ x: e.x + Math.cos(a) * 0.25, y: e.y + Math.sin(a) * 0.25, z: e.z + rng.range(-0.1, 0.15), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.2, 0.9), life, size: rng.range(0.016, 0.03), color: look.crest, kind: GLOW_KIND.Spark, stretch: 0.05, drag: 3.2, fadeIn: 1e-3, fadeOut: life * 0.6 });
    }
  }

  function onEcho(ctx: ClientContext, e: SimEventMap["echo"]): void {
    const look = lookOf(e.item)?.sonic?.pulse?.echo;
    if (!look || !onSide(ctx, e.soldierId, e.team)) return;
    echoes.push({ x: e.x, y: e.y, age: 0, hold: e.hold, next: 0, look });
  }

  /** One ring out from an echo, `k` of its full brightness. */
  function ring(ctx: ClientContext, o: Echo, k: number): void {
    const L = o.look;
    const b = k * lift();
    ctx.glow.spawn({ x: o.x, y: o.y, z: WAVE.z, life: L.life, size: 0.12, sizeEnd: L.ring / FRONT_AT, color: [L.color[0] * b, L.color[1] * b, L.color[2] * b], kind: GLOW_KIND.Front, stretch: 0.05, fadeIn: 0.03, fadeOut: L.life * 0.75 });
  }

  /** The height of what stands at (x, y): a wall's or a crate's top; 0 on open floor (under a roof too: it shows what is under it); -1 off the map. */
  const topAt = (ctx: ClientContext, x: number, y: number): number => {
    const map = ctx.sim.map;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    return map.inBounds(tx, ty) ? map.heightAt(tx, ty) : -1;
  };

  /**
   * One ring of wave `w` at radius `r`, `k` bright, in at most `most` pieces `width` half wide: each piece at the
   * height of what is under it, brighter on top of something (its crest) — all of them for its maker's side, the ones
   * in sight for anyone else.
   */
  function ringOf(ctx: ClientContext, w: Wave, r: number, k: number, most: number, width: number, seed: number): void {
    const L = w.look;
    const n = Math.max(16, Math.min(most, Math.round((TAU * r) / WAVE.piece)));
    const piece = (TAU * r) / n;
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * TAU;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const px = w.x + c * r;
      const py = w.y + s * r;
      const top = topAt(ctx, px, py);
      if (top < 0 || (!w.mine && !ctx.visibility.canSee(px, py, top + WAVE.z))) continue;
      // Its head at the piece's far end, the piece laid back along the ring (a little over its length: the pieces join).
      ctx.glow.emit({ x: px - s * piece * 0.5, y: py + c * piece * 0.5, z: top + WAVE.z, size: width, color: top > 0 ? L.crest : L.color, alpha: k, kind: GLOW_KIND.Beam, dirX: -s, dirY: c, stretch: piece * 1.04, seed: (seed + i * 0.618) % 1 });
    }
  }

  /** What a restart, or a new round, takes (client/round-clean.ts): the waves, the echoes. */
  const clear = (): void => {
    waves.length = 0;
    echoes.length = 0;
  };
  return {
    name: "pulse-fx",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("pulse", (e) => onPulse(ctx, e)),
        ev.on("echo", (e) => onEcho(ctx, e)),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      dark = darkness(ctx.settings.timeOfDay);
      for (let i = waves.length - 1; i >= 0; i--) {
        const w = waves[i]!;
        w.age += frame.dt;
        if (w.age * w.speed >= w.reach) waves.splice(i, 1);
      }
      for (let i = echoes.length - 1; i >= 0; i--) {
        const o = echoes[i]!;
        o.next -= frame.dt;
        // (None as its mark runs out: a ring would outlast it.)
        if (o.next <= 0 && o.age <= o.hold - o.look.every * 0.5) {
          ring(ctx, o, 1 - 0.6 * (o.age / o.hold));
          o.next += o.look.every;
        }
        o.age += frame.dt;
        if (o.age >= o.hold) echoes.splice(i, 1);
      }
    },
    draw(ctx: ClientContext, _frame: FrameInfo, out: DrawLists) {
      for (const w of waves) {
        const L = w.look;
        const r = Math.min(w.reach, w.speed * w.age);
        const t = r / w.reach;
        // Up as it leaves; thinning away over the last of its reach.
        const k = Math.min(1, w.age / WAVE.rise) * Math.min(1, (1 - t) / WAVE.thin);
        if (k <= 0) continue;
        const b = k * lift();
        ringOf(ctx, w, r, b, WAVE.pieces, L.ridge, 0);
        // The rings in its wake, each fainter and thinner.
        let fade = L.fade;
        for (let i = 1; i <= L.wake; i++) {
          const ri = r - i * L.gap;
          if (ri <= 0.4) break;
          ringOf(ctx, w, ri, b * fade, Math.round(WAVE.pieces * WAVE.wake), L.ridge * 0.8, i * 0.37);
          fade *= L.fade;
        }
        // The picture bent along it, less as it spreads (its maker's side's: the whole ring is theirs to see).
        if (w.mine) {
          w.shock.radius = r;
          w.shock.strength = L.warp * k * (1 - 0.6 * t);
          out.shocks.push(w.shock);
        }
        // Light where it left, for a moment.
        if (w.age < WAVE.light && seenByEye(ctx, w.owner, w.team, w.x, w.y, w.z)) {
          const f = 1 - w.age / WAVE.light;
          w.light.color[0] = L.light[0] * f * f;
          w.light.color[1] = L.light[1] * f * f;
          w.light.color[2] = L.light[2] * f * f;
          out.lights.add(w.light);
        }
      }
      for (const o of echoes) {
        const L = o.look;
        const f = 1 - o.age / o.hold;
        // A point at a body's height, breathing; brightest as it is found.
        const b = lift() * (0.35 + 0.65 * f) * (0.85 + 0.15 * Math.sin(o.age * 14));
        ctx.glow.emit({ x: o.x, y: o.y, z: BODY_Z, size: L.point * (1 + 0.6 * Math.max(0, 1 - o.age * 5)), color: L.color, alpha: b, kind: GLOW_KIND.Glow });
        ctx.glow.emit({ x: o.x, y: o.y, z: WAVE.z, size: L.point * 2.6, color: L.color, alpha: b * 0.7, kind: GLOW_KIND.Ring, seed: 0.5 });
      }
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      waves.length = 0;
      echoes.length = 0;
    },
  };
}
