/**
 * Sounds without a body (the `sound` event; docs/plan principle 6: a client is sent what its player may know): what
 * an ear gets of an event whose soldier it cannot see.
 *
 * Three of the sim's events are a body's — a `shot`, a loud `step`, a `reload` — and each is also a sound others
 * hear. The sound alone is a `sound`: where it rang out, which event it sounds as (`of`) and that event's own
 * audible fields — a shot's gun, mode and aim; a step's foot, floor and pace; a reload's gun and stage —, and whom it
 * is put down to. Nothing of the body: no rounds left in its magazine, no cone, no burst count.
 *
 * - `heardOf(e)` makes it of the event: what a server sends a client that hears the event and may not perceive its
 *   soldier (M7's interest filter), and what the tests hold a decoy's sounds against.
 * - A **decoy** (sim/decoys/decoy.ts) emits the same records from the start, with no event behind them. So what
 *   reaches an enemy of a false shot and of a real one out of its sight is one record, field for field: it tells
 *   them apart by judgement, or not at all.
 * - `soundRow(e)` is its row of the hearing rule's one table (sim/perception/hearing.ts SOUNDS) — a shot's, a shot
 *   through a suppressor's, a running step's (further, a heavy suit's: its `far`); none for a reload, which no bot hears and no ring shows — and
 *   `soundKind(e)` what a bot's memory calls it: the bots' ears (sim/bot-senses.ts) and the HUD's rings
 *   (ui/ui-events.ts) take a `sound` through the very code that takes the event it sounds as.
 *
 * Pure: nothing is written, no dice.
 */
import type { HeardKind } from "./bot-memory";
import { ITEMS } from "./content";
import type { SimEvent, SimEventMap } from "./events";
import { tagsOf } from "./items/modes";
import { SOUNDS, type SoundDef } from "./perception/hearing";

export type HeardSound = SimEventMap["sound"];

/** The events a `sound` may sound as (`sound.of`). */
export const SOUND_OF = { Shot: "shot", Step: "step", Reload: "reload" } as const;

/** The stages of a reload that are heard (the rest — its end, its being cut short — are silent). */
const HEARD_STAGES: ReadonlySet<string> = new Set(["start", "magOut", "magIn", "shell", "bolt"]);

/**
 * What an ear that does not see its soldier gets of event `e`: its `sound`, or null — the event has no sound of its
 * own to hear (a walking step, a reload's end; any other event). `at`: where a `reload` is heard (the event carries
 * no place: its soldier's).
 */
export function heardOf(e: SimEvent, at?: { readonly x: number; readonly y: number }): HeardSound | null {
  switch (e.type) {
    case "shot":
      return { of: SOUND_OF.Shot, x: e.x, y: e.y, z: e.z, by: e.soldierId, item: e.weapon, ...(e.mode !== undefined ? { mode: e.mode } : {}), angle: e.angle };
    case "step":
      return e.loud ? { of: SOUND_OF.Step, x: e.x, y: e.y, z: 0, by: e.soldierId, foot: e.foot, surface: e.surface, speed: e.speed, ...(e.far !== undefined ? { far: e.far } : {}) } : null;
    case "reload":
      return at && HEARD_STAGES.has(e.stage) ? { of: SOUND_OF.Reload, x: at.x, y: at.y, z: 0, by: e.soldierId, item: e.weapon, stage: e.stage } : null;
    default:
      return null;
  }
}

/** Was a `sound` that is a shot fired through a suppressor: its gun, in the mode it says, tagged "silenced" (as `silencedShot` asks of a `shot`: sim/bot-senses.ts)? */
function silenced(e: Readonly<HeardSound>): boolean {
  const def = e.item === undefined ? undefined : ITEMS.find(e.item);
  return def !== undefined && tagsOf(def, e.mode === undefined ? null : { mode: e.mode }).includes("silenced");
}

/** The row of the one table of reaches `e` is heard by (null: no ear but the audio's takes it — a reload). */
export function soundRow(e: Readonly<HeardSound>): SoundDef | null {
  if (e.of === SOUND_OF.Shot) return silenced(e) ? SOUNDS.silenced : SOUNDS.shot;
  return e.of === SOUND_OF.Step ? stepRow(e.far) : null;
}

/**
 * The row a step is heard by: the table's, or — a step heard `far` times as far (body armour's: sim/armour/steps.ts)
 * — its reaches that much further.
 */
export function stepRow(far: number | undefined): SoundDef {
  const row = SOUNDS.step;
  return far === undefined || far === 1 ? row : { ...row, reach: row.reach * far, audible: row.audible * far };
}

/** What a bot's memory calls sound `e` (null: it hears none of it). */
export const soundKind = (e: Readonly<HeardSound>): HeardKind | null => (e.of === SOUND_OF.Shot ? "shot" : e.of === SOUND_OF.Step ? "step" : null);
