/**
 * Custom Bot AI Scripting API (M11: `import { bot } from "scrim"`).
 * Issue deterministic, perception-fair tactical orders and roles to bots in the match.
 * Orders live in server-only `BotBrain` state (`Soldier.bot`) and replay identically.
 */
import { N, parsed } from "./_natives";

/** High-level tactical behaviour role for a bot when patrolling out of combat. */
export type BotRole = "assault" | "defend" | "flank" | "support" | "wander";

/** Movement posture options for `bot.moveTo`. */
export interface BotMoveOptions {
  /** Move at full running speed when true (default: true); walk quietly when false. */
  readonly sprint?: boolean;
  /** Crouch while moving and arriving (default: false). */
  readonly crouch?: boolean;
}

/** Snapshot of a bot's active script-issued order. */
export type BotScriptOrder =
  | { readonly kind: "moveTo"; readonly x: number; readonly y: number; readonly sprint: boolean; readonly crouch: boolean }
  | { readonly kind: "attack"; readonly targetId: number }
  | { readonly kind: "hold"; readonly x: number; readonly y: number; readonly lookAngle?: number }
  | { readonly kind: "follow"; readonly leaderId: number; readonly distance: number };

/** Server-scripted bot command and role controller. */
export interface BotApi {
  /** Order bot `soldierId` to navigate deterministically to `(x, y)`. */
  moveTo(soldierId: number, x: number, y: number, options?: BotMoveOptions): boolean;
  /** Prioritize engaging hostile `targetId` (strictly respects perception & line-of-sight fairness). */
  attack(soldierId: number, targetId: number): boolean;
  /** Order bot `soldierId` to move to `(x, y)` and hold the position, optionally watching `lookAngle` (radians). */
  hold(soldierId: number, x: number, y: number, lookAngle?: number): boolean;
  /** Order bot `soldierId` to follow friendly `leaderId` at `distance` metres (default 3 m). */
  follow(soldierId: number, leaderId: number, distance?: number): boolean;
  /** Assign a tactical patrol role (`assault`, `defend`, `flank`, `support`, or `wander`). */
  setRole(soldierId: number, role: BotRole): boolean;
  /** Clear any active script order on bot `soldierId`. */
  clearOrder(soldierId: number): boolean;
  /** Read the current active script order on bot `soldierId`, or `null` if none. */
  getOrder(soldierId: number): BotScriptOrder | null;
  /** Read the current tactical role of bot `soldierId`, or `null` if not a bot. */
  getRole(soldierId: number): BotRole | null;
}

/** Control bots with deterministic, perception-fair tactical orders and roles. */
export const bot: BotApi = Object.freeze({
  moveTo(soldierId: number, x: number, y: number, options?: BotMoveOptions): boolean {
    return N.botDo(
      "moveTo",
      soldierId,
      JSON.stringify({
        x,
        y,
        ...(options?.sprint !== undefined ? { sprint: options.sprint } : {}),
        ...(options?.crouch !== undefined ? { crouch: options.crouch } : {}),
      }),
    );
  },
  attack(soldierId: number, targetId: number): boolean {
    return N.botDo("attack", soldierId, JSON.stringify({ targetId }));
  },
  hold(soldierId: number, x: number, y: number, lookAngle?: number): boolean {
    return N.botDo("hold", soldierId, JSON.stringify({ x, y, ...(lookAngle !== undefined ? { lookAngle } : {}) }));
  },
  follow(soldierId: number, leaderId: number, distance?: number): boolean {
    return N.botDo("follow", soldierId, JSON.stringify({ leaderId, ...(distance !== undefined ? { distance } : {}) }));
  },
  setRole(soldierId: number, role: BotRole): boolean {
    return N.botDo("setRole", soldierId, JSON.stringify({ role }));
  },
  clearOrder(soldierId: number): boolean {
    return N.botDo("clearOrder", soldierId, "");
  },
  getOrder(soldierId: number): BotScriptOrder | null {
    return parsed<BotScriptOrder | null>(N.botGet("order", soldierId), null);
  },
  getRole(soldierId: number): BotRole | null {
    return parsed<BotRole | null>(N.botGet("role", soldierId), null);
  },
});
