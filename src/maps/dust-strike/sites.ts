/**
 * Dust Strike's two sites, each a screen wide (15 × 15), each with cover to
 * be played round — never one that settles a fight by itself:
 *
 *  - **Site A**, the terrace: sunlit paving behind its parapet. A long stack
 *    of crates stands across its middle (pallets at its east end hide only
 *    one who crouches), a low wall faces the ramp's head, more stacks stand
 *    in the two east corners and by the short way's head. Whoever plants
 *    behind the long stack is hidden from the ramp or from the short way,
 *    not both.
 *  - **Site B**, the walled court: an arcade along its west wall (shade,
 *    lanterns, awnings between its pillars — Dust Yard's), the well under a
 *    palm in its north-east, crates in its middle, sandbags facing the
 *    tunnels' mouth, a low wall inside its doors.
 *
 * On each the square where the bomb may be planted is laid in dark setts, a
 * yellow line painted round it and its letter in white (layout.ts SITES).
 */
import { TILE_FLAG } from "../../sim/map-types";
import { colonnade, parkingBay, rect, type MapBuilder, type Rect } from "../builder";
import { crates, lowWall, pallet, sandbags } from "./kit";
import { AREAS, SITES } from "./layout";

/** The sites' letters, five tiles by five ('#': a painted tile). */
const LETTERS = {
  A: [".###.", "#...#", "#####", "#...#", "#...#"],
  B: ["####.", "#...#", "####.", "#...#", "####."],
} as const;

/**
 * Lay a site's square: dark setts in the pale paving (so the square reads from above), the yellow line round it, and
 * its letter — its top-left tile at (x, y) — in pale slabs painted white.
 */
function mark(b: MapBuilder, zone: Rect, letter: keyof typeof LETTERS, x: number, y: number): void {
  b.paint(zone, "stone");
  parkingBay(b, zone);
  // The letter: pale slabs among the setts, painted white — so it reads where the paint has worn, too.
  LETTERS[letter].forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] !== "#") continue;
      b.paint(rect(x + i, y + j, 1, 1), "paving");
      b.flag(rect(x + i, y + j, 1, 1), TILE_FLAG.Paint, true, (tx, ty) => b.isOpen(tx, ty));
    }
  });
}

export function siteA(b: MapBuilder): void {
  mark(b, SITES.A, "A", 55, 23);
  // The long stack across the terrace's middle, pallets at its east end.
  crates(b, 58, 29, 4, 2);
  pallet(b, 62, 29, 2, 2);
  // The low wall facing the ramp's head, three tiles in.
  lowWall(b, 64, 25, 1, 3);
  // The corners toward Long: a stack against the parapet north of the ramp, one against the south wall.
  crates(b, 66, 21, 2, 2);
  crates(b, 65, 33, 2, 1);
  pallet(b, 67, 33);
  // By the short way's head, and under the north wall where the steps from the cross street come up.
  crates(b, 55, 30, 1, 2);
  crates(b, 58, 21);
  pallet(b, 59, 21);
  b.prop("barrel", 62.6, 34.5).prop("barrel", 53.5, 26.5);
  b.prop("palm", 54.5, 27.6, { scale: 1.05 });
  b.waypoint(57, 27).waypoint(63, 23).waypoint(63, 32).waypoint(55, 33);
}

export function siteB(b: MapBuilder): void {
  const c = AREAS.bCourt;
  // The arcade along the west wall: three tiles of shade, a pillar every third, awnings between them.
  colonnade(b, rect(c.x0, c.y0, 3, c.y1 - c.y0), { floor: "paving", side: "e", every: 3, first: 2, wall: "sandstone" });
  for (let y = c.y0; y < c.y1; y++) if (b.isOpen(c.x0 + 2, y)) b.prop("awning", c.x0 + 2.5, y + 0.5);
  b.prop("barrel", 9.5, 15.5).prop("barrel", 9.6, 28.5);
  pallet(b, 9, 21, 1, 2, true);
  mark(b, SITES.B, "B", 12, 18);
  // In the middle: a stack, a crate beside it.
  crates(b, 17, 21, 2, 2);
  pallet(b, 19, 22);
  // Facing the tunnels' mouth: sandbags; inside the doors: a low wall; in the corner by the mouth: a stack.
  sandbags(b, 15, 26, 3, 1);
  lowWall(b, 21, 25, 1, 3);
  crates(b, 22, 28, 2, 2);
  // The well under its palm, by the window.
  b.ground(rect(20, 15, 3, 3), "stone");
  b.prop("well", 21.5, 16.5);
  b.prop("palm", 22.4, 20.2, { scale: 1.1 });
  b.prop("barrel", 15.5, 15.4).prop("barrel", 16.3, 15.6);
  b.waypoint(15, 20).waypoint(21, 22).waypoint(16, 27).waypoint(10, 19);
}
