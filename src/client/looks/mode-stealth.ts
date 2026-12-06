/**
 * A mode's stealth instruments (docs/plan M14 "HUD": "a light gem, your own noise ring, a suspicion arc pointing at
 * each guard who is noticing you, objective markers, the alarm clock"): parts of the generic mode-HUD model
 * (client/looks/mode-huds.ts `ModeHudModel`) that a mode of sneaking fills — Heist's does (mode-hud-heist.ts) — and
 * the HUD's views print (ui/stealth-hud.ts on the screen, ui/watch-marks.ts in the world). Every part is optional: a
 * mode that leaves one out shows nothing of it, and the modes that came before leave them all out.
 *
 * What the local player may know is asked of its eye (`ModeEye`: the fog of war's own rule, and what it has seen so
 * far): a mark is made only for a guard it sees, a marker only for a thing it has seen — a HUD model never says
 * where something is that the player has no way to know of.
 */
import type { KnownSoldier } from "../../sim/known";

/** What the local player sees and has seen (client/seen-things.ts builds one from the fog of war). */
export interface ModeEye {
  /** The local eye sees soldier `s` now: the fog of war's rule (client/visibility.ts `canSeeSoldier`). */
  sees(s: Readonly<KnownSoldier>): boolean;
  /** Where entity `id` was when the local eye last saw it (m); null: it never has. */
  seen(id: number): { readonly x: number; readonly y: number } | null;
}

/** An eye that sees nothing and has seen nothing: what a model is given when nobody says what the player knows. */
export const BLIND_EYE: ModeEye = { sees: () => false, seen: () => null };

/** The light gem: how lit the local player is. */
export interface ModeGem {
  /** 0 in full dark .. 1 in a lamp's pool, a beam, or by day (`Soldier.exposure`). */
  readonly light: number;
  /** Lit enough to be seen from across a yard (the dark's rule no longer hides it): the gem burns. */
  readonly seen: boolean;
  /** One word under it: "Hidden", "Half light", "Exposed". */
  readonly word: string;
}

/** A place in the world the HUD points at, discreetly (never before the local eye has seen it). */
export interface ModeMarker {
  /** What it is, for its mark: a safe, the loot, a way out; (appended: the Tutorial) where a lesson is done. */
  readonly kind: "safe" | "loot" | "exit" | "goal";
  readonly x: number;
  readonly y: number;
  /** Small print beside it: "Safe", "Loot", "Way out". */
  readonly label: string;
}

/** One step of a job. */
export interface ModeStep {
  readonly label: string;
  readonly state: "done" | "now" | "todo";
}

/** The job in hand: its steps, the one to do now, and where that is once it has been seen. */
export interface ModeObjective {
  /** Small print over the line: "Objective". */
  readonly eyebrow: string;
  /** What to do now, as the line prints it; once it is over, how it went. */
  readonly line: string;
  /** The job's steps in order (none: the line stands alone — a guard's watch, a job that is over). */
  readonly steps: readonly ModeStep[];
  /** Where the step in hand is; null: not seen yet, or nowhere. */
  readonly marker: ModeMarker | null;
}

/** The strip across the top while the guards are roused. */
export interface ModeAlert {
  /** `alarm`: they are hunting — red, with its clock; `caution`: they are wary — quiet. */
  readonly tone: "alarm" | "caution";
  /** "Alarm", "Caution". */
  readonly title: string;
  /** "They know you are here", "The guards are wary". */
  readonly line: string;
  /** Seconds left on its clock; null: it has none. */
  readonly seconds: number | null;
}

/** What the local player carries that the job is about. */
export interface ModeCarry {
  /** "Loot". */
  readonly label: string;
  /** How many (bags on the back). */
  readonly count: number;
}

/**
 * A guard's attention, for one the local eye sees: its mark — "?" suspicious, "!" alarmed — and, while it is
 * noticing the local player, how close it is to a clear sight (the wedge that fills, from it toward the player).
 */
export interface ModeWatcher {
  /** The soldier it is over (the view follows its drawn pose by this id). */
  readonly id: number;
  /** Where it stands (m). */
  readonly x: number;
  readonly y: number;
  readonly mark: "" | "?" | "!";
  /** 0..1: how far its notice of the local player has filled; 0: it is not noticing it. */
  readonly notice: number;
}

/** Compact camera-lock / spotted warning for the local player in a security camera's beam (Heist M14). */
export interface ModeCameraLock {
  /** Lock progress (0..1). */
  readonly level: number;
  /** True once suspicion/spotted threshold is crossed. */
  readonly spotted: boolean;
  /** Short HUD warning text ("Camera lock", "Spotted"). */
  readonly label: string;
}
