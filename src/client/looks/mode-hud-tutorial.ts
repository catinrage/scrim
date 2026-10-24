/**
 * The Tutorial's HUD (sim/teams/mode-tutorial.ts): no bar and no score, but the step card (ui/lesson-card.ts) — the
 * lesson in hand, what to press for it, how far its goal has come — and a marker in the world on where it is done.
 * Once the course is over, its result in the kit's print: how long it took, how often the player fell.
 *
 * It reads the course's state as every client is sent it (sim/tutorial/types.ts), and the lessons themselves from
 * their registry: the card says what the sim counts, never a count of its own.
 */
import { ITEMS } from "../../sim/content";
import { courseOn, lessonOf, lessonsOf, tutorialOf } from "../../sim/tutorial/course";
import { goalNeeds } from "../../sim/tutorial/goals";
import type { LessonDef, TutorialState } from "../../sim/tutorial/types";
import type { ModeBanner, ModeFact, ModeHudModel, ModeView } from "./mode-huds";
import type { ModeMarker, ModeStep } from "./mode-stealth";

/** A key the card prints: the actions whose keys stand in its caps (core/bindings.ts), and what they do. */
export interface ModeLessonKeys {
  readonly actions: readonly string[];
  readonly label: string;
}

/** One of the things a lesson asks to be used, ticked off as it is: its name, and what to do with it to count. */
export interface ModeLessonItem {
  readonly name: string;
  /** "Throw it", "Fire it", "Hit a target with it": what its goal counts (sim/tutorial/goals.ts `use`). */
  readonly how: string;
  readonly done: boolean;
}

/** The step card: the lesson in hand. */
export interface ModeLesson {
  /** Its part of the course: "Grenades". */
  readonly chapter: string;
  readonly title: string;
  readonly text: string;
  /** Exactly what passes it, in a plain line. */
  readonly pass: string;
  readonly keys: readonly ModeLessonKeys[];
  /** Which lesson it is (1 the first), of how many. */
  readonly step: number;
  readonly of: number;
  /** How far its goal has come, as printed ("2 / 3", "1.5 / 4 m") and as a share (0..1); null: nothing to count. */
  readonly progress: { readonly text: string; readonly share: number } | null;
  /** What it asks to be used, each ticked off once it has been (none: it asks for no list). */
  readonly items: readonly ModeLessonItem[];
  /** One tick for every lesson of the course: done, in hand, to come. */
  readonly steps: readonly ModeStep[];
  /** Where it is done; null: anywhere. */
  readonly marker: ModeMarker | null;
}

/** "1:05", for the course's time. */
export function courseTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** How far a counted goal has come, printed in its unit: whole things, metres to a tenth, seconds to a tenth. */
function progressOf(lesson: LessonDef, st: Readonly<TutorialState>): ModeLesson["progress"] {
  const need = goalNeeds(lesson.goal, st.bots.length);
  if (!need) return null;
  const done = Math.min(st.progress, need.of);
  const text = need.unit === "" ? `${Math.floor(done)} / ${need.of}` : `${done.toFixed(1)} / ${need.of} ${need.unit}`;
  return { text, share: need.of > 0 ? done / need.of : 0 };
}

/**
 * What to do with item `id` for a `use` goal to count it: a thrown thing or a fired round counts while it flies; any
 * other use counts once it strikes a target (sim/tutorial/goals.ts `used`).
 */
export function useHow(id: string): string {
  const kind = ITEMS.find(id)?.fire?.kind;
  return kind === "throw" ? "Throw it" : kind === "projectile" ? "Fire it" : "Hit a target with it";
}

/** The card for lesson `lesson`, the `step`th of `all`. */
function lessonCard(lesson: LessonDef, st: Readonly<TutorialState>, all: readonly LessonDef[]): ModeLesson {
  const goal = lesson.goal;
  const items = goal.kind === "use" && goal.items.length > 1 ? goal.items.map((id, i) => ({ name: ITEMS.find(id)?.name ?? id, how: useHow(id), done: st.marks.includes(i) })) : [];
  return {
    chapter: lesson.chapter,
    title: lesson.title,
    text: lesson.text,
    pass: lesson.pass,
    keys: lesson.keys.map((k) => ({ actions: k.keys, label: k.label })),
    step: st.step + 1,
    of: all.length,
    // (A list ticks off what a count would only number.)
    progress: items.length > 0 ? null : progressOf(lesson, st),
    items,
    steps: all.map((_, i) => ({ label: all[i]!.title, state: i < st.step ? "done" : i === st.step ? "now" : "todo" })),
    marker: lesson.marker ? { kind: "goal", x: lesson.marker.x, y: lesson.marker.y, label: lesson.marker.label } : null,
  };
}

/** The stars a course is worth: three walked without a fall, two with one or two, one past that. */
export const courseStars = (falls: number): number => (falls === 0 ? 3 : falls <= 2 ? 2 : 1);

/** The course's result, in the kit's print. */
function banner(st: Readonly<TutorialState>, of: number): ModeBanner {
  const facts: ModeFact[] = [
    { label: "Lessons", value: `${of} / ${of}` },
    { label: "Time", value: courseTime(st.endedAt - st.startedAt) },
    { label: "Falls", value: st.falls === 0 ? "none" : String(st.falls) },
  ];
  return {
    eyebrow: "Tutorial complete",
    title: "Ready for a match",
    color: null,
    outcome: "win",
    detail: "Every lesson of the course on Dust Yard",
    next: null,
    podium: [],
    rating: { earned: courseStars(st.falls), of: 3 },
    facts,
    hint: "Team Deathmatch is a good next game",
    look: "kit",
  };
}

/** The Tutorial: the step card while the course is walked, its result once it is done. */
export function tutorialHud(v: ModeView): ModeHudModel | null {
  const st = tutorialOf(v);
  if (!st) return null;
  const all = lessonsOf(st.course);
  const lesson = lessonOf(st);
  const on = courseOn(st);
  return {
    title: "Tutorial",
    goal: lesson?.title ?? "Course complete",
    clock: null,
    scores: [],
    board: [],
    banner: on ? null : banner(st, all.length),
    ...(on && lesson ? { lesson: lessonCard(lesson, st, all) } : {}),
  };
}
