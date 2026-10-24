/**
 * The Tutorial (sim/teams/mode-tutorial.ts): a guided course for one player, a lesson at a time. Each lesson is a
 * definition (LESSONS, content/tutorial.ts): what it teaches and the keys it names (the step card's: client/looks/
 * mode-hud-tutorial.ts), what it puts into the world as it begins (its stage: guns to pick up, enemies to find), and
 * what finishes it (its goal: a place reached, targets knocked down, a button pressed, items tried). A goal's kind is
 * code (goals.ts: GOALS, by kind), its numbers the lesson's — so a lesson is added as data, never as a special case.
 *
 * A course is the lessons that name it, in the registry's order (course.ts), played on the map the course is made for.
 * Its state (`TutorialState`) is the lesson in hand and how far its goal has come; the client reads it as it reads any
 * mode's state.
 */
import type { ItemId } from "../items/types";

/** The mode's id (MODES, sim/teams/modes.ts). */
export const TUTORIAL_MODE = "tutorial";

/** A place on the course (m). */
export interface CoursePoint {
  readonly x: number;
  readonly y: number;
}

/** A place a soldier stands at, facing `angle` (rad). */
export interface CourseSpot extends CoursePoint {
  readonly angle: number;
}

/** Something laid out for the player to take up with E (an item spawn: it lies there again a while after it is taken). */
export interface CourseItem extends CourseSpot {
  readonly item: ItemId;
}

/** An enemy a lesson puts in, where it stands and what it is called. */
export interface CourseBot extends CourseSpot {
  readonly name: string;
}

/**
 * What finishes a lesson (goals.ts reads it by its `kind`):
 * - `reach`: the player within `r` m of (x, y);
 * - `walk`: `metres` walked with the walk key held;
 * - `crouch`: `seconds` spent crouched;
 * - `press`: the button `button` pressed (a BUTTON name: "Reload");
 * - `down`: `count` training dummies knocked down by the player;
 * - `hit`: `count` training dummies struck by the player since the lesson began — by `source` alone when it names one
 *   (an item: "he");
 * - `carry`: the player carries `item`;
 * - `drop`: the player carries no `item`;
 * - `use`: `count` of `items` used — something one of them threw or fired is in flight, or one of them struck a target;
 * - `portal`: the player has stepped through a portal;
 * - `clear`: every enemy the lesson put in is down;
 * - `cheat`: one of the sandbox panel's cheats is on (god mode, infinite ammunition, no reloads).
 */
export type LessonGoal =
  | { readonly kind: "reach"; readonly x: number; readonly y: number; readonly r: number }
  | { readonly kind: "walk"; readonly metres: number }
  | { readonly kind: "crouch"; readonly seconds: number }
  | { readonly kind: "press"; readonly button: string }
  | { readonly kind: "down"; readonly count: number }
  | { readonly kind: "hit"; readonly count: number; readonly source?: string }
  | { readonly kind: "carry"; readonly item: ItemId }
  | { readonly kind: "drop"; readonly item: ItemId }
  | { readonly kind: "use"; readonly items: readonly ItemId[]; readonly count: number }
  | { readonly kind: "portal" }
  | { readonly kind: "clear" }
  | { readonly kind: "cheat" };

/** A key the step card shows, and what it does: the actions' keys (core/bindings.ts BINDABLE names) as the player has them. */
export interface LessonKeys {
  readonly keys: readonly string[];
  readonly label: string;
}

/** One lesson of a course (LESSONS): see the header. */
export interface LessonDef {
  readonly id: string;
  /** The course it belongs to (a TUTORIAL_COURSES id). */
  readonly course: string;
  /** The part of the course it is in, as the card's small print says it: "Move and look". */
  readonly chapter: string;
  /** What to do, in a line: "Walk to the marker". */
  readonly title: string;
  /** Why, and how, in a sentence or two. */
  readonly text: string;
  /** Exactly what passes it, in a plain line the card prints under "To pass": "Stand on the flashing gold marker." */
  readonly pass: string;
  /** The keys it names (none: the card shows none). */
  readonly keys: readonly LessonKeys[];
  readonly goal: LessonGoal;
  /** Where the HUD points while it is in hand, with its word ("Firing line"); absent: nowhere (a `reach` goal points at its place). */
  readonly marker?: CoursePoint & { readonly label: string };
  /** What it lays out as it begins: guns and kit to take up. */
  readonly lay?: readonly CourseItem[];
  /** The enemies it puts in as it begins (they fight at the course's difficulty and do not come back). */
  readonly bots?: readonly CourseBot[];
  /** Where the player comes back from here on when it falls (absent: as before). */
  readonly checkpoint?: CourseSpot;
}

/** A course (TUTORIAL_COURSES): the map it is laid out on, where the player starts, the kit its enemies carry. */
export interface CourseDef {
  readonly id: string;
  readonly name: string;
  /** The map it is played on (a MAPS id). */
  readonly map: string;
  /** What the enemies a lesson puts in carry (content/kits.ts's shape: a primary, then the rest in order). */
  readonly enemyKit: { readonly primary: ItemId; readonly rest: readonly ItemId[] };
}

/**
 * What a pack of content kept apart from the rest (Arcana: sim/content/arcana/) adds to a lesson written without it:
 * its own things laid out with the lesson's, and asked to be used before the lesson's own (content/tutorial.ts
 * `lessonsWith`) — so the lesson never names them, and stands as it is without the pack.
 */
export interface LessonExtra {
  /** The lesson it adds to (a LESSONS id). */
  readonly lesson: string;
  readonly lay?: readonly CourseItem[];
  /** Items its `use` goal asks for as well, each counting once more. */
  readonly use?: readonly ItemId[];
}

/** Where a course stands. */
export const TUTORIAL_PHASE = { Playing: 0, Done: 1 } as const;

/** The mode's state (`state.mode.state`): plain JSON, every field always present. */
export type TutorialState = {
  /** The course played (a TUTORIAL_COURSES id). */
  course: string;
  phase: number;
  /** The lesson in hand: its index in the course; the course's length once it is done. */
  step: number;
  /** When it began: s of sim time, and the sim's tick. */
  stepAt: number;
  stepTick: number;
  /** How far its goal has come: metres walked, seconds crouched, targets down, items used … */
  progress: number;
  /** What its goal has counted already (dummies' ids, items' indices in the goal's list), each once. */
  marks: number[];
  /** The enemies it put in (soldier ids). */
  bots: number[];
  /** Where the player stood last tick, and whether it was up (1) then: the way walked, a step through a portal. */
  lastX: number;
  lastY: number;
  lastUp: number;
  /** Where the player comes back (a checkpoint's), its facing; `hasCheckpoint` 0: at its team's spawn points. */
  checkX: number;
  checkY: number;
  checkAngle: number;
  hasCheckpoint: number;
  /** When the course began and ended (-1: not yet), and how often the player fell on it. */
  startedAt: number;
  endedAt: number;
  falls: number;
};
