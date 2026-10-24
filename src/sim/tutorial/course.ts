/**
 * A course played (sim/tutorial/types.ts): its lessons in order, each begun as the one before it is met — what it lays
 * out, the enemies it puts in, where the player comes back from — and the course done once the last is. Asked by the
 * mode (sim/teams/mode-tutorial.ts): `startCourse` as a match of it begins, `tickCourse` once a tick in its phase.
 *
 * The course is the one made for the map in play (`courseFor`: the first, on a map none is made for). Its player is the
 * first soldier of the first side that no bot plays: one person walks a course, at their own pace.
 */
import { COURSES, LESSONS } from "../content";
import type { SimContext } from "../context";
import { placeRack } from "../drops";
import { joinSoldier } from "../join";
import type { SimState, Soldier } from "../state";
import { goalMet } from "./goals";
import { TUTORIAL_MODE, TUTORIAL_PHASE, type CourseDef, type LessonDef, type TutorialState } from "./types";

/** The player's side, and the side of the enemies a lesson puts in. */
export const TUTORIAL_SIDE = { Player: 0, Enemy: 1 } as const;

/** The course made for map `map` (the first course where none is). */
export const courseFor = (map: string): CourseDef => COURSES.all.find((c) => c.map === map) ?? COURSES.all[0]!;

/** Course `course`'s lessons, in the order they are played (the registry's). */
export const lessonsOf = (course: string): readonly LessonDef[] => LESSONS.all.filter((l) => l.course === course);

/** The lesson in hand (undefined once the course is done). */
export const lessonOf = (st: Readonly<Pick<TutorialState, "course" | "step">>): LessonDef | undefined => lessonsOf(st.course)[st.step];

/** The course's state, when the mode in play is the tutorial. */
export const tutorialOf = (state: Readonly<Pick<SimState, "mode">>): TutorialState | null => (state.mode.id === TUTORIAL_MODE ? (state.mode.state as TutorialState) : null);

/** Is the course still being walked? */
export const courseOn = (st: Readonly<Pick<TutorialState, "phase">>): boolean => st.phase === TUTORIAL_PHASE.Playing;

/** The one who walks the course: the first soldier on the player's side that no bot plays. */
export const playerOf = (state: Readonly<Pick<SimState, "soldiers">>): Soldier | undefined => state.soldiers.find((s) => s.team === TUTORIAL_SIDE.Player && !s.isBot);

/** A course as it begins: its first lesson in hand. */
export function startCourse(ctx: SimContext): TutorialState {
  const st: TutorialState = {
    course: courseFor(ctx.map.data.def.id).id,
    phase: TUTORIAL_PHASE.Playing,
    step: 0,
    stepAt: ctx.state.time,
    stepTick: ctx.state.tick,
    progress: 0,
    marks: [],
    bots: [],
    lastX: 0,
    lastY: 0,
    lastUp: 0,
    checkX: 0,
    checkY: 0,
    checkAngle: 0,
    hasCheckpoint: 0,
    startedAt: ctx.state.time,
    endedAt: -1,
    falls: 0,
  };
  begin(ctx, st);
  return st;
}

/** The lesson in hand begins: nothing counted yet, what it lays out laid out, its enemies in, its checkpoint the player's. */
function begin(ctx: SimContext, st: TutorialState): void {
  const lesson = lessonOf(st);
  st.stepAt = ctx.state.time;
  st.stepTick = ctx.state.tick;
  st.progress = 0;
  st.marks = [];
  st.bots = [];
  if (!lesson) return;
  for (const it of lesson.lay ?? []) placeRack(ctx, { x: it.x, y: it.y, angle: it.angle, prop: -1, weapon: it.item, shelf: ctx.map.groundAt(it.x, it.y) }, false);
  // (The context a mode is handed is the sim itself, which knows its seed: what a bot's skin is dealt by — sim/join.ts.)
  const seeded = ctx as SimContext & { readonly seed?: number };
  if (seeded.seed !== undefined) {
    for (const b of lesson.bots ?? []) {
      const id = joinSoldier(seeded as SimContext & { readonly seed: number }, { name: b.name, team: TUTORIAL_SIDE.Enemy, isBot: true, x: b.x, y: b.y, aim: b.angle });
      if (id >= 0) st.bots.push(id);
    }
  }
  if (lesson.checkpoint) {
    st.checkX = lesson.checkpoint.x;
    st.checkY = lesson.checkpoint.y;
    st.checkAngle = lesson.checkpoint.angle;
    st.hasCheckpoint = 1;
  }
}

/** Lesson `step` of the course begun out of turn, as if the one before it had just been met (tests; a console's later). */
export function goToLesson(ctx: SimContext, st: TutorialState, step: number): void {
  if (!courseOn(st) || !lessonsOf(st.course)[step]) return;
  st.step = step;
  begin(ctx, st);
}

/** Once a tick: the lesson in hand met, the next begins — the last met, the course is done. Where the player stood is noted. */
export function tickCourse(ctx: SimContext, st: TutorialState): void {
  const me = playerOf(ctx.state);
  if (!me || !courseOn(st)) return;
  const lesson = lessonOf(st);
  if (!lesson || goalMet(ctx, st, me, lesson.goal)) {
    st.step++;
    if (lessonOf(st)) begin(ctx, st);
    else finish(ctx, st);
  }
  st.lastX = me.x;
  st.lastY = me.y;
  st.lastUp = me.alive ? 1 : 0;
}

/** The course is done: play is held, and the end is said as every mode says its own. */
function finish(ctx: SimContext, st: TutorialState): void {
  st.phase = TUTORIAL_PHASE.Done;
  st.step = lessonsOf(st.course).length;
  st.endedAt = ctx.state.time;
  st.progress = 0;
  st.marks = [];
  ctx.emit("mode", { mode: TUTORIAL_MODE, what: "end", winner: TUTORIAL_SIDE.Player, match: 1 });
}
