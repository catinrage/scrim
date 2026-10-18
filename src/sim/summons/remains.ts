/**
 * Bodies (`Soldier.fell`: sim/summons/types.ts `Fallen`): where each soldier last fell, kept for REMAINS_TIME s for
 * something to raise (a `raise` action: sim/items/raise.ts) — through its respawn: the body stays where it fell, as a
 * client keeps drawing it (client/systems/soldiers.ts: its corpses, as long). A summon leaves none: its bones are no
 * body.
 *
 * Where a body **is**, for whoever aims at it: where it stood as it fell — it lies along the blow from there, within
 * a couple of metres whichever way the floor let it fall (the client lays it out: rig/fall-room.ts). So "near the
 * aim" is measured to that point, generously (an action's `reach`).
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { canSeePoint } from "../perception";
import type { Soldier } from "../state";
import { hostile } from "../teams/teams";
import type { Fallen } from "./types";
import type { KnownSoldier } from "../known";

/** s a body lies where it fell for something to raise it. */
export const REMAINS_TIME = 30;
/** How high over the floor (m) a body is judged seen. */
const BODY_Z = 0.3;

/** `victim` has just fallen to a blow that travelled along `angle` (its death is counted): its body lies there. */
export function noteFall(ctx: Pick<SimContext, "state">, victim: Soldier, angle: number): void {
  victim.fell = victim.summon ? null : { x: victim.x, y: victim.y, angle, life: victim.deaths, at: ctx.state.time, raised: false };
}

/** The body `s` left, while it still lies there: not raised, not too long ago. */
export function bodyOf(ctx: { readonly state: { readonly time: number } }, s: Readonly<Pick<KnownSoldier, "fell">>): Fallen | null {
  const f = s.fell;
  return f && !f.raised && !f.consumed && ctx.state.time - f.at <= REMAINS_TIME ? f : null;
}

/** Why a body cannot be raised (a refusal's reason), or that it can. */
export type BodyRefusal = "body" | "range" | "unseen" | "blocked";

/** What `bodyFor` found: whose body, or why none. */
export interface BodyFound {
  soldier: Soldier | null;
  why: BodyRefusal | null;
}

/**
 * The body `by` means with its aim on (x, y): the nearest to that point of the bodies within `reach` m of it —
 * enemies' only —, if it lies within `range` m of `by`, on a floor a body can stand on, where `by` sees it. Else why
 * not (`why`): no body there ("body"), too far ("range"), out of sight ("unseen"), something stands built on it
 * ("blocked"). Deterministic: the roster's order breaks a tie. Into `out`.
 */
export function bodyFor(ctx: SimContext, by: Readonly<KnownSoldier>, x: number, y: number, reach: number, range: number, out: BodyFound): BodyFound {
  out.soldier = null;
  out.why = "body";
  let best = reach;
  for (const o of ctx.state.soldiers) {
    const f = bodyOf(ctx, o);
    if (!f || !hostile(ctx.state, by, o)) continue;
    const d = smath.hypot(f.x - x, f.y - y);
    if (d > best || (d === best && out.soldier)) continue;
    best = d;
    out.soldier = o;
  }
  const f = out.soldier?.fell;
  if (!f) return out;
  out.why = smath.hypot(f.x - by.x, f.y - by.y) > range ? "range" : ctx.map.isSolid(Math.floor(f.x), Math.floor(f.y)) ? "blocked" : canSeePoint(ctx, by, f.x, f.y, BODY_Z) ? null : "unseen";
  if (out.why !== null) out.soldier = null;
  return out;
}
