import { control } from "./hooks/control";
/**
 * Stance (the crouch round): standing or crouched, and the heights, speed,
 * stride and steadiness that follow from it.
 *
 * A soldier crouches while the Crouch button is held (BUTTON.Crouch; the
 * client turns a toggle into a held button, client/controls.ts).
 * `Soldier.crouch` runs from 0 (standing) to 1 (crouched) and back over
 * CROUCH.time, a tick at a time, and everything below follows the amount — a
 * soldier half way down is half way in between:
 *
 * - **Heights**: the eye 1.6 → 0.75 m, the chest 1.2 → 0.65 (and what is
 *   held there: the muzzle, the blade, the hand a grenade leaves), the body's
 *   top 1.8 → 0.9 — each from where its feet are (`Soldier.lift`: 0 on the
 *   floor, a deck's height on a platform, a ring's in a hull): `eyeHeight`,
 *   `chestHeight` and `throwHeight` add it. Sight is eye to eye (sim/los.ts `soldiersSee`), bullets chest
 *   to chest (sim/hitscan.ts `traceShot`), under the one line rule. Standing,
 *   every height is over a low wall (0.95 m): a soldier sees and shoots over
 *   it. Crouched, every one is under it — crouch cover, as in CS: pressed
 *   against a low wall a crouched soldier neither sees nor is seen by what is
 *   beyond it, his rounds go into it and so do those aimed at him; he stands
 *   up to fight over it. Further back from the wall the line rule decides, as
 *   geometry says.
 * - **Speed**: CROUCH.speed of the item's run speed, walking or not — no
 *   running, and never fast enough for a loud step (MOVE.quietSpeed).
 * - **Stride**: shorter steps (CROUCH.stride).
 * - **Steadiness**: the spread cone's base and its bloom × CROUCH.spread.
 *
 * At 0 every number is exactly the standing one (a drop of 0 is subtracted,
 * a factor of 1 multiplied), so a standing soldier's sim is today's to the
 * bit (tests/golden/).
 *
 * The numbers are the soldier's actor's (foundation P6b: ACTORS,
 * content/actors.ts `stance`): a function given a soldier reads its actor's
 * (`Soldier.actor`; sim/teams/actors.ts), one given only an amount the
 * default soldier's — every soldier is one today. CROUCH is the soldier's.
 */
import { BUTTON, hasButton, type Command } from "./command";
import type { SimContext } from "./context";
import type { Soldier } from "./state";
import { SOLDIER_STANCE, stanceOf, type HasActor } from "./teams/actors";
import type { StanceDef } from "./teams/types";
import { TICK_DT } from "./types";
import type { KnownSoldier } from "./known";
import { swimming, WATER_RULES } from "./water";

/**
 * The soldier's crouch (its actor's `stance.crouch`): seconds to go all the way down or up (0.18); how far each
 * height comes down in a full crouch (m: the eye 1.6 → 0.75, the chest 1.2 → 0.65, the top 1.8 → 0.9); top speed
 * crouched as a share of the item's run speed, walking or not (0.34: about a third); metres per footstep crouched
 * (0.55; MOVE.stride standing); the spread cone's base and bloom as a share of standing (0.6; the moving penalty
 * never applies: too slow).
 */
export const CROUCH: StanceDef["crouch"] = SOLDIER_STANCE.crouch;

/** The top of a standing body (m): what a line at its height or below meets (the soldier's). */
export const BODY_TOP = SOLDIER_STANCE.top;

/**
 * Anything with a stance: how far down it is, the actor it stands as (absent: a soldier) — and how high its feet are
 * (`Soldier.lift`: on a platform's deck, up in a hull's ring; absent: on the floor).
 */
export type Stanced = Readonly<Pick<KnownSoldier, "crouch">> & HasActor & { readonly lift?: number; readonly water?: number };

/** How far down a soldier is: 0 standing .. 1 crouched. */
export const crouchOf = (s: Readonly<Pick<KnownSoldier, "crouch">>): number => s.crouch;

/** Is it (on its way) down: past half way? What the HUD and the bots call crouched. */
export const isCrouched = (s: Readonly<Pick<KnownSoldier, "crouch">>): boolean => s.crouch >= 0.5;

/** The eye height at crouch amount `c` (m): EYE_HEIGHT standing, exactly (`st`: a stance; the soldier's by default). */
export const eyeAt = (c: number, st: StanceDef = SOLDIER_STANCE): number => st.eye - st.crouch.eyeDrop * c;
/** The chest height at crouch amount `c` (m): AIM_HEIGHT standing, exactly. Rounds leave from it and are aimed at it. */
export const chestAt = (c: number, st: StanceDef = SOLDIER_STANCE): number => st.chest - st.crouch.chestDrop * c;
/** The top at crouch amount `c` (m): BODY_TOP standing. */
export const topAt = (c: number, st: StanceDef = SOLDIER_STANCE): number => st.top - st.crouch.topDrop * c;
/** How far below its standing height what is held at the chest is (m): the muzzle, the blade, the throwing hand. 0 standing. */
export const heldDropAt = (c: number, st: StanceDef = SOLDIER_STANCE): number => st.crouch.chestDrop * c;

