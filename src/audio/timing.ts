/**
 * When sim events sound, and which repeats merge — both in sim time, so the
 * frame loop cannot smear them. Pure, tested in tests/audio-timing.test.ts.
 *
 * The sim ticks at 64 Hz inside the frame loop: a 60 Hz frame usually runs
 * one tick, sometimes two, and after a hitch up to MAX_FRAME's worth at once.
 * Playing every event of a frame at the same `now` would bunch those ticks
 * (auto fire limps, a caught-up burst lands as one crack). `TickClock` keeps
 * each event's place in its frame's batch: the first tick after the last
 * frame plays at once, each later tick of the batch one tick later.
 *
 * `RepeatGate` merges repeats of a cue within its `CUE_INFO` gap (twelve
 * pellets on one body make one slap and one hit-marker tick), by sim time:
 * the audio clock does not move while the sim is stepped in a loop (the shot
 * harness), and ticks of one frame share an audio `now`.
 */
import { clamp } from "../core/math";
import { TICK_DT } from "../sim/types";
import { CUE_INFO, type Cue } from "./cues";

/** The most a batch of ticks is spread over (s): the frame loop's MAX_FRAME. */
export const MAX_BATCH = 0.25;

/**
 * A cue's own delay (a tracer's flight, a casing's fall, a body's) is game
 * time: in slow motion it sounds that much later in real time, with the thing
 * it belongs to on screen (an impact when the slowed tracer lands). The
 * distance delay (sound in air) comes on top, unscaled.
 */
export function realDelay(gameSeconds: number, timeScale: number): number {
  return gameSeconds / Math.max(0.05, timeScale);
}

export class TickClock {
  private batchStart = Number.NaN;

  /** Once per rendered frame, after the sim ticked: sim time now. */
  mark(simTime: number): void {
    this.batchStart = simTime;
  }

  /** Seconds after the frame's `now` at which an event from sim time `simTime` should sound. */
  offset(simTime: number): number {
    if (Number.isNaN(this.batchStart)) return 0;
    return clamp(simTime - this.batchStart - TICK_DT, 0, MAX_BATCH);
  }

  reset(): void {
    this.batchStart = Number.NaN;
  }
}

/**
 * What a cue's repeats are counted under: its name. The kill tick keeps its own gate — it must never merge into a
 * plain hit tick —, and so does each variant of a cue whose entry asks for it (`CueInfo.byVariant`: what a building
 * says is many sounds under one name).
 */
const gateKey = (cue: Cue): string => (cue.variant === "kill" || CUE_INFO[cue.name].byVariant ? `${cue.name}:${cue.variant}` : cue.name);

export class RepeatGate {
  private readonly last = new Map<string, number>();

  /** False when `cue` repeats one played less than its gap ago (sim seconds); true (and remembered) otherwise. */
  pass(cue: Cue, simTime: number): boolean {
    const gap = CUE_INFO[cue.name].gap;
    if (gap === undefined) return true;
    const key = gateKey(cue);
    const prev = this.last.get(key);
    // A restart sends sim time back: anything earlier than the last play is a new round.
    if (prev !== undefined && simTime >= prev && simTime - prev < gap) return false;
    this.last.set(key, simTime);
    return true;
  }

  reset(): void {
    this.last.clear();
  }
}
