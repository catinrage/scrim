/**
 * Noise (docs/plan M14: "noise travels"): a sound something makes that others may hear, as one event — `noise`: where,
 * how far it carries (`reach`, m), who it is put down to (`by`) and what made it (`source`: an item — a noise maker —,
 * a door's or a switch's definition; `sourceId` its entity).
 *
 * - Bots hear it (sim/bot-senses.ts `hearEvent`): those within its reach who are not fighting — and are hostile to
 *   whoever made it — go and look where it came from. A heard place, never a sighting: nothing is written to their
 *   target or their team's sight.
 * - The client draws it as a ring out to its reach (ui/ui-events.ts), and plays its sound by its source's look.
 * - Walls and shut doors cut how far it is heard, as they cut every sound (sim/perception/hearing.ts) — less of one
 *   that says it is `loud`, nothing of one that is wholly so (a bell's toll).
 *
 * Anything may make one: a payload (sim/projectiles/payloads.ts `noise`), a door opened or shut (sim/doors/), a
 * switch thrown (sim/lamps/). Gunfire, footsteps and blasts keep their own events and ranges (SENSES).
 */
import * as smath from "../core/smath";
import type { SimContext } from "./context";
import { MOVE } from "./soldiers";
import type { KnownSoldier } from "./known";
import { askNoise } from "./hooks/sound";

/** A noise to make. */
export interface Noise {
  readonly x: number;
  readonly y: number;
  /** Its height over the floor (m; 0 when absent). */
  readonly z?: number;
  /** How far it carries (m): bots this near hear it. Nothing or less: silence, no event. */
  readonly reach: number;
  /** The soldier it is put down to (-1: nobody — every bot hears it). */
  readonly by: number;
  /** What made it: an item's id, a door's or a switch's definition's. */
  readonly source: string;
  /** The entity that made it (-1 when absent: none). */
  readonly sourceId?: number;
  // appended (a sound that walls do not cut: a bell's toll)
  /**
   * The share of what stands between that it defies (0..1; absent: none — the hearing rule's `loud`,
   * sim/perception/hearing.ts): 1 is heard through any wall as far as in the open.
   */
  readonly loud?: number;
  // appended (what each client may know: sim/interest/event-classes.ts)
  /**
   * How far its sound is still made out by an ear (m), where that is further than it carries to a bot: a thing made
   * to be heard (a noise maker's rattle) is played far past where a bot goes to look — as a shot's `audible` is past
   * its `reach` (sim/perception/hearing.ts SOUNDS). A server sends the noise to the players that near. Absent: as far
   * as it carries, and a little.
   */
  readonly audible?: number;
  // appended (a sound that is only a sound: a bomb's beep)
  /** False: it is heard, and a client draws no ring for it (absent: its ring is drawn, out to its reach). */
  readonly ring?: boolean;
}

/** Make `n` heard (`noise`); a reach of nothing makes no sound. */
export function makeNoise(ctx: SimContext, made: Noise): void {
  // Its hooks may make it carry further or less, or not be made (sim/hooks/sound.ts).
  const n = ctx.hooks.noise.size === 0 ? made : hookedNoise(ctx, made);
  if (!n || !(n.reach > 0)) return;
  ctx.emit("noise", {
    x: n.x,
    y: n.y,
    z: n.z ?? 0,
    reach: n.reach,
    by: n.by,
    source: n.source,
    sourceId: n.sourceId ?? -1,
    ...(n.loud !== undefined ? { loud: n.loud } : {}),
    ...(n.audible !== undefined ? { audible: n.audible } : {}),
    ...(n.ring === false ? { ring: false } : {}),
  });
}

/** `n` as the noise hooks leave it, or null: not made. */
function hookedNoise(ctx: SimContext, n: Noise): Noise | null {
  const p = askNoise(ctx, ctx.hooks.noise, { x: n.x, y: n.y, reach: n.reach, by: n.by, source: n.source, loud: n.loud ?? 0 });
  if (!p) return null;
  return { ...n, reach: p.reach, ...(p.loud !== (n.loud ?? 0) ? { loud: p.loud } : {}) };
}

/** Is `s` moving loudly — running, not walking nor creeping: the rule a footstep is loud by (sim/sim.ts `step`)? */
export const movesLoudly = (s: Readonly<Pick<KnownSoldier, "walking" | "vx" | "vy">>): boolean => !s.walking && smath.hypot(s.vx, s.vy) > MOVE.quietSpeed;
