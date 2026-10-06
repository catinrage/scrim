/**
 * A rewind as it is seen (a `warp` whose item's look is the `rewind` style: `WarpLook`; the sim's rewind is
 * sim/items/worn-use.ts) — no seam in the air: the soldier is gone from where it stood and stands again where it was.
 *
 * - **Where it left**: the sand it was — a handful of bright grains hanging a moment, then falling; a glow going out.
 * - **The way it came** (the event's `path`): the soldier's ghosts along it (client/rig/ghosts.ts, the soldier
 *   system's), a thread of light through them that is drawn back to where it stands now as they fade, and motes
 *   running back along it.
 * - **Where it stands again**: rings closing on it over the ground and the picture drawn in with them (time folding
 *   back, where a jump bursts out), its warm light, sand rising off the floor round it into the body.
 * - **For whoever went back** (`dissolve`): what it saw before lingers over what it sees now, and fades — the
 *   afterimage pass (render/renderer.ts keeps a frame, the composite mixes it back: what freezes a flashbang's
 *   flash). The frame wanted is the one *before* the jump, which is over by the time anyone hears of it; so while
 *   the local player carries something charged that can take it back, every frame is kept (one copy of the picture a
 *   frame, for that player only), the frame it jumps on is not, and that last one kept is what fades. A flashbang's
 *   frozen frame has the pass first: nothing is kept while the player is blinded.
 *
 * An enemy's effects the local eye cannot see are not drawn (the rule the other effects keep); the light and the
 * ripple spill. Cosmetic: its own RNG, nothing here is the sim's.
 */
import type { RGB } from "../../../core/math";
import { Rng } from "../../../core/rng";
import { ITEMS } from "../../../sim/content";
import { blindness } from "../../../sim/damage/status";
import type { SimEventMap } from "../../../sim/events";
import { useReady } from "../../../sim/items/worn-use";
import type { DrawLists } from "../../frame-builder";
import { lookOf, type WarpLook } from "../../looks";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { raiseFlash } from "../../post";
import { seenByEye } from "../../renderers/fog";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { budgeted, TIER, TimedLights } from "../effects-core";
import { ClosingRings } from "./closing-rings";
import { scaled, top } from "./warp-fx";
import { ownSoldier } from "../../../sim/view";

const TAU = Math.PI * 2;
/** The height of a body's middle (m): where its light and its glow are. */
const BODY_Z = 1.0;
/** How much of what was seen before shows over what is seen now as the dissolve begins (0..1). */
export const DISSOLVE = 0.55;
/** How much of its colour washes over the view of whoever went back, at its peak (0..1). */
const WASH = 0.06;
/** Grains hanging and falling where it left. */
const GRAINS = 16;
/** The most stretches the thread along the way is drawn in. */
const THREAD_STRETCHES = 14;
/** How long the thread takes to be drawn back when the look has no ghosts to time it by (s). */
const THREAD_TIME = 0.5;

interface Wash {
  color: RGB;
  age: number;
  life: number;
}

/** The way it came as a thread of light: points from where it left (first) to where it stands, each seen or not. */
interface Thread {
  pts: number[];
  seen: boolean[];
  look: WarpLook;
  age: number;
  life: number;
}

