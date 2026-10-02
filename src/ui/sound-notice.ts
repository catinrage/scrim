/**
 * The notice that the sound was restarted (plan principle 7: fail visible).
 * The audio engine's guard (audio/guard.ts) found its master chain carrying a
 * fault — a sample that is no number, a level out of all bounds —, cut the mix
 * that carried it and made the chain anew: the player heard the sound drop
 * out for a moment, and should know why, and that it is worth a report.
 *
 * Once: the first restart is said — one of the kit's toasts (ui/kit/toast.ts)
 * and a line in the game's log (client/console/log.ts: the console shows it)
 * with what a report needs: what the fault was, which bus it was on, what the
 * chain was handed.
 * A restart after it is counted (`__scrim.ext.audio.stats()`) and not said
 * again: a fault that comes back every few seconds must not fill the screen.
 * A bus the guard leaves out of the mix because it kept failing gets one more
 * line in the log.
 *
 * The model is pure (`soundNotice`, `faultLine`, `silencedLine`); the class
 * shows it on the page's toasts and writes the log.
 */
import { GUARD, type Bus, type FaultPlace, type FaultReport, type FaultWord } from "../audio/guard";
import { GAME_LOG } from "../client/console/log";
import { toastsOn, type Toast } from "./kit/toast";

/** How long the notice stays (s). */
export const SOUND_NOTICE_SECONDS = 9;
/** The log's tag for the guard's lines. */
const TAG = "Sound";
/** The key that opens the game's console (ui/console), where the restart has its line. */
const CONSOLE_KEY = "`";

/** Each place a fault can be, in the player's words. */
const PLACES: Readonly<Record<FaultPlace, string>> = {
  ambience: "the ambience",
  effects: "the sound effects",
  reverb: "the reverb",
  post: "the ringing in the ears",
  interface: "the menus' sounds",
};

export interface SoundNoticeModel {
  readonly title: string;
  /** What happened, in the player's words. */
  readonly text: string;
  /** What to do about it, and where the detail is (the console: `key` opens it). */
  readonly hint: string;
  readonly key: string;
}

/** The notice for the fault the sound was first restarted for. */
export function soundNotice(report: FaultReport): SoundNoticeModel {
  return {
    title: "The sound was restarted",
    text: `A fault in ${PLACES[report.where]} stopped it for a moment.`,
    hint: "Please report it. Details in the console",
    key: CONSOLE_KEY,
  };
}

const level = (v: number): string => (v >= 1000 ? v.toExponential(1) : v.toFixed(2));

/** The log's line for a restart: what a report needs. */
export function faultLine(r: FaultReport): string {
  const what = r.kind === "runaway" ? "a level out of all bounds" : "a sample that is not a number";
  const where = r.where === "interface" ? "the interface's chain" : `the ${r.where} bus${r.seen ? "" : " (it had passed: named by what the filters after the buses still held)"}`;
  const read = (name: string, t: { readonly peak: number; readonly bad: number }): string => `${name} peak ${level(t.peak)}${t.bad > 0 ? `, ${t.bad} samples no number` : ""}`;
  const points = r.where === "interface" ? "" : `; faulty in the mix that was cut: ${r.points.join(", ") || "nothing"}`;
  return `The sound was restarted: ${what} on ${where}, ${r.at.toFixed(1)} s into the audio's clock (${read("the master chain was handed", r.handed)}; ${read("it gave out", r.gave)}${points}). Please report it.`;
}

/** The log's line for a bus left out of the mix. */
export function silencedLine(bus: Bus): string {
  const place = PLACES[bus];
  return `${place.charAt(0).toUpperCase()}${place.slice(1)} failed ${GUARD.strikes} times within ${GUARD.strikeWindow} s: left silent until the match ends.`;
}

/** The notice as one of the kit's toasts: a warning. */
export function soundToast(n: SoundNoticeModel): Toast {
  return { title: n.title, text: n.text, hint: n.hint, key: n.key, seconds: SOUND_NOTICE_SECONDS, alarm: true };
}

export class SoundNotice {
  /** The notice shown (scenarios, the console); null: none yet. */
  last: SoundNoticeModel | null = null;

  /** `toasts`: where it is shown (default: the page's own stack, found when there is something to say); `log`: the game's. */
  constructor(
    private readonly toasts: () => { show(toast: Toast): void } = () => toastsOn(document.body),
    private readonly log: { warn(text: string, tag?: string): void } = GAME_LOG,
  ) {}

  /** The engine's `onFault` (audio/engine.ts): a fault the sound was restarted for, named. */
  readonly hear = (word: FaultWord): void => {
    if (word.announce) {
      this.last = soundNotice(word.report);
      this.toasts().show(soundToast(this.last));
      this.log.warn(faultLine(word.report), TAG);
    }
    if (word.silence) this.log.warn(silencedLine(word.silence), TAG);
  };
}