/**
 * How high its eyes are over the floor under it (m): its stance's, from where its feet are — a soldier on a deck 1.2 m
 * up looks from 2.8 m, over a 2.2 m wall, and is looked at there (the one line rule, both ways). On the floor a lift
 * of 0 is added: exactly its stance's.
 */
export const eyeHeight = (s: Stanced): number => (swimming(s) ? WATER_RULES.swimEye : eyeAt(s.crouch, stanceOf(s)) + (s.lift ?? 0));
/** How high its chest is over the floor (m): where its rounds leave from, from where its feet are (as `eyeHeight`). A swimmer's shoulders. */
export const chestHeight = (s: Stanced): number => (swimming(s) ? WATER_RULES.swimChest : chestAt(s.crouch, stanceOf(s)) + (s.lift ?? 0));
/** How tall its body stands from its feet (m): its stance's alone — what reads it adds where its feet are. A swimmer's head. */
export const bodyTop = (s: Stanced): number => (swimming(s) ? WATER_RULES.swimTop : topAt(s.crouch, stanceOf(s)));
export const heldDrop = (s: Stanced): number => heldDropAt(s.crouch, stanceOf(s));

/**
 * One tick of a living soldier's stance, before it moves: toward crouched
 * while Crouch is held, toward standing when not, its crouch's time end to end.
 * The button going down or up emits `stance`. `down`: it goes down whatever
 * its button says (a stun drops it to its knees: sim/soldier-step.ts `stepHeld`).
 */
export function stepStance(ctx: SimContext, s: Soldier, cmd: Command, down = false): void {
  const want = hasButton(cmd.buttons, BUTTON.Crouch);
  const rate = TICK_DT / stanceOf(s).crouch.time;
  // Planting something (a deploy's channel: a mine in the dirt, a box on a wall's foot) is done kneeling (Phase 5).
  const desired = want || down || kneels(s) ? Math.min(1, s.crouch + rate) : Math.max(0, s.crouch - rate);
  const next = proposedStance(ctx, s, desired);
  if (want !== hasButton(s.buttons, BUTTON.Crouch) && (next !== s.crouch || desired === s.crouch)) ctx.emit("stance", { soldierId: s.id, crouch: ctx.hooks.stanceChange.size && next !== s.crouch ? next > s.crouch : want, x: s.x, y: s.y });
  s.crouch = next;
}

/** The channels done kneeling: a deployable planted (sim/items/deploy.ts), a building built, mended or taken down (sim/build/labour.ts). */
const KNEELING: ReadonlySet<string> = new Set(["deploy", "build", "repair", "dismantle"]);

/** It kneels whatever its button says: its hands are at one of the channels done on a knee. */
const kneels = (s: Readonly<Pick<KnownSoldier, "busy">>): boolean => s.busy !== null && KNEELING.has(s.busy.what);

/** Top speed `top` (m/s: running or walking with the item in hand) as the stance allows: down to its crouch's `speed` of `run`. */
export function stanceSpeed(s: Stanced, top: number, run: number): number {
  const c = s.crouch;
  if (c <= 0) return top;
  return Math.min(top, top + (run * stanceOf(s).crouch.speed - top) * c);
}

/** Metres per footstep at this stance (`stride` standing). */
export function strideOf(s: Stanced, stride: number): number {
  const c = s.crouch;
  return c <= 0 ? stride : stride + (stanceOf(s).crouch.stride - stride) * c;
}

/** The share of its standing spread (base and bloom) a soldier fires with: 1 standing, its crouch's `spread` crouched. */
export function steadiness(s: Stanced): number {
  const c = s.crouch;
  return c <= 0 ? 1 : 1 - (1 - stanceOf(s).crouch.spread) * c;
}

/**
 * Where a soldier's grenade leaves its hand (m): `standing` (THROW.height) less
 * the stance's drop, so the client's arc (sim/projectiles/projectile.ts throwArc) and the
 * throw agree: pass it as `Thrower.z`.
 */
export const throwHeight = (s: Stanced, standing: number): number => standing - heldDrop(s) + (s.lift ?? 0);

/** Back on its feet (a respawn). */
export function resetStance(s: Soldier): void {
  s.crouch = 0;
}

/** Shared by on-foot and seated crouching. Forced rigid status holds do not call it. */
export function proposedStance(ctx: SimContext, s: Soldier, next: number): number {
  if (next === s.crouch || ctx.hooks.stanceChange.size === 0) return next;
  const p = control(ctx, "stanceChange", { soldierId: s.id, from: s.crouch, to: next });
  return p ? Math.min(1, p.to) : s.crouch;
}
