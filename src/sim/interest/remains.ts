/**
 * The dead where they fell (docs/plan principle 6; M7 "what a player learns of an area it walks into"): a body left
 * behind is part of the place, and a player who comes to see the place sees the body lying there — though it never
 * saw it fall, and though its soldier has long stood up again elsewhere.
 *
 * A client holds a soldier's body while that soldier lies dead in its replica, and keeps it as a corpse when the
 * soldier goes (client/systems/soldiers.ts). What it cannot have is a body that fell out of its sight and whose
 * soldier has since respawned: no state of its holds that body. So the filter says it: a **`remains`** event, once,
 * when the player first sees the place — the body as it lies, nothing of how it fell. The client lays a corpse there,
 * its fall long over: no blood, no sound. And a body its client holds that something raised where the player could
 * not perceive it (sim/summons/: its `raise` never reached it) is taken away the same way, when the player sees the
 * place again (`gone`).
 *
 * The sim keeps where each soldier **last** fell (`Soldier.fell`: sim/summons/remains.ts), and a body lies on after
 * its soldier has fallen again somewhere else. So each player's knowledge keeps the falls themselves (`Fall`), noted
 * from `fell` as they happen: every body that lies in the match, for as long as one lies — REMAINS_TIME s after its
 * soldier stood up again, and no more than REMAINS_MOST of them at once: past that the oldest goes (the rule a
 * client that is sent every death keeps its corpses by: client/systems/soldier-corpses.ts). A body the player's
 * client holds that goes so is taken away at once (`gone`: how many have fallen since is everyone's to know).
 */
import type { SimWhole } from "../context";
import type { SimEventMap } from "../events";
import { viewSeesFallen } from "../perception/player";
import type { Soldier } from "../state";
import { REMAINS_TIME } from "../summons/remains";
import type { Looking } from "./kinds";

/** How many bodies left behind lie in a match at once: past it the oldest goes. */
export const REMAINS_MOST = 10;

/** A body left behind, as a player's knowledge keeps it. */
export interface Fall {
  readonly soldierId: number;
  /** The life that ended there (the soldier's `deaths` then). */
  readonly life: number;
  readonly x: number;
  readonly y: number;
  /** The way the blow that felled it went. */
  readonly angle: number;
  /** When its soldier stood up again elsewhere (the match's time; -1: it lies dead still): the body lies REMAINS_TIME s from then. */
  up: number;
  /** The player's client holds this body: it saw the soldier lie dead, or was told of the body. */
  held: boolean;
  /** Something has raised it (sim/summons/): no body lies there any more. */
  raised: boolean;
  /** More bodies have been left since than lie at once: it is gone. */
  capped: boolean;
}

function soldierOf(ctx: SimWhole, id: number): Soldier | undefined {
  for (const s of ctx.state.soldiers) if (s.id === id) return s;
  return undefined;
}

function noted(falls: readonly Fall[], id: number, life: number): boolean {
  for (const b of falls) if (b.soldierId === id && b.life === life) return true;
  return false;
}

/**
 * The bodies the player comes to know of this tick — and the ones it comes to know are gone —, each to `tell`;
 * `falls` (its knowledge's) moved on. A soldier lying dead in the player's replica is its own body there (the client
 * has it, and keeps it); a body whose soldier has stood up again, and which the client does not hold, is told of
 * when the view sees where it lies.
 */
export function learnRemains(at: Looking, falls: Fall[], tell: (body: SimEventMap["remains"]) => void): void {
  const { ctx } = at;
  const st = ctx.state;
  // Each soldier's last fall, noted once (one its soldier is up from already — a player who joined since — lies from the fall).
  for (const s of st.soldiers) {
    const f = s.fell;
    if (f && !noted(falls, s.id, f.life)) falls.push({ soldierId: s.id, life: f.life, x: f.x, y: f.y, angle: f.angle, up: s.alive || s.deaths !== f.life ? f.at : -1, held: false, raised: false, capped: false });
  }
  for (let i = falls.length - 1; i >= 0; i--) {
    const b = falls[i]!;
    const s = soldierOf(ctx, b.soldierId);
    const f = s?.fell;
    // Its soldier's last fall still (the sim's own record of it), and that soldier lying there dead?
    const last = f !== undefined && f !== null && f.life === b.life;
    if (last && f.raised) b.raised = true;
    const down = last && !s!.alive && s!.deaths === b.life;
    if (down && !b.raised) {
      // In the replica, the client has this body, and keeps it when the soldier goes.
      if (at.soldiers.has(b.soldierId)) b.held = true;
      continue;
    }
    if (!down && b.up < 0) b.up = st.time;
    if (!down && !b.capped && newer(falls, b) >= REMAINS_MOST) b.capped = true;
    const timed = down || st.time - b.up <= REMAINS_TIME;
    if (b.raised || b.capped || !timed) {
      // No body lies there now. A soldier lying dead in the replica says so itself (its `fell` is there); else one
      // the client still holds goes — at once, the oldest of too many; raised, when the player sees the place.
      if (down && at.soldiers.has(b.soldierId)) b.held = false;
      else if (b.held && timed && (b.capped || sees(at, b))) {
        b.held = false;
        tell({ soldierId: b.soldierId, life: b.life, x: b.x, y: b.y, angle: b.angle, ago: 0, gone: true });
      }
      // (Kept while it is its soldier's last fall, so that it is not noted again.)
      if (!last) falls.splice(i, 1);
      continue;
    }
    if (b.held || !sees(at, b)) continue;
    b.held = true;
    tell({ soldierId: b.soldierId, life: b.life, x: b.x, y: b.y, angle: b.angle, ago: st.time - b.up });
  }
}

/** How many bodies were left behind after `b` was (their soldiers stood up later), and lie still. */
function newer(falls: readonly Fall[], b: Readonly<Fall>): number {
  let n = 0;
  for (const o of falls) if (o.up > b.up && !o.raised) n++;
  return n;
}

/** Does the player's view see where body `b` lies? */
const sees = (at: Looking, b: Readonly<Fall>): boolean => viewSeesFallen(at.ctx, at.view, b.x, b.y, b.angle);
