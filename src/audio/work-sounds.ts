/**
 * What the hands are heard doing while a channel runs (docs/plan M14: "lock picks and the safe's clicks"): followed
 * once a frame by the audio director, each by its sound look (client/looks/heist/sounds.ts WORK_SOUNDS, by what the
 * channel is: `Soldier.busy.what`; Strike's, client/looks/strike/sounds.ts: a defuse by its work, a plant by the item
 * planted — the bomb's keypad, its presses the steps and nothing between them).
 *
 * While a soldier within earshot works a lock, small ticks come at uneven gaps — the pick raked over the pins — and,
 * as the work passes each of its steps, a step that tells how far it has come: a pin set, a safe's wheel picked up.
 * The last step is the lock's own (a door's bolt, a safe's bolts: their events sound them). Let go, the hands stop
 * at once: nothing is scheduled ahead of the frame.
 *
 * Its clocks are real seconds (the director's frame); each soldier's its own. Allocates nothing but the cues it plays.
 */
import { WORK_SOUNDS, type WorkSound } from "../client/looks/heist/sounds";
import { BOMB_WORK_SOUNDS, ITEM_WORK_SOUNDS } from "../client/looks/strike/sounds";
import { makeCue, type Cue } from "./cue-table";
import type { KnownSoldier } from "../sim/known";

/** Only hands this close to the listener are heard (m): the `lock` cue's own reach is shorter still. */
const EARSHOT = 14;
/** The sound comes from the hands: this far in front of the body (m), at this height. */
const HANDS = { ahead: 0.35, z: 1.0 } as const;
/** The first tick comes this soon after the hands start (s). */
const FIRST = 0.12;

interface Work {
  /** Which channel it follows (a new one starts over), s until its next small tick, and the steps it has passed. */
  what: string;
  total: number;
  tick: number;
  step: number;
}

type Play = (cue: Cue) => void;

/** The cue a work's sounds are: a lock's, unless the work says (the bomb's). */
const cueOf = (sound: { readonly cue?: "lock" | "bomb" }): "lock" | "bomb" => sound.cue ?? "lock";

export class WorkSounds {
  private readonly works = new Map<number, Work>();

  /** Forget everything (a reset). */
  clear(): void {
    this.works.clear();
  }

  /** One frame of `dt` real s: the listener at (lx, ly), `localId` the local soldier's id. */
  follow(soldiers: readonly Readonly<KnownSoldier>[], localId: number, lx: number, ly: number, dt: number, play: Play): void {
    for (const s of soldiers) {
      const b = s.alive ? s.busy : null;
      // (By the work, or — a plant: the bomb's keypad — by the item the channel is on.)
      const sound: (WorkSound & { readonly cue?: "lock" | "bomb" }) | undefined = b ? (BOMB_WORK_SOUNDS[b.what] ?? (b.item !== "" ? ITEM_WORK_SOUNDS[b.item] : undefined) ?? WORK_SOUNDS[b.what]) : undefined;
      if (!b || !sound || Math.hypot(s.x - lx, s.y - ly) > EARSHOT) {
        if (this.works.size > 0) this.works.delete(s.id);
        continue;
      }
      let w = this.works.get(s.id);
      if (!w || w.what !== b.what || w.total !== b.total) {
        w = { what: b.what, total: b.total, tick: FIRST, step: 0 };
        this.works.set(s.id, w);
      }
      const progress = b.total > 0 ? Math.min(1, Math.max(0, 1 - b.left / b.total)) : 1;
      const x = s.x + Math.cos(s.aim) * HANDS.ahead;
      const y = s.y + Math.sin(s.aim) * HANDS.ahead;
      const local = s.id === localId;
      const gain = sound.gain * (local ? 0.9 : 1);
      // A step passed (never the last: the lock's own sound is that one).
      const passed = Math.min(sound.steps - 1, Math.floor(progress * sound.steps));
      if (passed > w.step) {
        w.step = passed;
        w.tick = Math.max(w.tick, sound.every[0]);
        play(makeCue(cueOf(sound), x, y, { z: HANDS.z, variant: sound.step, amount: progress, gain, local, source: s.id }));
        continue;
      }
      // (A work with no small ticks between its steps: a keypad's presses.)
      if (sound.rake === "") continue;
      w.tick -= dt;
      if (w.tick > 0) continue;
      w.tick = sound.every[0] + Math.random() * (sound.every[1] - sound.every[0]);
      play(makeCue(cueOf(sound), x, y, { z: HANDS.z, variant: sound.rake, amount: progress, gain: gain * 0.8, local, source: s.id }));
    }
  }
}
