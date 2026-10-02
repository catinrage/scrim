/**
 * A soldier's screen (user feedback: "bots can see me when I can't"): what a player standing where it stands has in
 * view — the rules' rectangle (`botViewHalfWidth` × `botViewHalfHeight`: a 16:9 view, 15 m tall by default) centred
 * on it and leaned along its aim as the camera leans toward the cursor (a share of its aim distance, capped). Nobody
 * sees what is outside it: not a bot, not a team's sight, not the fog of war bound to its soldier. A whiteout shrinks
 * it round the same centre (`sightScale`), down to nothing at BLIND_LIMIT.
 *
 * The names keep "bot" (`botView`, `inBotView`: they began as the bots' fair vision); the screen is every soldier's.
 */
import * as smath from "../../core/smath";
import type { SimRules } from "../state";
import type { KnownSoldier } from "../known";

export const VIEW = {
  /**
   * The camera's look-ahead (client/camera.ts LOOK_AHEAD, LOOK_AHEAD_MAX; a test holds them equal): a screen leans
   * along its soldier's aim by this share of its aim distance, capped (m).
   */
  lookAhead: 0.3,
  lookAheadMax: 5,
} as const;

/** At or past this whiteout a soldier sees nothing (and a bot panics: sim/bot-blind.ts). */
export const BLIND_LIMIT = 0.5;

/** A soldier's screen: the centre of the view rectangle and its half extents (m, world axes). */
export interface BotView {
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
}

/**
 * What a player standing where `s` stands would see: the rules' view rectangle centred on it, leaned along its aim
 * like the camera leans toward the cursor (a share of the aim distance, capped).
 */
export function botView(s: Readonly<KnownSoldier>, rules: Readonly<SimRules>, out: BotView = { x: 0, y: 0, halfWidth: 0, halfHeight: 0 }): BotView {
  const lean = Math.min(VIEW.lookAhead * Math.max(0, s.aimDist), VIEW.lookAheadMax);
  out.x = s.x + smath.cos(s.aim) * lean;
  out.y = s.y + smath.sin(s.aim) * lean;
  out.halfWidth = rules.botViewHalfWidth;
  out.halfHeight = rules.botViewHalfHeight;
  return out;
}

const view: BotView = { x: 0, y: 0, halfWidth: 0, halfHeight: 0 };

/** (x, y) is on `s`'s screen (`scale` < 1: a screen shrunk by a whiteout, round the same centre). */
export function inBotView(s: Readonly<KnownSoldier>, rules: Readonly<SimRules>, x: number, y: number, scale = 1): boolean {
  botView(s, rules, view);
  return Math.abs(x - view.x) <= view.halfWidth * scale && Math.abs(y - view.y) <= view.halfHeight * scale;
}

/** Share of its screen a soldier still sees at this whiteout: 1 clear, shrinking smoothly to 0 at the limit. */
export function sightScale(amount: number): number {
  const k = Math.min(1, Math.max(0, amount / BLIND_LIMIT));
  return 1 - k * k;
}
