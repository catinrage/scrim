/**
 * Sound through the portals (the portal gun, docs/tracks/portal.md): a sound near one end of a linked pair is heard
 * at the other end as if it were behind that end's face — where the pair shows it (sim/portals/sight.ts `apparent`:
 * u along and w out from the far end is −u along and −w out from the near one), so its distance is the way through
 * and its side is the near portal's.
 *
 * The way through is open when the sound is in front of the far end with a clear line from that end's peek point,
 * and the ear is in front of the near end with a clear line to its window's spot — tiles only, as the audio's wall
 * test (sound bends round a palm's trunk or a pole). The audio plays a cue there when that way is shorter than the
 * direct one, or the direct one is walled off (audio/director.ts); a server's filter counts a sound in earshot by
 * that way too (sim/interest/ear.ts). Pure: the map and the linked pairs.
 */
import * as smath from "../../core/smath";
import { TILES_ONLY, type HeightQuery } from "../hitscan";
import { clearLine } from "../los";
import { EYE_HEIGHT } from "../types";
import { apparent, peekX, peekY, spotX, spotY } from "./sight";
import { outOf, type Link } from "./transit";

/** The window's spot is judged a little above the floor: the ear hears the opening, not the sand in front of it. */
const SPOT_Z = 0.5;

const seen = { x: 0, y: 0 };

/**
 * Where a sound at (x, y), `z` up, is heard through one of `links` by an ear at (ex, ey) — the nearest way through
 * that is open, into `out` — or false when none is.
 */
export function heardThrough(map: HeightQuery, links: readonly Link[], ex: number, ey: number, x: number, y: number, z: number, out: { x: number; y: number }): boolean {
  let best = Infinity;
  for (const l of links) {
    if (outOf(l.to, x, y) <= 0 || outOf(l.from, ex, ey) <= 0) continue;
    if (!clearLine(map, peekX(l.to), peekY(l.to), EYE_HEIGHT, x, y, z, TILES_ONLY)) continue;
    if (!clearLine(map, ex, ey, EYE_HEIGHT, spotX(l.from), spotY(l.from), SPOT_Z, TILES_ONLY)) continue;
    apparent(l, x, y, seen);
    const d = smath.hypot(seen.x - ex, seen.y - ey);
    if (d >= best) continue;
    best = d;
    out.x = seen.x;
    out.y = seen.y;
  }
  return best < Infinity;
}
