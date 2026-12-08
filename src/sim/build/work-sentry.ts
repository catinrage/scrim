/**
 * WORKS "sentry" (sim/build/sentry-types.ts `SentryWork`): a gun that thinks for itself — the Sentry Turret's, and
 * every sentry after it.
 *
 * - **Its gun** is a mount of its building (`mount`: sim/build/works.ts `mountsOf`; the record's `mounts`), fired
 *   through the hand code every gun fires through, by nobody's hands (sim/build/sentry-gun.ts).
 * - **Its brain** steps once the building stands whole (sim/build/sentry-brain.ts): sense, decide, lay the gun, pull
 *   the trigger — or nothing at all without the power it needs.
 * - **Its modules** (`fits`, `fit`: a wrench's work, sim/build/labour.ts "fit"): the next of its definition's list,
 *   in order. What each changes is its own parameter: the gun's item goes to a mode (a second barrel), the eye sees
 *   heat, a spotlight burns along the gun.
 * - **Its spotlight** (`lamp`): with one fitted, a cone along its gun from its muzzle, read by the dark rule
 *   (sim/dark-sight.ts) exactly as a mast's lamp is — whoever stands in it is lit, for both sides, so by night it
 *   sees what its beam is on, and so does everyone else.
 */
import * as smath from "../../core/smath";
import { pivotOf } from "../seats/mount";
import { newSentry, stepSentry, type SentryState } from "./sentry-brain";
import { releaseGun } from "./sentry-gun";
import type { SentryModule, SentryWork, SpotDef } from "./sentry-types";
import type { BuildingDef, BuildingEntity } from "./types";
import { mountIndexOf, type WorkBehaviour } from "./work-registry";
import type { Known } from "../known";
import { lampCone } from "../lamps/cone";

const at = { x: 0, y: 0 };

/** Which of its building's mounts sentry `work` of `def` fires. */
const gunOf = (def: BuildingDef, work: SentryWork): number => mountIndexOf(def, def.works.indexOf(work));

/** The sentry of building `e` (of definition `def`) whose gun is its mount `index`: the work and its state, or null. */
export function sentryOf(e: Readonly<Known<BuildingEntity>>, def: BuildingDef, index: number): { work: SentryWork; state: Readonly<SentryState> } | null {
  for (let i = 0; i < def.works.length; i++) {
    const work = def.works[i]!;
    if (work.kind === "sentry" && mountIndexOf(def, i) === index) return { work, state: e.work[i] as SentryState };
  }
  return null;
}

/** The modules fitted to a sentry so far (`mods` of them, in their order). */
export function fitted(work: SentryWork, mods: number): readonly SentryModule[] {
  return (work.modules ?? []).slice(0, Math.max(0, mods));
}

/** The spotlight a sentry carries (the last fitted that brings one), or null: none. */
export function spotOf(work: SentryWork, mods: number): SpotDef | null {
  const list = work.modules;
  if (!list) return null;
  for (let i = Math.min(mods, list.length) - 1; i >= 0; i--) if (list[i]!.spot) return list[i]!.spot!;
  return null;
}

export const SENTRY_WORK: WorkBehaviour<SentryWork, SentryState> = {
  kind: "sentry",
  // (Through a call: the brain's module may still be loading when this one is read — the kind's modules lead back here.)
  init: () => newSentry(),
  mount: (work) => work.mount,
  step(ctx, e, def, work, st, powered) {
    stepSentry(ctx, e, work, st, gunOf(def, work), powered);
  },
  fits(work, st) {
    const next = work.modules?.[st.mods];
    return next ? { name: next.name, time: next.time } : null;
  },
  fit(_ctx, e, def, work, st) {
    const next = work.modules?.[st.mods];
    if (!next) return;
    st.mods++;
    // A module that changes the gun: its item goes to that mode (a second barrel) from now on.
    const m = e.mounts[gunOf(def, work)];
    if (m && next.mode !== undefined) m.item.mode = next.mode;
  },
  lamp(e, def, work, st) {
    if (!st.live) return null;
    const spot = spotOf(work, st.mods);
    const m = e.mounts[gunOf(def, work)];
    if (!spot || !m) return null;
    const cx = smath.cos(m.yaw);
    const cy = smath.sin(m.yaw);
    pivotOf(e, work.mount, at);
    return { x: at.x + cx * work.mount.reach, y: at.y + cy * work.mount.reach, z: work.mount.at.z, radius: spot.radius, cone: lampCone(m.yaw, spot.pitch ?? 0, spot.inner, spot.outer), warm: 1 };
  },
  ended(ctx, e, def, work, st) {
    releaseGun(ctx, e, gunOf(def, work));
    st.live = false;
  },
};
