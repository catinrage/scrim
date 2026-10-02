/**
 * Dust Strike's lamps: the map is played at every hour, so every lane has
 * light where a town would put it, and no ground is further than a short run
 * from a lamp (tests/world-dust-strike.test.ts holds that).
 *
 *  - **Street lamps** (a pole, an arm, on from dusk): where a yard is wide
 *    or a lane broad — the two yards, outside the tunnels, Long, A Long, the
 *    market.
 *  - **Floodlights**, one a site: from a corner, across it.
 *  - **Bulkheads** on house walls where a pole would stand in the way: the
 *    streets, the alleys, the middle, the catwalk, the ground under Site A's
 *    parapet.
 *  - **Lanterns** under every roof: B's arcade, Long's gatehouse, the stalls
 *    (kit.ts `stall` hangs each its own), the tunnels' tired ones (middle.ts).
 *
 * The pit has none: its hollow is lit only by what falls into it from the
 * lamp over A Long — the darkest place a defender can wait in, by design.
 */
import type { MapBuilder } from "../builder";
import { EAST, NORTH, SOUTH, WEST } from "./kit";

/** How far off a wall's face a bulkhead is placed (m): on it, in the open tile before it. */
const FACE = 0.02;

/** A street lamp: its pole at (x, y), its arm out along `rot` (smaller than a highway's: a town lane's). */
const street = (b: MapBuilder, x: number, y: number, rot: number): void => void b.prop("streetlight", x, y, { rot, scale: 0.8 });

/** A bulkhead on the wall face at (x, y), looking `out` of it. */
const bulkhead = (b: MapBuilder, x: number, y: number, out: number): void => void b.prop("bulkhead", x, y, { rot: out });

export function lamps(b: MapBuilder): void {
  // The defenders' yard, the back alley and the yard under B's window, their street, the cross street, their middle.
  street(b, 50.4, 5.5, (3 * Math.PI) / 4);
  street(b, 41.5, 13.5, -Math.PI / 4);
  bulkhead(b, 32.5, 7 + FACE, SOUTH);
  bulkhead(b, 18.5, 6 + FACE, SOUTH);
  bulkhead(b, 43 + FACE, 17.5, EAST);
  bulkhead(b, 45.5, 26 - FACE, NORTH);
  bulkhead(b, 35 + FACE, 32.5, EAST);
  // Site B: the arcade's lanterns, the floodlight at the arcade's north end, across the court to the doors and the mouth.
  b.prop("lantern", 10, 18.5).prop("lantern", 10, 24.5);
  b.prop("floodlight", 12.4, 15.4, { rot: Math.PI / 4 });
  // Outside the tunnels, the attackers' yard.
  street(b, 29.5, 53.5, WEST);
  street(b, 26.5, 59.5, EAST);
  street(b, 48.4, 66.5, WEST);
  // The middle: bulkheads at its top, by its crates and inside its doors (no pole in a lane this narrow); the catwalk;
  // the side alley.
  bulkhead(b, 36 + FACE, 55.5, EAST);
  bulkhead(b, 43 - FACE, 46.5, WEST);
  bulkhead(b, 36 + FACE, 40.5, EAST);
  bulkhead(b, 47.5, 40 + FACE, SOUTH);
  bulkhead(b, 49 + FACE, 33.5, EAST);
  bulkhead(b, 50.5, 49 + FACE, SOUTH);
  // Site A: the floodlight in the south-west corner, across the terrace to the ramp; a lamp under the north wall.
  b.prop("floodlight", 53.5, 35.4, { rot: -Math.PI / 4 });
  bulkhead(b, 62.5, 21 + FACE, SOUTH);
  bulkhead(b, 66.5, 36 - FACE, NORTH);
  // A Long: a lamp on the east wall, a bulkhead under the parapet north of the ramp. Long: one lamp, half way.
  street(b, 83.5, 30.5, WEST);
  bulkhead(b, 73.5, 21 + FACE, SOUTH);
  street(b, 75.5, 39.5, EAST);
  // Long's gatehouse: a lantern in each doorway.
  b.prop("lantern", 77.5, 47.5).prop("lantern", 81.5, 47.5);
  // The market: lamps at the doors' side, under the north wall and along the south.
  street(b, 83.5, 55.5, WEST);
  street(b, 62.5, 49.5, SOUTH);
  street(b, 76.5, 65.5, NORTH);
}
