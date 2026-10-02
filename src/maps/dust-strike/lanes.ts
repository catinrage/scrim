/**
 * Dust Strike's lanes: the open grounds cut out of the town (layout.ts
 * AREAS), the walls that stand free between two of them — B's court wall,
 * the walls the middle's doors and Long's doors are in, Site A's parapet,
 * the pit's — and the gates through them, with what tells a change of level
 * (steps: kit.ts) and a door (its steel leaves folded back).
 */
import { rect, type MapBuilder } from "../builder";
import { leaf, lowWall, masonry, steps } from "./kit";
import { AREAS, GATES, PARAPET, PIT, RAMP, WINDOW_SILLS, type AreaName, type Gate, type Ground } from "./layout";

export function lanes(b: MapBuilder): void {
  walls(b);
  for (const name of Object.keys(AREAS) as AreaName[]) {
    const a: Ground = AREAS[name];
    b.ground(a, a.floor, { covered: a.covered ?? false });
  }
  for (const g of Object.values(GATES) as Gate[]) b.ground(g, g.floor, { covered: g.covered ?? false });
  levels(b);
  doors(b);
}

/** The walls that stand between two open grounds, laid before the grounds are cut (so each keeps one look along its run). */
function walls(b: MapBuilder): void {
  // B's court wall: whitewashed, a wall high — lower than the houses behind it.
  const c = AREAS.bCourt;
  b.ring({ x0: c.x0 - 1, y0: c.y0 - 1, x1: c.x1 + 1, y1: c.y1 + 1 }, "wall", { wall: "plaster", trim: true });
  // The wall the middle's doors are in, and the one between the defenders' middle and the cross street.
  masonry(b, rect(34, 36, 12, 1));
  masonry(b, rect(34, 26, 12, 1));
  // Long's gatehouse: two rows of masonry across the lane.
  masonry(b, rect(74, 46, 11, 2));
  // The wall between the catwalk and Site A.
  masonry(b, rect(52, 26, 1, 11));
}

/** Site A's terrace, its ramp and the pit: parapets and rails a body stops at, steps where the level changes. */
function levels(b: MapBuilder): void {
  // The parapet along the terrace's east edge, over A Long; the ramp climbs through its gap.
  lowWall(b, PARAPET.x, PARAPET.y0, 1, PARAPET.ramp.y0 - PARAPET.y0);
  lowWall(b, PARAPET.x, PARAPET.ramp.y1, 1, PARAPET.y1 - PARAPET.ramp.y1);
  steps(b, { x0: PARAPET.x, y0: PARAPET.ramp.y0, x1: RAMP.x1, y1: PARAPET.ramp.y1 }, "x");
  lowWall(b, RAMP.x0, RAMP.y0 - 1, RAMP.x1 - RAMP.x0, 1);
  // South of it the house under the terrace's corner comes out as far as the ramp does: its wall is the ramp's side.
  masonry(b, { x0: RAMP.x0, y0: RAMP.y1, x1: RAMP.x1, y1: AREAS.aLong.y1 });
  // The way up from the cross street, and the short way's stairs up from the middle.
  steps(b, { x0: 50, y0: AREAS.crossStreet.y0, x1: 53, y1: AREAS.crossStreet.y1 }, "x");
  steps(b, AREAS.shortStairs, "x");
  // The pit: a hollow of bare earth behind a low wall, steps down into it from Long's side.
  const p = PIT.floor;
  b.ground(p, "earth", { rubble: true });
  lowWall(b, p.x0 - 1, p.y0, 1, p.y1 - p.y0 + 1);
  lowWall(b, p.x0, p.y1, PIT.steps.x0 - p.x0, 1);
  steps(b, PIT.steps, "y");
  // The tunnels: up a flight from outside into the upper hall, down three steps into the lower way.
  steps(b, AREAS.tunnelStairs, "y", true);
  steps(b, { x0: AREAS.lowerTunnels.x0, y0: AREAS.lowerTunnels.y0, x1: AREAS.lowerTunnels.x0 + 3, y1: AREAS.lowerTunnels.y1 }, "x", true);
}

/** The doors' leaves, the window's sills. */
function doors(b: MapBuilder): void {
  // The middle's doors: a leaf folded back either side of the gap, on the attackers' side.
  const m = GATES.midDoors;
  leaf(b, AREAS.mid.x0, m.y1, m.x0 - AREAS.mid.x0, 1);
  leaf(b, m.x1, m.y1, AREAS.mid.x1 - m.x1, 1);
  // Long's doors: the gatehouse is roofed; its jambs and the pier between the pair carry the leaves.
  const w = GATES.longDoorsWest;
  const e = GATES.longDoorsEast;
  b.cover(w).cover(e);
  for (const x of [w.x0 - 1, w.x1, e.x1]) leaf(b, x, w.y1 - 1, 1, 1);
  // B's doors: a leaf either side, on the street.
  const d = GATES.bDoors;
  leaf(b, d.x1, d.y0 - 1, 1, 1);
  leaf(b, d.x1, d.y1, 1, 1);
  // B's window: a sill either side of the way through.
  for (const s of WINDOW_SILLS) b.block(s, "low", { wall: "plaster", trim: true });
}
