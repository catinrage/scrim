/**
 * Capture the Flag heard (the handler table is audio/cues.ts; the stings are audio/synth-ctf.ts): every `flag` event —
 * a flag taken, dropped, returned, captured — is a sting in the head, its variant by whose news it is for the local
 * player (`-good`: its side's gain; `-bad`: its loss). Everyone hears every flag's news: both flags are objective
 * markers every player knows (sim/interest/event-classes.ts), as the HUD's banner says it.
 *
 * - a flag **taken**: good when it is the other side's flag, bad when it is one's own;
 * - **dropped**: good when it is one's own (its taker fell), bad when it is the other side's (our carrier fell);
 * - **returned**: good when it is one's own, bad when it is theirs;
 * - **captured**: good when one's own side scored, bad when the other did.
 *
 * One who watches with no side (a spectator) hears every capture, take, return and drop as good news.
 */
import type { SimEventMap } from "../sim/events";
import { FLAG_NEWS } from "../sim/ctf/types";
import { makeCue as cue, type Cue, type CueWorld } from "./cue-table";

/** The sting's word for each piece of news. */
const WORD: Readonly<Record<string, string>> = {
  [FLAG_NEWS.Taken]: "take",
  [FLAG_NEWS.Dropped]: "drop",
  [FLAG_NEWS.Returned]: "return",
  [FLAG_NEWS.Captured]: "capture",
};

/** Is `e` good news for a player of team `mine` (null: no side)? */
export function goodNews(e: Readonly<SimEventMap["flag"]>, mine: number | null): boolean {
  if (mine === null || mine < 0) return true;
  const ours = e.team === mine;
  switch (e.what) {
    case FLAG_NEWS.Taken:
      return !ours;
    case FLAG_NEWS.Dropped:
    case FLAG_NEWS.Returned:
      return ours;
    default:
      return e.side === mine;
  }
}

export function flagCues(e: SimEventMap["flag"], w: CueWorld, out: Cue[]): void {
  const word = WORD[e.what];
  if (!word) return;
  const variant = `${word}-${goodNews(e, w.teamOf?.(w.localId) ?? null) ? "good" : "bad"}`;
  out.push(cue("flag", e.x, e.y, { positional: false, local: true, variant }));
}
