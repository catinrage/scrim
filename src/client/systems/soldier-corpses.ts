/**
 * The bodies the fallen leave behind (the soldiers system's: client/systems/soldiers.ts): each kept a while after its
 * soldier stood up again elsewhere, then faded out; past MAX_CORPSES the oldest goes.
 *
 * A corpse is kept when its soldier respawns (its `spawn`). On a state with holes (a server sends a client only what
 * its player may know: sim/interest/) one is kept, too, when a soldier that lies dead goes out of the state, and when
 * the server says a body lies where the player sees it only now (`remains`: sim/interest/remains.ts). One kept while
 * its soldier still lay dead (`down`: that soldier, as the state last held it) is that soldier's body still — drawn
 * as one in the state is, and not aging — until the roster says the soldier is up again: from then it is the corpse
 * it would have been, had the respawn been seen.
 */
import { REMAINS_MOST } from "../../sim/interest/remains";
import { rosterRow } from "../../sim/interest/roster";
import { REMAINS_TIME } from "../../sim/summons/remains";
import type { Side } from "../../sim/teams/teams";
import type { Rgb } from "../rig/skins";
import type { KnownSoldier, KnownState } from "../../sim/known";

/**
 * How many bodies are kept, and for how long after their soldier is up again (s) — the sim's own numbers for how a
 * body lies (what raises one, what a server tells of one, go by them) —, then fading out (s).
 */
export const MAX_CORPSES = REMAINS_MOST;
export const CORPSE_TIME = REMAINS_TIME;
export const CORPSE_FADE = 2;

/** A body left behind; `B`: the body as the soldiers system draws it. */
export interface Corpse<B> {
  /** The body's key in rig/fallen.ts (the soldier and its death count). */
  key: string;
  /** Whose body it is: the soldier and its team (the fog of war shows a friend's). */
  side: Side;
  /** The life that ended there (its soldier's `deaths` then). */
  life: number;
  /**
   * The body as it fell, taken whole from its soldier: the rig that owns its fall (it plays on to its end), its
   * motion (a blast's shove, the fling of the blast that killed it), the pose drawn and its buffers.
   */
  body: B;
  /** The palette row it died in (its team look's kit) and its ring's paint; how thin its limbs' shadows are (bare bones). */
  row: number;
  ring: Rgb;
  thin: number;
  /** When it was kept (frame time): it lies CORPSE_TIME s from then. */
  at: number;
  /** Kept while its soldier still lay dead — that soldier, as it was last held —, until the roster says it is up (see the file's comment); else null. */
  down: KnownSoldier | null;
}

/** Corpse `c` is kept; past MAX_CORPSES the oldest goes. */
export function keepCorpse<B>(corpses: Corpse<B>[], c: Corpse<B>): void {
  corpses.push(c);
  cap(corpses);
}

/** No more than MAX_CORPSES lie: the oldest goes (one whose soldier lies dead still is not one of them yet). */
function cap<B>(corpses: Corpse<B>[]): void {
  let n = 0;
  let oldest = -1;
  for (let i = 0; i < corpses.length; i++) {
    const c = corpses[i]!;
    if (c.down) continue;
    n++;
    if (oldest < 0 || c.at < corpses[oldest]!.at) oldest = i;
  }
  if (n > MAX_CORPSES) corpses.splice(oldest, 1);
}

/** The body kept under `key`, taken out of the corpses (undefined: none is kept). */
export function takeCorpse<B>(corpses: Corpse<B>[], key: string): B | undefined {
  const i = corpses.findIndex((c) => c.key === key);
  return i < 0 ? undefined : corpses.splice(i, 1)[0]!.body;
}

/** How much of corpse `c` shows at `now`: all of it, then fading over its last CORPSE_FADE s. */
export const corpseFade = (c: Readonly<Corpse<unknown>>, now: number): number => Math.min(1, Math.max(0, (CORPSE_TIME + CORPSE_FADE - (now - c.at)) / CORPSE_FADE));

/** A frame: the corpses that have lain their time go; one whose soldier lies dead still, by `state`'s roster, has not begun to. */
export function ageCorpses<B>(corpses: Corpse<B>[], now: number, state: Readonly<Pick<KnownState, "roster" | "soldiers">>): void {
  let up = false;
  for (let i = corpses.length - 1; i >= 0; i--) {
    const c = corpses[i]!;
    if (c.down) {
      const row = rosterRow(state, c.side.id);
      if (!row || row.alive || row.deaths !== c.life) c.down = null;
      c.at = now;
      up ||= !c.down;
    } else if (now - c.at > CORPSE_TIME + CORPSE_FADE) corpses.splice(i, 1);
  }
  if (up) cap(corpses);
}
