/**
 * WORKS "light" (sim/build/types.ts `LightWork`): a lamp on a mast — the Floodlight Tower's.
 *
 * - **Its switch** (E, by a friend): on or off. Switched on — and whole, and with the power it needs — it warms up
 *   over its `warm` s (`lit` as it gets there); switched off, shot out or without power it dies down over its
 *   `cool` s (`dark`). A fresh one is switched on: it lights as it is finished.
 * - **Its head**: a blow that lands at or over `head.z0` strikes the lamp, not the mast — the head's own hit points;
 *   at none the lamp is out (`head`), and the mast stands dark until a wrench has mended it (`worn`, `mend`).
 * - **Its light** (`builtLamps`): while it is warm enough to show a body (LIT.from of full), a cone along the
 *   building's facing from its head, read by the dark rule (sim/dark-sight.ts) exactly as a map's floodlight is:
 *   anyone in its bright pool with a line to the lamp is lit, friend and foe alike. The client draws the same cone.
 */
import * as smath from "../../core/smath";
import { BUILDINGS } from "../content";
import type { SimContext, SimRead } from "../context";
import { makeNoise } from "../noise";
import { TICK_DT } from "../types";
import { BUILDING } from "./building";
import { say } from "./say";
import type { BuildingEntity, LightWork, WorkState } from "./types";
import { workOf, type WorkBehaviour } from "./works";
import { lampCone, type LampCone } from "../lamps/cone";

/** A lamp's state: its switch, how warm it is (0 dark .. 1 full), and what its head has left. */
export interface LightState extends WorkState {
  on: boolean;
  warm: number;
  hp: number;
}

export const LIT = {
  /** From this share of full warmth the lamp shows a body (the dark rule). */
  from: 0.5,
  /** The lamp hangs this far (m) out from the mast's middle along its facing: its lines start clear of the mast. */
  out: 0.32,
  /** How far its switch is heard (m). */
  click: 2.5,
} as const;

export const LIGHT: WorkBehaviour<LightWork, LightState> = {
  kind: "light",
  init: (work) => ({ on: true, warm: 0, hp: work.head.hp }),
  step(ctx, e, _def, work, st, powered) {
    const shining = st.on && st.hp > 0 && powered;
    const was = st.warm;
    st.warm = shining ? Math.min(1, st.warm + TICK_DT / work.warm) : Math.max(0, st.warm - TICK_DT / work.cool);
    if (was < 1 && st.warm >= 1) say(ctx, e, "lit");
    else if (was > 0 && st.warm <= 0) say(ctx, e, "dark");
  },
  // A lamp shot out has nothing to switch: it wants a wrench.
  usable: (_ctx, _s, _e, _def, _work, st) => (st.hp <= 0 ? null : st.on ? "switch-off" : "switch-on"),
  use(ctx, s, e, def, _work, st) {
    if (st.hp <= 0) return;
    st.on = !st.on;
    say(ctx, e, st.on ? "on" : "off", s.id);
    makeNoise(ctx, { x: e.x, y: e.y, z: 1, reach: LIT.click, by: s.id, source: def.id, sourceId: e.id });
  },
  struck(ctx, e, _def, work, st, info) {
    if (info.z < work.head.z0 || st.hp <= 0) return false;
    const dealt = Math.max(0, Math.min(st.hp, info.damage));
    st.hp -= dealt;
    ctx.emit("buildingHit", { entityId: e.id, def: e.def, attackerId: info.attackerId, source: info.source, damage: dealt, hpLeft: st.hp, x: info.x, y: info.y, z: info.z, angle: info.angle, damageType: info.type, head: true });
    if (st.hp <= 0) say(ctx, e, "head", info.attackerId);
    return true;
  },
  worn: (work, st) => work.head.hp - st.hp,
  mend(_ctx, _e, _def, work, st, points) {
    const took = Math.max(0, Math.min(points, work.head.hp - st.hp));
    st.hp += took;
    return took;
  },
  // Its cone along the building's facing, from where its head hangs, while it is warm enough to show a body.
  lamp(e, _def, work, st) {
    if (st.warm < LIT.from) return null;
    const cx = smath.cos(e.angle);
    const cy = smath.sin(e.angle);
    return { x: e.x + cx * LIT.out, y: e.y + cy * LIT.out, z: work.z, radius: work.radius, cone: lampCone(e.angle, work.pitch ?? 0, work.inner, work.outer), warm: st.warm };
  },
};

/** A built lamp as the dark rule reads it (sim/dark-sight.ts): where it hangs, how far it shines, its cone. */
export interface BuiltLamp {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  /** Its cone (its aim, pitch and angles: sim/lamps/cone.ts). */
  readonly cone: LampCone;
  /** How warm it is, LIT.from..1. */
  readonly warm: number;
}

const NO_LAMPS: readonly BuiltLamp[] = [];

/** Where building `e`'s lamp hangs: out from the mast along its facing, at the work's height. */
export function lampAt(e: Readonly<Pick<BuildingEntity, "x" | "y" | "angle">>, work: LightWork, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  out.x = e.x + smath.cos(e.angle) * LIT.out;
  out.y = e.y + smath.sin(e.angle) * LIT.out;
  out.z = work.z;
  return out;
}

/**
 * The lamps of the buildings that shine now (whole; a mast's lamp warm enough to show a body, a sentry's spotlight
 * on: each work's own `lamp`, WORKS), in id order: what the dark rule adds to the map's own lamps. None where nothing
 * is built (the one empty list: nothing made).
 */
export function builtLamps(ctx: SimRead): readonly BuiltLamp[] {
  const all = ctx.world.all(BUILDING);
  if (all.length === 0) return NO_LAMPS;
  let out: BuiltLamp[] | null = null;
  for (const e of all) {
    if (e.progress < 1) continue;
    const def = BUILDINGS.get(e.def);
    for (let i = 0; i < def.works.length; i++) {
      const work = def.works[i]!;
      const st = e.work[i];
      const lamp = st ? (workOf(work).lamp?.(e, def, work, st) ?? null) : null;
      if (lamp) (out ??= []).push(lamp);
    }
  }
  return out ?? NO_LAMPS;
}
