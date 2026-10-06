/**
 * Whose news a flag's doings are (the audio's stings, audio/cues-ctf.ts; the HUD's headlines, ui/ctf-model.ts): good
 * for a player of team `mine` when the other side's flag is taken, its own is down or home again, or its own side
 * scored — bad the other way round. One who has no side (a spectator) hears and reads everything as good news.
 */
import { FLAG_NEWS } from "../../../sim/ctf/types";
import type { SimEventMap } from "../../../sim/events";

/** Is flag event `e` good news for a player of team `mine` (null, or below 0: no side)? */
export function goodNews(e: Readonly<Pick<SimEventMap["flag"], "what" | "team" | "side">>, mine: number | null): boolean {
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
