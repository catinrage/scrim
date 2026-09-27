/**
 * Keyframe helpers for the rig's hand-animated actions (reloads, switches,
 * the knife, throws). Times are seconds (or fractions) along the action;
 * between two keys the value eases in and out.
 */
import { easeInOutSine } from "../../core/math";
import type { WPoint } from "./holds";

export type NumKeys = readonly (readonly [number, number])[];

/** Find the keys around t: the index of the key at or before t and the eased fraction to the next. */
function around<T>(t: number, keys: readonly (readonly [number, T])[]): { i: number; k: number } {
  const n = keys.length;
  if (n === 0 || t <= keys[0]![0]) return { i: 0, k: 0 };
  for (let i = 0; i < n - 1; i++) {
    const t0 = keys[i]![0];
    const t1 = keys[i + 1]![0];
    if (t < t1) return { i, k: t1 > t0 ? easeInOutSine((t - t0) / (t1 - t0)) : 1 };
  }
  return { i: n - 1, k: 0 };
}

/** A number keyed over time. */
export function keyNum(t: number, keys: NumKeys): number {
  if (keys.length === 0) return 0;
  const { i, k } = around(t, keys);
  const a = keys[i]![1];
  const b = keys[Math.min(i + 1, keys.length - 1)]![1];
  return a + (b - a) * k;
}

/** Which frame a hand key is given in: on the weapon (moves with it) or on the body (aim frame). */
export type HandFrame = "gun" | "body";

export interface HandRef {
  readonly frame: HandFrame;
  readonly p: WPoint;
}

export const onGun = (x: number, y: number, z: number): HandRef => ({ frame: "gun", p: { x, y, z } });
export const onBody = (forward: number, right: number, up: number): HandRef => ({ frame: "body", p: { x: forward, y: right, z: up } });

/** Two hand positions and how far between them (the rig resolves both to world space and mixes). */
export interface HandBlend {
  readonly a: HandRef;
  readonly b: HandRef;
  readonly k: number;
}

export type HandKeys = readonly (readonly [number, HandRef])[];

export function keyHand(t: number, keys: HandKeys): HandBlend | null {
  if (keys.length === 0) return null;
  const { i, k } = around(t, keys);
  return { a: keys[i]![1], b: keys[Math.min(i + 1, keys.length - 1)]![1], k };
}

/** A step value: the last key at or before t (no easing: which magazine is where). */
export function keyStep(t: number, keys: NumKeys): number {
  let v = keys[0]?.[1] ?? 0;
  for (const [kt, kv] of keys) if (t >= kt) v = kv;
  return v;
}
