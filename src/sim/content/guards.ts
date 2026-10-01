/**
 * The guards (sim/guards/; docs/plan M14): how well a guard watches, searches and arrests, one definition per bot
 * difficulty (the sandbox panel's Easy, Normal, Hard, Expert: `rules.botDifficulty`, or its team's).
 *
 * - **Normal**: a thief standing close in its light, in the middle of its view, is clearly seen in 0.9 s — eight
 *   metres off in 1.3 s, in the dark close by in about two and a half, at the edge of its view twice as slowly
 *   again; a third of the way there it stops and turns ("?"). It looks into what it noticed for a quarter of a
 *   minute before it gives up. Every guard answers an alarm. A thief in its taser's reach has a third of a second.
 * - **Easy**: slower to notice (1.3 s), a narrower view, quicker to forget and to give up; two guards answer an
 *   alarm; a thief in its taser's reach has most of a second.
 * - **Hard**, **Expert**: quicker (0.6 s, 0.4 s), wider, more patient, and quicker on the trigger.
 *
 * Every difficulty perceives by the same rules as everyone (sim/perception/): it sees only what is on its screen and
 * lit or near, hears only what reaches its ears, and tases only a thief it clearly sees.
 *
 * APPEND-ONLY, like every content list.
 */
import type { GuardDef } from "../guards/types";

export const GUARD_EASY: GuardDef = {
  id: "easy",
  name: "Easy",
  fov: 1.0,
  centre: 0.35,
  edge: 0.35,
  near: 1.2,
  time: 1.3,
  dark: 0.2,
  close: 3,
  reach: 13,
  far: 0.3,
  crouched: 0.6,
  drain: 0.5,
  mark: 0.45,
  wary: 1.3,
  alarmed: 2,
  pause: 1,
  look: 2.5,
  giveUp: 9,
  responders: 2,
  search: 1.6,
  taseDelay: 0.7,
  turnRate: 3.5,
};

export const GUARD_NORMAL: GuardDef = {
  id: "normal",
  name: "Normal",
  fov: 1.15,
  centre: 0.4,
  edge: 0.45,
  near: 1.6,
  time: 0.9,
  dark: 0.3,
  close: 3,
  reach: 14,
  far: 0.35,
  crouched: 0.7,
  drain: 0.35,
  mark: 0.35,
  wary: 1.5,
  alarmed: 2.5,
  pause: 0.7,
  look: 3,
  giveUp: 14,
  responders: 8,
  search: 1.2,
  taseDelay: 0.35,
  turnRate: 6,
};

export const GUARD_HARD: GuardDef = {
  id: "hard",
  name: "Hard",
  fov: 1.25,
  centre: 0.45,
  edge: 0.5,
  near: 2,
  time: 0.6,
  dark: 0.35,
  close: 3.5,
  reach: 15,
  far: 0.4,
  crouched: 0.8,
  drain: 0.25,
  mark: 0.3,
  wary: 1.6,
  alarmed: 3,
  pause: 0.5,
  look: 3.5,
  giveUp: 18,
  responders: 8,
  search: 1.1,
  taseDelay: 0.25,
  turnRate: 7.5,
};

export const GUARD_EXPERT: GuardDef = {
  id: "expert",
  name: "Expert",
  fov: 1.35,
  centre: 0.5,
  edge: 0.55,
  near: 2.4,
  time: 0.4,
  dark: 0.4,
  close: 4,
  reach: 16,
  far: 0.45,
  crouched: 0.85,
  drain: 0.2,
  mark: 0.25,
  wary: 1.8,
  alarmed: 3.5,
  pause: 0.4,
  look: 4,
  giveUp: 24,
  responders: 8,
  search: 1,
  taseDelay: 0.15,
  turnRate: 9,
};

/** The guards, in the difficulties' order. */
export const GUARD_DEFS: readonly GuardDef[] = [GUARD_EASY, GUARD_NORMAL, GUARD_HARD, GUARD_EXPERT];
