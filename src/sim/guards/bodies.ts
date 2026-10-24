/**
 * A guard and a fellow out cold (Heist's takedowns: a thief's sap, content/sap.ts). Out cold itself (its statuses'
 * `senseless`), a guard's mind does nothing: it notices nobody, and what it hears while it is out it never answers.
 * Coming to, it raises the alarm where it lay — unless it was found meanwhile. Awake, a fellow it can see lying out
 * cold — seen as a thief is (sim/guards/eyes.ts: in its view, made out in the dark, nothing in the way) — is found:
 * the alarm goes up where the body lies (sim/heist/alarm.ts `reportBody`), once a body.
 */
import type { SimContext } from "../context";
import { isSenseless } from "../damage/status";
import { reportBody } from "../heist/alarm";
import { eyeOf } from "../perception/look";
import type { Soldier } from "../state";
import { friendly } from "../teams/teams";
import { noticeRate } from "./eyes";
import type { GuardDef, GuardMind } from "./types";

/**
 * Guard `s` out cold, or just come to: true while it is out (its mind does nothing this tick). The tick it comes to,
 * it raises the alarm where it lay (nothing if it was found), and what it heard while it was out is behind it.
 */
export function outCold(ctx: SimContext, s: Soldier, g: GuardMind): boolean {
  if (isSenseless(s)) {
    g.out = true;
    s.notice = 0;
    return true;
  }
  if (g.out) {
    g.out = false;
    g.heardAt = ctx.state.time;
    reportBody(ctx, s.id, s.id);
  }
  return false;
}

/** A fellow of guard `s`'s lying out cold where it can see him, not yet found: found — the alarm goes up there. True when one was. */
export function findBodies(ctx: SimContext, s: Soldier, def: GuardDef): boolean {
  let eye: ReturnType<typeof eyeOf> | null = null;
  for (const o of ctx.state.soldiers) {
    if (o.id === s.id || !o.alive || !friendly(ctx.state, s, o) || !isSenseless(o)) continue;
    eye ??= eyeOf(ctx, s);
    if (noticeRate(ctx, s, eye, o, def) > 0 && reportBody(ctx, s.id, o.id)) return true;
  }
  return false;
}
