/**
 * A decoy awake (sound: an item whose look has `sonic.decoy`, on the sim's `decoy` events — a whisper stone,
 * sim/decoys/decoy.ts). All of it is its owner's side's to see (the pings' rule) — nobody else is told what a decoy
 * does, so to anyone else it is a thing lying on the floor (client/renderers/decoy.ts) and its sounds are sounds:
 *
 * - **As it begins**: motes of its light rising off it; one more every so often for as long as it goes on.
 * - **At every sound it makes**: a breath of light on it, a small ring off it, and a thread of its light thrown from
 *   it to where the sound seems to come from — where the HUD rings it, marked as false (client/systems/hud-pings.ts).
 * - **As it falls silent**: its light gone in a puff of dust.
 *
 * Cosmetic: its own RNG, nothing here is the sim's; no item is named.
 */
import { Rng } from "../../../core/rng";
import type { SimEventMap } from "../../../sim/events";
import { pingSeenBy } from "../../../sim/pings";
import { lookOf, type DecoyLook } from "../../looks";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { budgeted, TIER } from "../effects-core";
import { DUST } from "../effects-palette";
import { FRONT_AT } from "../hud-pings";
import { ownSoldier } from "../../../sim/view";

/** How it is drawn awake. */
export const AWAKE = {
  /** m over what it lies on its light sits. */
  z: 0.12,
  /** s its breath of light lasts after a sound. */
  breath: 0.35,
  /** The thread it throws to a sound: how fast it flies (m/s), how long it is (m) and how wide (m). */
  thread: { speed: 46, tail: 1.1, width: 0.016 },
  /** How bright its light is by full day, of what it is at night. */
  day: 0.6,
} as const;

interface Awake {
  x: number;
  y: number;
  z: number;
  look: DecoyLook;
  /** 1 as it speaks, falling to 0 over AWAKE.breath. */
  breath: number;
  /** Motes owed (they are let go one at a time). */
  motes: number;
}

const TAU = Math.PI * 2;

export function decoyFxSystem(): ClientSystem {
  const rng = new Rng(0x57_0e_e5);
  const awake = new Map<number, Awake>();
  const offs: (() => void)[] = [];
  let dark = 0;

  const lift = (): number => AWAKE.day + (1 - AWAKE.day) * dark;
  const lit = (L: DecoyLook, k: number): [number, number, number] => [L.color[0] * k, L.color[1] * k, L.color[2] * k];

  /** One mote of its light rising off decoy `d`. */
  function mote(ctx: ClientContext, d: Awake, burst: boolean): void {
    const a = rng.range(0, TAU);
    const r = rng.range(0.02, burst ? 0.22 : 0.1);
    const life = rng.range(0.7, 1.4);
    ctx.glow.spawn({ x: d.x + Math.cos(a) * r, y: d.y + Math.sin(a) * r, z: d.z + AWAKE.z, vx: Math.cos(a) * rng.range(0.05, burst ? 0.7 : 0.2), vy: Math.sin(a) * rng.range(0.05, burst ? 0.7 : 0.2), vz: rng.range(0.35, 1.1), life, size: rng.range(0.014, 0.028), sizeEnd: 0.006, color: lit(d.look, lift() * rng.range(0.6, 1.1)), kind: GLOW_KIND.Spark, stretch: 0.03, swirl: 2.4, drag: 0.8, fadeIn: life * 0.15, fadeOut: life * 0.6 });
  }

  function onDecoy(ctx: ClientContext, e: SimEventMap["decoy"]): void {
    const look = lookOf(e.item)?.sonic?.decoy;
    const me = ownSoldier(ctx.sim, ctx.localId);
    // Its owner's side's (no local player: everyone's).
    if (!look || (me && !pingSeenBy(ctx.sim.state, me, { by: e.ownerId, team: e.team }))) return;
    if (e.what === "start") {
      const d: Awake = { x: e.x, y: e.y, z: e.z, look, breath: 1, motes: 0 };
      awake.set(e.entityId, d);
      for (let n = budgeted(ctx.glow, look.motes, TIER.Cosmetic); n > 0; n--) mote(ctx, d, true);
      return;
    }
    const d = awake.get(e.entityId);
    if (!d) return;
    if (e.what === "sound") {
      d.breath = 1;
      const k = lift();
      // A small ring off it, and its voice thrown to where the sound seems to come from.
      ctx.glow.spawn({ x: d.x, y: d.y, z: d.z + 0.05, life: 0.4, size: 0.08, sizeEnd: look.ring / FRONT_AT, color: lit(look, 0.5 * k), kind: GLOW_KIND.Front, stretch: 0.03, fadeIn: 0.02, fadeOut: 0.3 });
      if (Math.hypot(e.x - d.x, e.y - d.y) > 0.3) ctx.glow.spawnTracer({ x0: d.x, y0: d.y, z0: d.z + AWAKE.z, x1: e.x, y1: e.y, z1: Math.max(0.15, e.z * 0.5), speed: AWAKE.thread.speed, tail: AWAKE.thread.tail, width: AWAKE.thread.width, color: lit(look, 0.8 * k) });
      return;
    }
    // Silent: its light gone in a puff of the floor's dust.
    awake.delete(e.entityId);
    const map = ctx.sim.map;
    const c = DUST[map.floorSurface(Math.floor(e.x), Math.floor(e.y))];
    for (let n = budgeted(ctx.lit, look.dust, TIER.Cosmetic); n > 0; n--) {
      const a = rng.range(0, TAU);
      const v = rng.range(0.2, 0.9);
      const life = rng.range(0.6, 1.2);
      ctx.lit.spawn({ x: e.x, y: e.y, z: e.z + 0.05, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.2, 0.7), life, size: rng.range(0.06, 0.1), sizeEnd: rng.range(0.22, 0.34), color: [c[0], c[1], c[2]], alpha: rng.range(0.25, 0.4), drag: 2.4, kind: LIT_KIND.Dust, fadeIn: 0.04, fadeOut: life * 0.7 });
    }
  }

  /** What a restart, or a new round, takes (client/round-clean.ts): the decoys awake. */
  const clear = (): void => {
    awake.clear();
  };
  return {
    name: "decoy-fx",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("decoy", (e) => onDecoy(ctx, e)),
        // One gone without its end being told (a removal by hand) is forgotten.
        ev.on("entityEnd", (e) => void awake.delete(e.entityId)),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      dark = darkness(ctx.settings.timeOfDay);
      for (const d of awake.values()) {
        d.breath = Math.max(0, d.breath - frame.dt / AWAKE.breath);
        d.motes += d.look.drift * frame.dt;
        for (let n = budgeted(ctx.glow, Math.floor(d.motes), TIER.Cosmetic); d.motes >= 1; d.motes--) if (n-- > 0) mote(ctx, d, false);
      }
    },
    draw(ctx: ClientContext) {
      for (const d of awake.values()) {
        // A faint light on it while it is awake; a breath of it as it speaks.
        const k = lift() * (0.22 + 0.78 * d.breath * d.breath);
        ctx.glow.emit({ x: d.x, y: d.y, z: d.z + AWAKE.z, size: d.look.glow * (0.7 + 0.5 * d.breath), color: d.look.color, alpha: k, kind: GLOW_KIND.Glow });
      }
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      awake.clear();
    },
  };
}
