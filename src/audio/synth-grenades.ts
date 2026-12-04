/**
 * Grenades (PLAN §3): the pin, the throw, bounce clacks by surface, the HE
 * boom and the debris that rains after it, the flashbang's bang, the smoke's
 * hiss — and the ringing a flashbang leaves (a steady tone on the post-muffle
 * bus, so it stays clear while everything else is muffled).
 */
import { lookOf } from "../client/looks";
import { clamp } from "../core/math";
import type { AudioCore } from "./engine";
import { bounceSound } from "./surfaces";
import { between, wobble, type Recipe } from "./synth-kit";

/** Pin pulled: a click and the ring's small ping. */
export const pin: Recipe = (c, out, t, cue) => {
  c.click(out, t, 3000, 0.2 * cue.gain);
  c.ring(out, t + 0.02, 4300 * wobble(0.02), [1, 2.1], 0.25, 0.07 * cue.gain);
};

/** Thrown: an arm whoosh, and the spoon flying off. */
export const throwSound: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  c.burst(out, t, { freq: 500 * wobble(), freq1: 1700, q: 1.5, attack: 0.06, decay: 0.2, gain: 0.26 * g });
  c.ring(out, t + 0.05, 3300 * wobble(0.03), [1, 2.3], 0.12, 0.04 * g);
};

/** A grenade striking something; a smoke canister sounds like the hollow tin it is. */
export const bounce: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.06);
  switch (bounceSound(cue.surface ?? "stone")) {
    case "clack":
      c.click(out, t, 2800 * w, 0.5 * g, 0.01);
      c.ring(out, t, 1700 * w, [1, 2.6], 0.06, 0.2 * g);
      break;
    case "knock":
      c.ring(out, t, 420 * w, [1, 2.3], 0.08, 0.3 * g);
      c.click(out, t, 1500 * w, 0.2 * g);
      break;
    case "clang":
      c.click(out, t, 3200 * w, 0.3 * g);
      c.ring(out, t, 950 * w, [1, 1.7, 2.9], 0.4, 0.2 * g);
      break;
    case "thud":
      c.burst(out, t, { type: "lowpass", freq: 500, q: 0.7, attack: 0.002, decay: 0.06, gain: 0.55 * g });
      c.tone(out, t, { f0: 120 * w, f1: 70, decay: 0.05, gain: 0.2 * g });
      break;
  }
  // A hollow canister (its look's bounce) rings over the strike; a blade's steel sings.
  const sound = lookOf(cue.weapon)?.sound.bounce;
  if (sound === "hollow") c.ring(out, t, 620 * w, [1, 2.1], 0.12, 0.1 * g);
  else if (sound === "blade") c.ring(out, t, 3100 * w, [1, 1.47, 2.31], 0.26, 0.11 * g);
};

/** The HE's radius (m): a blast's cue `amount` is its radius, sounding as an HE's scaled by it (0: an HE's). */
const HE_RADIUS = 4.5;

/**
 * HE: crack, blast (a mid-range roar, so it lands on small speakers too), sub-bass punch, rolling rumble, a crackle of
 * fire. Any blast by its size (`amount`: its radius): a bigger one (an RPG's rocket) lower, heavier and longer, its
 * rumble rolling on; a smaller one (a 40 mm round) sharper and shorter.
 */
export const explode: Recipe = (c, out, t, cue) => {
  const k = cue.amount > 0 ? cue.amount / HE_RADIUS : 1;
  const g = cue.gain * (k === 1 ? 1 : Math.sqrt(k));
  const f = k === 1 ? 1 : Math.pow(k, -0.35);
  const d = k === 1 ? 1 : Math.sqrt(k);
  c.burst(out, t, { type: "highpass", freq: 1500 * f, q: 0.6, attack: 0.0005, decay: 0.03, gain: 1.0 * g });
  c.burst(out, t, { type: "lowpass", freq: 2600 * f, freq1: 240 * f, q: 0.7, attack: 0.002, decay: 0.6 * d, gain: 1.1 * g });
  c.burst(out, t, { freq: 900 * f, freq1: 220 * f, q: 0.7, attack: 0.002, decay: 0.45 * d, gain: 2.0 * g });
  c.tone(out, t, { f0: 62 * f, f1: 28 * f, glide: 0.5 * d, attack: 0.003, decay: 0.9 * d, gain: 1.0 * g });
  c.burst(out, t + 0.02, { type: "lowpass", freq: 420 * f, freq1: 110 * f, q: 0.5, attack: 0.05, decay: 2.6 * d, gain: 0.7 * g, brown: true });
  for (let i = 0; i < 6; i++) {
    c.burst(out, t + between(0.05, 0.45), { type: "highpass", freq: between(2200, 4200), q: 0.7, attack: 0.001, decay: 0.025, gain: 0.1 * g });
  }
  // A big one: a second, deeper boom rolling back off everything round it, and a heavier crackle.
  if (k > 1.1) {
    c.tone(out, t + 0.012, { f0: 44, f1: 22, glide: 0.8, attack: 0.02, decay: 1.4 * d, gain: 0.7 * g });
    c.burst(out, t + 0.35, { type: "lowpass", freq: 300, freq1: 80, q: 0.5, attack: 0.25, decay: 2.4 * d, gain: 0.45 * g, brown: true });
    for (let i = 0; i < 5; i++) c.burst(out, t + between(0.2, 0.9), { type: "highpass", freq: between(1800, 3600), q: 0.7, attack: 0.001, decay: 0.03, gain: 0.07 * g });
  }
};

