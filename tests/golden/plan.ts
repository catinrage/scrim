/**
 * The golden scripts' building blocks: the rules every golden sim plays with
 * (today's defaults, written out: a later change of default leaves the logs
 * alone; a rule appended later takes its default), and `Plan`, a timeline of
 * commands per soldier. Commands are the scripts' only input: like the sim,
 * the scripts compute them with smath, so they are the same in every engine
 * (tests/golden/v8.test.ts runs them under Node).
 */
import * as smath from "../../src/core/smath";
import { BUTTON, type Command } from "../../src/sim/command";
import type { CommandSet } from "../../src/sim/sim";
import type { SimRules } from "../../src/sim/state";
import { TICK_RATE } from "../../src/sim/types";

export { BUTTON };

/** Ticks in `s` seconds. */
export const sec = (s: number): number => Math.round(s * TICK_RATE);

/** The sandbox's rules when the logs were recorded (DEFAULT_RULES then), written out. */
export const GOLDEN_RULES: Partial<SimRules> = {
  godMode: false,
  infiniteAmmo: true,
  armour: false,
  botsAi: true,
  botsFire: true,
  respawnDelay: 3,
  friendlyFire: false,
  botRespawnDelay: 4,
  botFlashlights: false,
  botViewHalfWidth: 7.5 * (16 / 9),
  botViewHalfHeight: 7.5,
  windX: smath.cos(smath.atan2(0.37, 0.93)) * 2,
  windY: smath.sin(smath.atan2(0.37, 0.93)) * 2,
  visibility: 1000,
  stepHearing: 1,
  // Bots never crouched when the logs were recorded (the crouch round appended the rule, on by default).
  botsCrouch: false,
};

/** The golden rules with some changed. */
export const rules = (changes: Partial<SimRules> = {}): Partial<SimRules> => ({ ...GOLDEN_RULES, ...changes });

/** Direction (rad) from (ax, ay) to (bx, by). */
export const toward = (ax: number, ay: number, bx: number, by: number): number => smath.atan2(by - ay, bx - ax);

export type Part = Partial<Command>;
/** A command part, or one made for each tick of a segment (k: 0 on its first tick). */
export type PartOf = Part | ((k: number) => Part);

interface Segment {
  readonly id: number;
  readonly from: number;
  readonly to: number;
  readonly part: (k: number) => Part;
}

const IDLE: Command = { moveX: 0, moveY: 0, aimAngle: 0, aimDist: 8, buttons: 0, slot: -1 };

/**
 * Commands per soldier over the ticks: what each does at rest (`rest`), and
 * segments of ticks on top (`at`, `tap`), later ones overriding the fields
 * they set. A soldier with neither gets no command (a bot then thinks).
 */
export class Plan {
  private readonly bases = new Map<number, Part>();
  private readonly segments: Segment[] = [];

  /** What soldier `id` does when no segment says otherwise. */
  rest(id: number, part: Part): this {
    this.bases.set(id, part);
    return this;
  }

  /** Soldier `id` does `part` on ticks [from, from + n). Returns from + n: where the next thing can start. */
  at(id: number, from: number, n: number, part: PartOf): number {
    this.segments.push({ id, from, to: from + n, part: typeof part === "function" ? part : () => part });
    return from + n;
  }

  /** One tick of `part` (a key, an impulse). Returns the next tick. */
  tap(id: number, t: number, part: Part): number {
    return this.at(id, t, 1, part);
  }

  commands(t: number): CommandSet {
    const parts = new Map<number, Part>();
    for (const [id, base] of this.bases) parts.set(id, { ...base });
    for (const s of this.segments) if (t >= s.from && t < s.to) parts.set(s.id, { ...parts.get(s.id), ...s.part(t - s.from) });
    const out = new Map<number, Command>();
    for (const [id, part] of parts) out.set(id, { ...IDLE, ...part });
    return out;
  }
}

/** Buttons pressed for `down` ticks out of every `period` (taps). */
export const taps =
  (buttons: number, period: number, down = 1, part: Part = {}): ((k: number) => Part) =>
  (k) => ({ ...part, buttons: (part.buttons ?? 0) | (k % period < down ? buttons : 0) });