export function rewindSystem(): ClientSystem {
  const rng = new Rng(0x5a9d_61a5);
  const lights = new TimedLights();
  const closing = new ClosingRings();
  const washes: Wash[] = [];
  const threads: Thread[] = [];
  /** What was seen before, fading over what is seen now (the local player's own rewind); null: none. */
  let dissolve: { age: number; life: number } | null = null;
  const offs: (() => void)[] = [];
  let dark = 0;

  /** How bright a glow shows now: fuller by night, held back against the sun. */
  const glowScale = (): number => 0.45 + 0.55 * dark;
  /** The same for what must read by day too (the rings, the motes): held back less. */
  const boldScale = (): number => 0.75 + 0.25 * dark;

  /** Where it left: the sand it was, hanging a moment and falling. */
  function spill(ctx: ClientContext, L: WarpLook, x: number, y: number): void {
    const ground = ctx.sim.map.groundAt(x, y);
    const k = glowScale();
    ctx.glow.spawn({ x, y, z: ground + BODY_Z, life: 0.25, size: 0.8, sizeEnd: 0.1, color: scaled(L.color, 0.4 * k), kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.2 });
    const n = budgeted(ctx.glow, GRAINS, TIER.Cosmetic);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(0.2, 1.0);
      const life = rng.range(0.35, 0.7);
      ctx.glow.spawn({ x: x + rng.range(-0.2, 0.2), y: y + rng.range(-0.2, 0.2), z: ground + rng.range(0.4, 1.6), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.2, 0.6), gravity: 7, drag: 1.5, life, size: rng.range(0.014, 0.028), color: scaled(L.color, k * rng.range(0.6, 1.1)), kind: GLOW_KIND.Spark, stretch: 0.03, walls: true, fadeIn: 1e-3, fadeOut: life * 0.5 });
    }
  }

  /** The way it came: motes running back along it, toward where it stands now. */
  function stream(ctx: ClientContext, L: WarpLook, e: SimEventMap["warp"], team: number, local: boolean): void {
    // The way, oldest first (where it stands now), to where it left; and how far along each point is.
    const pts = [...(e.path ?? []), e.x, e.y];
    const n = pts.length >> 1;
    const far: number[] = [0];
    for (let i = 1; i < n; i++) far.push(far[i - 1]! + Math.hypot(pts[i * 2]! - pts[i * 2 - 2]!, pts[i * 2 + 1]! - pts[i * 2 - 1]!));
    const total = far[n - 1]!;
    if (total < 0.5) return;
    // The thread through it: the way in a few even stretches, from where it left to where it stands.
    const G = L.ghosts;
    const thread: Thread = { pts: [], seen: [], look: L, age: 0, life: G ? G.sweep + G.fade * 0.5 : THREAD_TIME };
    for (let i = 0, at = n - 1; i <= THREAD_STRETCHES; i++) {
      const d = total * (1 - i / THREAD_STRETCHES);
      while (at > 1 && far[at - 1]! > d) at--;
      const len = far[at]! - far[at - 1]!;
      const t = len > 1e-6 ? (d - far[at - 1]!) / len : 0;
      const x = pts[at * 2 - 2]! + (pts[at * 2]! - pts[at * 2 - 2]!) * t;
      const y = pts[at * 2 - 1]! + (pts[at * 2 + 1]! - pts[at * 2 - 1]!) * t;
      thread.pts.push(x, y);
      thread.seen.push(local || seenByEye(ctx, e.soldierId, team, x, y, BODY_Z));
    }
    threads.push(thread);
    const count = budgeted(ctx.glow, L.motes, TIER.Cosmetic);
    const k = boldScale();
    let seg = 1;
    for (let i = 0; i < count; i++) {
      const d = ((i + rng.range(0, 1)) / count) * total;
      while (seg < n - 1 && far[seg]! < d) seg++;
      const len = far[seg]! - far[seg - 1]!;
      if (len < 1e-6) continue;
      const t = (d - far[seg - 1]!) / len;
      const ux = (pts[seg * 2 - 2]! - pts[seg * 2]!) / len;
      const uy = (pts[seg * 2 - 1]! - pts[seg * 2 + 1]!) / len;
      const x = pts[seg * 2 - 2]! - ux * len * t + rng.range(-0.18, 0.18);
      const y = pts[seg * 2 - 1]! - uy * len * t + rng.range(-0.18, 0.18);
      if (!local && !seenByEye(ctx, e.soldierId, team, x, y, BODY_Z)) continue;
      const life = rng.range(0.22, 0.42);
      const v = rng.range(3, 7);
      ctx.glow.spawn({ x, y, z: ctx.sim.map.groundAt(x, y) + rng.range(0.25, 1.5), vx: ux * v, vy: uy * v, life, size: rng.range(0.03, 0.055), sizeEnd: 0.012, color: scaled(L.color, k * rng.range(0.6, 1.1)), kind: GLOW_KIND.Spark, stretch: 0.08, fadeIn: life * 0.2, fadeOut: life * 0.5 });
    }
  }

  /** Where it stands again: the rings closing on it, its light, the sand rising into it. */
  function land(ctx: ClientContext, L: WarpLook, e: SimEventMap["warp"], shown: boolean, local: boolean): void {
    const x = e.x2;
    const y = e.y2;
    const ground = ctx.sim.map.groundAt(x, y);
    lights.add({ x, y, z: ground + BODY_Z, color: L.light, radius: L.reach, shadows: true, priority: 4, life: L.time, hold: 0.2 });
    closing.add(x, y, L.ring, L.warp, L.close);
    if (local) {
      washes.push({ color: scaled(L.color, 1 / top(L.color)), age: 0, life: 0.25 });
      ctx.camera.shake(0.06);
      if (L.dissolve) dissolve = { age: 0, life: L.dissolve };
    }
    if (!shown) return;
    const k = boldScale();
    // Two rings over the ground, one behind the other, closing on it (by day a little under a glow's night share:
    // at a glow's day share they were a pale arc, at the motes' they hid the floor).
    const ring = 0.42 + 0.18 * dark;
    ctx.glow.spawn({ x, y, z: ground + 0.05, life: L.close, size: L.ring, sizeEnd: 0.25, color: scaled(L.color, ring), kind: GLOW_KIND.Ring, fadeIn: L.close * 0.25, fadeOut: 0.06 });
    ctx.glow.spawn({ x, y, z: ground + 0.05, life: L.close * 1.5, size: L.ring * 1.4, sizeEnd: 0.25, color: scaled(L.color, ring * 0.62), kind: GLOW_KIND.Ring, fadeIn: L.close * 0.5, fadeOut: 0.08 });
    ctx.glow.spawn({ x, y, z: ground + BODY_Z, life: 0.3, size: 1.0, sizeEnd: 0.3, color: scaled(L.color, 0.45 * glowScale()), kind: GLOW_KIND.Glow, fadeIn: 0.12, fadeOut: 0.12 });
    // Sand rising off the floor round it, drawn in to the body.
    const n = budgeted(ctx.glow, L.sparks, TIER.Normal);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, TAU);
      const r = rng.range(0.35, 1.2);
      const life = rng.range(0.3, 0.6);
      const v = (r / life) * 0.8;
      ctx.glow.spawn({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, z: ground + rng.range(0.02, 0.2), vx: -Math.cos(a) * v, vy: -Math.sin(a) * v, vz: rng.range(1.2, 2.8), drag: 0.8, life, size: rng.range(0.02, 0.04), color: scaled(i % 3 === 0 ? L.core : L.color, k * rng.range(0.7, 1.2)), kind: GLOW_KIND.Spark, stretch: 0.04, fadeIn: life * 0.25, fadeOut: life * 0.4 });
    }
  }

  /**
   * A thread this frame: what is left of it — its far end drawn back toward the soldier as it ages — as a hot line
   * over the scene (it holds its colour by day) in its glow, thinner toward the far end.
   */
  function drawThread(ctx: ClientContext, th: Thread): void {
    const t = th.age / th.life;
    const fade = 1 - t * t;
    const k = glowScale();
    const L = th.look;
    const last = th.seen.length - 1;
    for (let i = 0; i < last; i++) {
      // Stretch i runs from point i (farther) to point i + 1 (nearer the soldier); what lies beyond `t` is gone.
      const u0 = Math.max(i / last, t);
      const u1 = (i + 1) / last;
      if (u1 <= u0 || !th.seen[i] || !th.seen[i + 1]) continue;
      const ax = th.pts[i * 2]!;
      const ay = th.pts[i * 2 + 1]!;
      const bx = th.pts[i * 2 + 2]!;
      const by = th.pts[i * 2 + 3]!;
      const whole = Math.hypot(bx - ax, by - ay);
      if (whole < 1e-4) continue;
      const len = whole * ((u1 - u0) * last);
      const ux = (bx - ax) / whole;
      const uy = (by - ay) / whole;
      const z = ctx.sim.map.groundAt(bx, by) + BODY_Z;
      ctx.lit.emit({ x: bx, y: by, z, size: 0.014 + 0.016 * u1, color: L.core, alpha: fade, kind: LIT_KIND.Beam, dirX: ux, dirY: uy, stretch: len, seed: 0.37 });
      ctx.glow.emit({ x: bx, y: by, z, size: 0.13, color: L.color, alpha: 0.55 * fade * k, kind: GLOW_KIND.Beam, dirX: ux, dirY: uy, stretch: len, seed: 0.37 });
    }
  }

  /** Does the local player carry something charged whose jump dissolves? (Then each frame is kept for it.) */
  function armed(ctx: ClientContext): boolean {
    const me = ownSoldier(ctx.sim, ctx.localId);
    if (!me?.alive || blindness(me) > 0.01) return false;
    for (const it of me.items) {
      if (!lookOf(it.def)?.warp?.dissolve) continue;
      const def = ITEMS.get(it.def);
      if (!def.worn?.use || useReady(it, def)) return true;
    }
    return false;
  }

  function clear(): void {
    lights.clear();
    closing.clear();
    washes.length = 0;
    threads.length = 0;
    dissolve = null;
  }

  return {
    name: "rewind",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("warp", (e) => {
          const L = lookOf(e.item)?.warp;
          if (!L || L.style !== "rewind") return;
          const team = ctx.sim.soldier(e.soldierId)?.team ?? -1;
          const local = e.soldierId === ctx.localId;
          if (local || seenByEye(ctx, e.soldierId, team, e.x, e.y, BODY_Z)) spill(ctx, L, e.x, e.y);
          stream(ctx, L, e, team, local);
          land(ctx, L, e, local || seenByEye(ctx, e.soldierId, team, e.x2, e.y2, BODY_Z), local);
        }),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      dark = darkness(ctx.settings.timeOfDay);
      lights.update(frame.dt);
      closing.update(frame.dt);
      for (const list of [washes, threads] as { age: number; life: number }[][]) {
        for (let i = list.length - 1; i >= 0; i--) {
          const o = list[i]!;
          o.age += frame.dt;
          if (o.age >= o.life) list.splice(i, 1);
        }
      }
      if (dissolve && (dissolve.age += frame.dt) >= dissolve.life) dissolve = null;
    },
    draw(ctx: ClientContext, _frame: FrameInfo, out: DrawLists) {
      lights.draw(out.lights);
      closing.draw(out.shocks);
      for (const th of threads) drawThread(ctx, th);
      for (const w of washes) {
        const t = w.age / w.life;
        raiseFlash(out.post, w.color[0], w.color[1], w.color[2], WASH * (1 - t) * (1 - t));
      }
      // What was seen before, fading; else — something charged that could take the player back — this frame kept.
      if (dissolve) out.post.afterimage = Math.max(out.post.afterimage, DISSOLVE * Math.pow(1 - dissolve.age / dissolve.life, 1.5));
      else if (armed(ctx)) out.post.captureAfterimage = true;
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