/** Debris raining down after the blast: pebbles and grit (softer on sand), then a pour of dust. */
export const debris: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const soft = cue.surface === "sand" || cue.surface === "earth" || cue.surface === "cloth";
  const n = 12 + Math.floor(Math.random() * 6);
  for (let i = 0; i < n; i++) {
    // Most of it lands early, a few stragglers late.
    const at = t + Math.pow(Math.random(), 1.6) * 1.7;
    const k = between(0.3, 1);
    if (soft) {
      c.burst(out, at, { type: "lowpass", freq: between(500, 900), q: 0.7, attack: 0.002, decay: between(0.02, 0.05), gain: 0.1 * k * g });
    } else {
      c.click(out, at, between(2000, 4500), 0.11 * k * g, between(0.008, 0.02), 3);
      if (Math.random() < 0.3) c.ring(out, at, between(900, 1600), [1, 2.4], 0.05, 0.04 * k * g);
    }
  }
  c.burst(out, t + 0.1, { type: "highpass", freq: 3000, q: 0.5, attack: 0.3, decay: 1.3, gain: 0.05 * g });
};

/** Flashbang: a sharper, brighter bang with less body than the HE. */
export const flashbang: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  c.burst(out, t, { type: "highpass", freq: 2000, q: 0.6, attack: 0.0005, decay: 0.02, gain: 1.4 * g });
  c.burst(out, t, { type: "lowpass", freq: 4200, freq1: 600, q: 0.7, attack: 0.001, decay: 0.18, gain: 1.3 * g });
  c.burst(out, t, { freq: 1600, freq1: 500, q: 0.8, attack: 0.001, decay: 0.12, gain: 1.4 * g });
  c.tone(out, t, { f0: 110, f1: 45, glide: 0.15, attack: 0.002, decay: 0.2, gain: 0.6 * g });
  c.burst(out, t + 0.01, { type: "lowpass", freq: 1200, freq1: 200, q: 0.5, attack: 0.03, decay: 1.0, gain: 0.35 * g, brown: true });
  c.ring(out, t + 0.02, 2100, [1, 2.7], 0.3, 0.05 * g);
};

/** Smoke: a pop, then a long hiss of gas with a low rush and a few sputters. */
export const cloud: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  c.burst(out, t, { freq: 1200, q: 1, attack: 0.001, decay: 0.03, gain: 0.25 * g });
  c.burst(out, t + 0.05, { type: "highpass", freq: 3800, q: 0.7, attack: 0.35, decay: 3.8, gain: 0.17 * g });
  c.burst(out, t + 0.05, { type: "lowpass", freq: 600, q: 0.6, attack: 0.4, decay: 3.0, gain: 0.08 * g, brown: true });
  for (let i = 0; i < 5; i++) c.burst(out, t + between(0.3, 2.6), { freq: between(2500, 4000), q: 2, attack: 0.01, decay: 0.08, gain: 0.05 * g });
};

/** Deafness → master muffle (a bang close by shuts it; it lifts as the `deafened` status fades: sim/flash.ts). */
export const MUFFLE_PER_DEAF = 1.15;
/** The ears shut (muffle, ringing) this long after the bang reaches them: its crack gets through first. */
export const EARS_SHUT_AFTER = 0.03;

/** Ringing ears: level per unit of deafness, and the two slightly detuned tones that beat. */
const RING_LEVEL = 0.045;
const RING_FREQS = [3350, 3395];
/** Below this deafness the ringing is released. */
const RING_OFF = 0.015;

/**
 * The tinnitus after a flashbang: built when the bang first deafens the local
 * player, then its level follows the player's deafness (the `deafened`
 * status: by distance, whatever way they faced) every frame (no allocation),
 * and it is released once that is gone.
 */
export class Ringing {
  private gain: GainNode | null = null;
  private oscs: OscillatorNode[] = [];
  private level = 0;

  constructor(private readonly core: AudioCore) {}

  get active(): boolean {
    return this.gain !== null;
  }

  /** A fresh flash: ring at once at `amount` (0..1). `at` defaults to now. */
  start(amount: number, at = this.core.now): void {
    const ctx = this.core.ctx;
    if (!ctx || amount < RING_OFF) return;
    if (!this.gain) this.build(ctx, at);
    this.level = clamp(amount, 0, 1);
    this.gain!.gain.setTargetAtTime(this.level * RING_LEVEL, at, 0.01);
  }

  /** Follow the deafness as it holds and fades. */
  follow(deaf: number, at = this.core.now): void {
    if (!this.gain) return;
    const b = clamp(deaf, 0, 1);
    if (b < RING_OFF) {
      this.stop(at);
      return;
    }
    if (Math.abs(b - this.level) < 0.005) return;
    this.level = b;
    this.gain.gain.setTargetAtTime(b * RING_LEVEL, at, 0.15);
  }

  stop(at = this.core.now): void {
    if (!this.gain) return;
    const gain = this.gain;
    const oscs = this.oscs;
    // Drop a ring still scheduled to start (a bang that had not arrived yet).
    gain.gain.cancelScheduledValues(at);
    gain.gain.setTargetAtTime(0, at, 0.2);
    for (const o of oscs) o.stop(at + 1.2);
    oscs[0]?.addEventListener("ended", () => gain.disconnect(), { once: true });
    this.gain = null;
    this.oscs = [];
    this.level = 0;
  }

  private build(ctx: BaseAudioContext, at: number): void {
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.core.postSfx);
    for (const f of RING_FREQS) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      o.connect(gain);
      o.start(at);
      this.oscs.push(o);
    }
    this.gain = gain;
  }
}
