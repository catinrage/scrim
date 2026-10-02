/**
 * The sounds a status makes on a body, and a mask's breathing (P7d, Phase 6):
 * driven once a frame by the audio director (audio/director.ts), each by its
 * look (client/looks/status-looks.ts `sound`; the worn item's look's `wear`):
 *
 * - fire's crackle ("crackle") at every burning body within earshot, a burst
 *   of pops every 0.18–0.3 s;
 * - a cough ("cough") from a gassed body every 1.2–2.6 s;
 * - a taser's clacks ("zap") at every stunned body, bursts of five back to back;
 * - ice creaking ("creak") on a frozen body every 0.45–1 s;
 * - the local player's heart ("heartbeat"), in the head, while a wound bleeds
 *   it, quickening and louder as its health falls;
 * - the local player's breath through its gas mask ("breath" in, then out),
 *   slow and even, in the head.
 *
 * Its clocks are real seconds (the director's frame); each body's its own.
 * Allocates nothing but the cues it plays.
 */
import { lookOf } from "../client/looks";
import { statusLookOf } from "../client/looks/status-looks";
import { clamp } from "../core/math";
import { WORN_SLOTS } from "../sim/items/types";
import { MAX_HP } from "../sim/types";
import { wornIn } from "../sim/items/toggle";
import { makeCue, type Cue } from "./cues";
import type { KnownSoldier } from "../sim/known";

/** Only bodies this close to the listener crackle and cough (m): the voices go to what can be heard. */
const EARSHOT = 28;
/** A breath in, the pause, a breath out, the pause: one cycle (s). */
const BREATH = { in: 1.35, gap: 0.25, out: 1.5, rest: 0.6 };
/** A stunned body's zap: one burst of the taser's clacks, five at 19 a second (s), played back to back. */
const ZAP = 5 / 19;
/** The heart's beats a second at full health and at none (a wound bleeding), and the health below which it is heard. */
const HEART = { calm: 1.1, racing: 2.3, below: 75 };

type Play = (cue: Cue) => void;

export class StatusSounds {
  /** Each body's next crackle, cough and zap (real s from now), by soldier id. */
  private readonly next = new Map<number, { crackle: number; cough: number; zap: number; creak: number }>();
  private breath = 0;
  private breathing = false;
  private beat = 0;

  /** Forget everything (a reset). */
  clear(): void {
    this.next.clear();
    this.breath = 0;
    this.breathing = false;
    this.beat = 0;
  }

  /** One frame of `dt` real s: `me` the local soldier (null: none), the listener at (lx, ly). */
  follow(soldiers: readonly KnownSoldier[], me: KnownSoldier | null, lx: number, ly: number, dt: number, play: Play): void {
    for (const s of soldiers) {
      if (!s.alive || s.status.length === 0 || Math.hypot(s.x - lx, s.y - ly) > EARSHOT) continue;
      let timers = this.next.get(s.id);
      for (const inst of s.status) {
        const sound = statusLookOf(inst.id)?.sound;
        if (sound !== "crackle" && sound !== "cough" && sound !== "zap" && sound !== "creak") continue;
        timers ??= this.timers(s.id);
        timers[sound] -= dt;
        if (timers[sound] > 0) continue;
        if (sound === "zap") {
          // A taser's current: its clacks back to back, a burst of five at 19 a second (audio/synth-taser.ts).
          timers.zap += ZAP;
          if (timers.zap <= 0) timers.zap = ZAP;
          play(makeCue("taser", s.x, s.y, { z: 0.9, variant: "zap", local: s === me, source: s.id }));
          continue;
        }
        if (sound === "creak") {
          // Ice holding a body: a strained creak now and then (audio/synth-frost.ts).
          timers.creak = 0.45 + Math.random() * 0.55;
          play(makeCue("frost", s.x, s.y, { z: 1, variant: "creak", local: s === me, source: s.id }));
          continue;
        }
        timers[sound] = sound === "crackle" ? 0.18 + Math.random() * 0.12 : 1.2 + Math.random() * 1.4;
        play(makeCue(sound, s.x, s.y, { z: 1.4, gain: sound === "crackle" ? clamp(inst.amount, 0.3, 1) : 1, local: s === me, source: s.id }));
      }
    }
    this.heart(me, dt, play);
    this.breathe(me, dt, play);
  }

  private timers(id: number): { crackle: number; cough: number; zap: number; creak: number } {
    // (The zap's first burst waits for the jolt's own: the `tase` cue; the first creak, the burst's.)
    const t = { crackle: 0, cough: 0.4 + Math.random(), zap: 0.3, creak: 0.35 + Math.random() * 0.3 };
    this.next.set(id, t);
    return t;
  }

  /** The local player's heart while a wound (a status whose sound is the heartbeat) bleeds it low. */
  private heart(me: KnownSoldier | null, dt: number, play: Play): void {
    const bleeding = !!me && me.alive && me.hp < HEART.below && me.status.some((i) => statusLookOf(i.id)?.sound === "heartbeat");
    if (!bleeding) {
      this.beat = 0;
      return;
    }
    const hurt = 1 - clamp(me.hp / MAX_HP, 0, 1);
    this.beat -= dt;
    if (this.beat > 0) return;
    this.beat = 1 / (HEART.calm + (HEART.racing - HEART.calm) * hurt);
    play(makeCue("heartbeat", me.x, me.y, { positional: false, local: true, gain: 0.5 + 0.5 * hurt }));
  }

  /** The local player's breath through a mask it wears on (the worn item whose look's `wear` is a mask). */
  private breathe(me: KnownSoldier | null, dt: number, play: Play): void {
    const masked = !!me && me.alive && this.maskOn(me);
    if (!masked) {
      this.breathing = false;
      this.breath = 0;
      return;
    }
    // The first breath is the mask's own (its `mask-on` sound): the cycle starts after it.
    if (!this.breathing) {
      this.breathing = true;
      this.breath = BREATH.in + BREATH.gap + BREATH.out + BREATH.rest;
      return;
    }
    const before = this.breath;
    this.breath -= dt;
    const cycle = BREATH.in + BREATH.gap + BREATH.out + BREATH.rest;
    const outAt = BREATH.out + BREATH.rest;
    if (before > outAt && this.breath <= outAt) play(makeCue("breath", me.x, me.y, { positional: false, local: true, variant: "out" }));
    if (this.breath <= 0) {
      this.breath += cycle;
      play(makeCue("breath", me.x, me.y, { positional: false, local: true, variant: "in" }));
    }
  }

  private maskOn(s: KnownSoldier): boolean {
    for (let slot = 0; slot < WORN_SLOTS.length; slot++) {
      const it = wornIn(s, slot);
      if (it?.on && lookOf(it.def)?.sound.wear === "mask") return true;
    }
    return false;
  }
}
