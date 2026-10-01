/**
 * How much of its light each of the map's lamps gives the eye now (the client's half of sim/lamps/lamps.ts). The sim
 * says whether a lamp burns — its switch on, its power not cut —; this eases what is seen: going out, its glow dies
 * in a moment (the pool is gone at once: nobody is lit by a dead lamp); coming back, it stutters as it catches — two
 * or three false starts, each longer and brighter — before it holds. The map's lights (client/systems/map-lights.ts)
 * and the lamps' own bulbs and halos (client/systems/props.ts) both multiply by it, so the pool and the bulb agree.
 *
 * One tracker per sim (`lampPower`), stepped once a frame by the map-lights system; a fresh game, or a restart, has
 * every burning lamp steady.
 */
import { lampLit, lampOfProp, mapLamps } from "../sim/lamps/lamps";
import type { SimContext } from "../sim/context";

/** A lamp coming on: how long it stutters (s), how many false starts, how dim the first is. */
export const LAMP_ON = { time: 0.62, starts: 3, first: 0.45 } as const;
/** A lamp going out: how long its glow takes to die (s). */
export const LAMP_OFF = { time: 0.14 } as const;

const fract = (v: number): number => v - Math.floor(v);

/**
 * A lamp `t` s after it came on (0..1 of its light): a stutter of `LAMP_ON.starts` flashes (one more for some, by its
 * `seed`), each held longer and burning brighter than the last, the gaps between them dark; from LAMP_ON.time, steady.
 */
export function flickerOn(t: number, seed: number): number {
  if (t >= LAMP_ON.time) return 1;
  if (t < 0) return 0;
  const k = t / LAMP_ON.time;
  const beats = LAMP_ON.starts + (seed > 0.5 ? 1 : 0);
  const beat = fract(k * beats);
  // How much of each beat it burns: a blink at first, nearly the whole of the last.
  const duty = 0.3 + 0.65 * k;
  return beat < duty ? LAMP_ON.first + (1 - LAMP_ON.first) * k * k : 0;
}

/** A lamp `t` s after it went out: its glow dying (1 → 0 over LAMP_OFF.time). */
export function fadeOff(t: number): number {
  const k = 1 - t / LAMP_OFF.time;
  return k <= 0 ? 0 : k * k;
}

type LampSim = Pick<SimContext, "state" | "map">;

export class LampPower {
  /** Each lamp as last seen: burning or not, since when (the frame's clock; -Infinity: from the start), and what it gave as it changed. */
  private lit: boolean[] = [];
  private since: number[] = [];
  private from: number[] = [];
  private time = 0;
  private sim: LampSim | null = null;

  /** Follow the sim's lamps at the frame's time `time` (s): one that changed since the last frame starts its stutter, or its fade. */
  follow(sim: LampSim, time: number): void {
    const n = mapLamps(sim.map).length;
    if (this.sim !== sim || this.lit.length !== n) {
      this.sim = sim;
      this.reset();
    }
    this.time = time;
    for (let i = 0; i < n; i++) {
      const lit = lampLit(sim.state, i);
      if (lit === this.lit[i]) continue;
      // What it gave as it turned: a lamp cut in mid stutter fades from there, one switched back on in mid fade starts dark.
      this.from[i] = this.at(i);
      this.lit[i] = lit;
      this.since[i] = time;
    }
  }

  /** Every lamp as the sim has it now, steady: a fresh game, a restart. */
  reset(): void {
    const sim = this.sim;
    const n = sim ? mapLamps(sim.map).length : 0;
    this.lit = [];
    this.since = [];
    this.from = [];
    for (let i = 0; i < n; i++) {
      this.lit.push(lampLit(sim!.state, i));
      this.since.push(Number.NEGATIVE_INFINITY);
      this.from.push(0);
    }
  }

  /** Lamp `i`'s light now, 0..1 (1 for a lamp never followed: a bare test's). */
  at(i: number): number {
    const lit = this.lit[i];
    if (lit === undefined) return 1;
    const t = this.time - this.since[i]!;
    if (lit) return flickerOn(t, fract(i * 0.6180339887));
    return this.from[i]! * fadeOff(t);
  }

  /** The light of the lamp that is prop `id` (1 for a prop that is no lamp, or with no sim followed yet). */
  ofProp(id: number): number {
    if (!this.sim) return 1;
    const i = lampOfProp(this.sim.map, id);
    return i < 0 ? 1 : this.at(i);
  }
}

const TRACKERS = new WeakMap<object, LampPower>();

/** The lamps' tracker for `sim` (one per sim: the map-lights system steps it, the props read it). */
export function lampPower(sim: LampSim): LampPower {
  let p = TRACKERS.get(sim);
  if (!p) {
    p = new LampPower();
    TRACKERS.set(sim, p);
  }
  return p;
}
