/**
 * Who is noticing whom (docs/plan principle 6: "the server only sends a client what its player may know"; M14: "a
 * detection meter"). A guard's meter (`Soldier.notice`) shows on its body, to whoever perceives it; **whose** it is
 * of is in the guard's mind (`GuardMind.thief`), which is the server's and nobody else's. But the one it is of may
 * know: a thief reads the meter of a guard it sees as a fan opening toward it (client/looks/mode-hud-heist.ts). So
 * the sim says it to the noticed, as state of its own:
 *
 *   `Soldier.noticedBy`: the guards whose notice is of this soldier, in roster order, each with its notice
 *
 * — an owner field (sim/field-groups.ts): its player's, and nobody else's. Written here once a tick, after everything
 * has moved (`stepNoticed`), from the guards' meters as the tick left them: what a client reads of it is what the
 * meters read in the same state.
 *
 * A guard nobody thinks for — a puppet's, a test's, one whose mode has its guards stand (Heist's `guardsAi` off) —
 * has no mind to say whom its meter is of: it is taken to be of whoever it could notice that stands nearest (alive,
 * not hidden, hostile to it, and — in a heist — not caught).
 *
 * Derived state: it follows from the guards' meters and minds, and draws nothing random. The lists are kept — an
 * unchanged one is the same array with the same records, so nothing is made anew each tick and a state's patch has
 * nothing to say of it.
 */
import type { SimContext } from "../context";
import { heistOf } from "../heist/state";
import type { SimState, Soldier } from "../state";
import { hostile } from "../teams/teams";
import type { KnownSoldier } from "../known";

/** The guards whose meter is up, in roster order, and whom each one's is of (a soldier id; -1: nobody): one tick's, reused. */
const noticing: Soldier[] = [];
const whom: number[] = [];

/** Whom the meter of a guard nobody thinks for is of: the nearest it could notice (see the file's comment); -1: nobody. */
function nearestTo(st: SimState, g: Readonly<KnownSoldier>): number {
  const caught = heistOf(st)?.caught;
  let best = -1;
  let bestD = Number.POSITIVE_INFINITY;
  for (const o of st.soldiers) {
    if (!o.alive || o.hidden || !hostile(st, g, o) || caught?.includes(o.id)) continue;
    const dx = o.x - g.x;
    const dy = o.y - g.y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      best = o.id;
      bestD = d;
    }
  }
  return best;
}

/** Every soldier's `noticedBy`, from the guards' meters as they stand (see the file's comment). */
export function stepNoticed(ctx: Pick<SimContext, "state">): void {
  const st = ctx.state;
  let listed = false;
  for (const s of st.soldiers) {
    if (s.noticedBy.length > 0) listed = true;
    if (!(s.notice > 0)) continue;
    const mind = s.bot?.guard;
    noticing.push(s);
    whom.push(mind ? mind.thief : nearestTo(st, s));
  }
  // (Where no meter is up and no list holds anything — every match but a heist's — there is nothing to write.)
  if (noticing.length > 0 || listed) {
    for (const s of st.soldiers) {
      const list = s.noticedBy;
      let n = 0;
      for (let i = 0; i < noticing.length; i++) {
        if (whom[i] !== s.id) continue;
        const g = noticing[i]!;
        const had = list[n];
        if (had) {
          had.by = g.id;
          had.notice = g.notice;
        } else list.push({ by: g.id, notice: g.notice });
        n++;
      }
      if (list.length > n) list.length = n;
    }
  }
  noticing.length = 0;
  whom.length = 0;
}
