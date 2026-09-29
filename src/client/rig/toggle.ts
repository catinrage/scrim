/**
 * The hands working an item's mechanics (Phase 3): a toggle's channel as its
 * look's style says (`ItemLook.toggle`) — the off hand turning a suppressor
 * off the muzzle and stowing it, or fetching it and screwing it on (the model
 * shows the can go or come as the hand takes it off or brings it: `shownMode`)
 * — and a revolver's hammer drawn back while its charge builds (the model's
 * hammer rides the action channel back).
 */
import { clamp01 } from "../../core/math";
import { ITEMS } from "../../sim/content";
import type { ItemId } from "../../sim/items/types";
import type { ItemLook } from "../looks";
import { anchorsOf } from "../looks";
import type { ActionLayer } from "./reloads";
import { NO_OFFSET } from "./reloads";
import { MAG_STATE } from "./body";
import { keyHand, keyNum, onBody, onGun, type HandKeys } from "./keys";

/** A toggle under way: when it began (sim time), how long it takes, the item, and the mode it began in. */
export interface ToggleAction {
  readonly at: number;
  readonly dur: number;
  readonly item: ItemId;
  readonly mode: number;
}

/** Where a can is stowed (the aim frame: a pouch on the left hip). */
const POUCH = onBody(0.1, -0.17, 1.0);
/** Share of the toggle at which the can comes off (taking it off) or goes on (putting it on). */
const OFF_AT = 0.72;
const ON_AT = 0.3;

/** Is the item's mode `mode` a silenced one (its tags: the can is on)? */
function silenced(item: ItemId, mode: number): boolean {
  return ITEMS.find(item)?.modes?.[mode]?.tags.includes("silenced") ?? false;
}

/** The mode the model shows during a toggle at fraction u: the can goes as the hand takes it, comes as it brings it. */
export function shownMode(a: ToggleAction, u: number, modes: number): number {
  const next = (a.mode + 1) % Math.max(1, modes);
  return u >= (silenced(a.item, a.mode) ? OFF_AT : ON_AT) ? next : a.mode;
}

/**
 * Where the fingers take a can (m along the barrel): its near end, the muzzle of the gun without it (the model of a
 * mode of its look whose muzzle comes short of the look's own: the USP-S's slide, the M4A1-S's thread); failing
 * one, just past a pistol's slide.
 */
function canEnd(look: ItemLook, muzzle: number): number {
  for (const m of look.modes ?? []) {
    const bare = m.model ? anchorsOf(m.model)?.muzzle : undefined;
    if (bare !== undefined && bare < muzzle - 0.02) return bare + 0.015;
  }
  return muzzle > 0.25 ? 0.2 : muzzle + 0.02;
}

/** The off hand screwing a can off (and stowing it) or fetching one and screwing it on, over fraction u of the toggle. */
export function suppressorLayer(look: ItemLook, a: ToggleAction, u: number): ActionLayer | null {
  const g = anchorsOf(look.model);
  if (!g) return null;
  const s = g.support ?? g.magWell;
  // The can's near end, where the fingers take it.
  const cx = canEnd(look, g.muzzle);
  const z = g.bore;
  const twist = (from: number, to: number): HandKeys => {
    const keys: [number, ReturnType<typeof onGun>][] = [];
    const n = 6;
    for (let i = 0; i <= n; i++) keys.push([from + ((to - from) * i) / n, onGun(cx + (i % 2 ? 0.012 : 0), i % 2 ? 0.012 : -0.018, z + (i % 2 ? -0.012 : 0.01))]);
    return keys;
  };
  const off = silenced(a.item, a.mode);
  const left: HandKeys = off
    ? [[0, onGun(s.x, s.y, s.z)], [0.14, onGun(cx, -0.018, z + 0.01)], ...twist(0.16, OFF_AT - 0.04), [OFF_AT + 0.06, onGun(cx + 0.14, -0.05, z)], [0.88, POUCH], [1, onGun(s.x, s.y, s.z)]]
    : [[0, onGun(s.x, s.y, s.z)], [0.12, POUCH], [ON_AT - 0.04, onGun(cx + 0.14, -0.05, z)], [ON_AT + 0.02, onGun(cx, -0.018, z + 0.01)], ...twist(ON_AT + 0.04, 0.86), [1, onGun(s.x, s.y, s.z)]];
  // The muzzle comes in toward the off hand and a little up while it works.
  const tilt = (v: number): number =>
    keyNum(u, [
      [0, 0],
      [0.14, v],
      [0.86, v],
      [1, 0],
    ]);
  // The can in the off hand while it is carried (the model's held magazine stands in for it).
  const carried = off ? u > OFF_AT && u < 0.88 : u > 0.12 && u < ON_AT;
  return {
    gun: { ...NO_OFFSET, forward: tilt(-0.06), right: tilt(-0.05), yaw: tilt(-0.45), pitch: tilt(0.12) },
    action: 0,
    mag: carried ? MAG_STATE.InHand : MAG_STATE.In,
    left: keyHand(u, left),
    right: null,
  };
}

/** A revolver's hammer, t s into its charge of `time` s: back by the share of it built (the action channel). */
export const hammerBack = (t: number, time: number): number => clamp01(t / Math.max(time, 1e-3));
