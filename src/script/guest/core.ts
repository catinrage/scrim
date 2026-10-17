/**
 * Time, dice, maths and the log: the determinism contract as an API. A script has no clock, no `Math.random`, no
 * timers of the host's: it has the match's own time, dice of its own (a stream of the match's that nothing else
 * draws from — the same draws in a replay), and maths that give the same bits on every machine.
 */
import * as smath from "../../core/smath";
import { N } from "./_natives";

/** This API's version (semver): a script written for 1.x runs on any 1.y with y ≥ x. */
export { API_VERSION } from "./version";

/** Ticks a second: the match is stepped at this rate, always. */
export const TICK_RATE = 64;

/** The tick under way (the match's clock: it never goes back, but a restart starts it again). */
export function tick(): number {
  return N.tick();
}

/** Seconds of the match (tick / TICK_RATE). */
export function seconds(): number {
  return N.time();
}

/** The script's id (its file's name, without its extension). */
export function scriptId(): string {
  return N.id();
}

/** The script's own dice: a stream of the match's (seeded by it and the script's id), replayed exactly. */
export interface Dice {
  /** A number in [0, 1). */
  random(): number;
  /** A number in [min, max). */
  range(min: number, max: number): number;
  /** A whole number from `min` to `max`, both included. */
  int(min: number, max: number): number;
  /** True with probability `p`. */
  chance(p: number): boolean;
  /** One of `list` (undefined for an empty one). */
  pick<T>(list: readonly T[]): T | undefined;
  /** A shuffled copy of `list`. */
  shuffle<T>(list: readonly T[]): T[];
}

export const dice: Dice = Object.freeze({
  random: () => N.rand(),
  range: (min: number, max: number) => min + (max - min) * N.rand(),
  int: (min: number, max: number) => Math.min(max, Math.floor(min + (max - min + 1) * N.rand())),
  chance: (p: number) => N.rand() < p,
  pick<T>(list: readonly T[]): T | undefined {
    return list.length === 0 ? undefined : list[Math.min(list.length - 1, Math.floor(N.rand() * list.length))];
  },
  shuffle<T>(list: readonly T[]): T[] {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.min(i, Math.floor(N.rand() * (i + 1)));
      const t = out[i]!;
      out[i] = out[j]!;
      out[j] = t;
    }
    return out;
  },
});

/**
 * The match's maths (the sim's own `smath`): the same bits in every engine. `Math.sqrt`, `Math.abs`, `Math.floor`
 * and the like are exact everywhere and may be used as they are; the transcendental `Math.*` are not — use these.
 */
export interface ScrimMath {
  sin(x: number): number;
  cos(x: number): number;
  tan(x: number): number;
  asin(x: number): number;
  acos(x: number): number;
  atan(x: number): number;
  atan2(y: number, x: number): number;
  exp(x: number): number;
  log(x: number): number;
  pow(x: number, y: number): number;
  cbrt(x: number): number;
  hypot(x: number, y: number): number;
  hypot3(x: number, y: number, z: number): number;
}

export const math: ScrimMath = Object.freeze({
  sin: smath.sin,
  cos: smath.cos,
  tan: smath.tan,
  asin: smath.asin,
  acos: smath.acos,
  atan: smath.atan,
  atan2: smath.atan2,
  exp: smath.exp,
  log: smath.log,
  pow: smath.pow,
  cbrt: smath.cbrt,
  hypot: smath.hypot,
  hypot3: smath.hypot3,
});

/** Words for the server's log (and its operator's console), with the script's name. `console`'s `log` says the same. */
export function log(...words: unknown[]): void {
  N.log("info", words.map(text).join(" "));
}

/** Words for the server's log as a warning. */
export function warn(...words: unknown[]): void {
  N.log("warn", words.map(text).join(" "));
}

function text(w: unknown): string {
  if (typeof w === "string") return w;
  try {
    return JSON.stringify(w) ?? String(w);
  } catch {
    return String(w);
  }
}
