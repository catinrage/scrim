/**
 * The sandbox's tools that act on one soldier and nothing else (sim/actions.ts `teleport`, `god`): kept out of
 * sim/sim.ts, which only routes the action here.
 *
 * - **teleport**: the soldier stands at a point, at rest.
 * - **god** (CS's `god` under sv_cheats): the soldier's own god mode — nothing hurts it (sim/damage/damage.ts reads
 *   it beside the match's `rules.godMode`), and nobody else's changes. A bot's is never set; the field is absent
 *   while it is off, so a soldier that never had it hashes and sends as before.
 */
import type { GodAnswer } from "./actions";
import type { Soldier } from "./state";

/** Soldier `s` (undefined: nobody) moved to (x, y), at rest. False: nobody. */
export function teleport(s: Soldier | undefined, x: number, y: number): boolean {
  if (!s) return false;
  s.x = x;
  s.y = y;
  s.vx = 0;
  s.vy = 0;
  return true;
}

/** Soldier `s`'s own god mode set (`on`), or flipped (absent): what it is now — "refused" for nobody, or a bot. */
export function setGod(s: Soldier | undefined, on?: boolean): GodAnswer {
  if (!s || s.isBot) return "refused";
  const now = on ?? s.god !== true;
  if (now) s.god = true;
  else delete s.god;
  return now ? "on" : "off";
}

/** Does soldier `s` take no harm by its own god mode? */
export const ownGod = (s: Pick<Soldier, "god" | "isBot">): boolean => s.god === true && !s.isBot;
