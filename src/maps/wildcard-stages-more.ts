/**
 * The second deal of Wildcard stages (cards 13–22): each a mirror-symmetric arena, built around what its game asks
 * of the floor — a hill to hold, cells to break out of, a maze to haunt, a street to duel down. Their frame (the ring,
 * the deployment bays, the edge lamps and signs) is wildcard-stages.ts `buildStage`'s.
 */
import { rect, type MapBuilder } from "./builder";
import { TILE_FLAG, type FloorName, type WallName } from "../sim/map-types";

export const MORE_PALETTES: readonly [FloorName, WallName, FloorName][] = [
  ["concrete", "sandbag", "asphalt"], ["paving", "sandstone", "stone"], ["planks", "plaster", "brick"],
  ["stone", "rock", "mud"], ["grass", "hedge", "gravel"], ["brick", "plaster", "planks"],
  ["concrete", "metal", "asphalt"], ["sand", "crate", "planks"], ["asphalt", "crate", "concrete"],
  ["paving", "plaster", "grass"],
];
export const MORE_LABELS = ["PROVING", "SUMMIT", "PENTHOUSE", "CRYPT", "MAZE", "CASINO", "CELL BLOCK", "SALOON", "FIREWORKS", "EMBASSY"];

/** Stage `index` (12 and on) of the circuit at (x, y): its own geometry inside the shared frame. */
export function buildMoreStage(b: MapBuilder, index: number, x: number, y: number): void {
  const [, wall, accent] = MORE_PALETTES[index - 12]!;
  const box = (dx: number, dy: number, w: number, h: number) => rect(x + dx, y + dy, w, h);
  const prop: MapBuilder["prop"] = (kind, dx, dy, opts) => b.prop(kind, x + dx, y + dy, opts);
  const block = (dx: number, dy: number, w: number, h: number, low = false) => b.block(box(dx, dy, w, h), low ? "low" : "wall", { wall, roof: accent, trim: true });
  /** A block and its mirror across the stage's middle (x = 17.5). */
  const pair = (dx: number, dy: number, w: number, h: number, low = false) => { block(dx, dy, w, h, low); block(35 - dx - w, dy, w, h, low); };
  const disc = (r0: number, r1: number) => (tx: number, ty: number) => {
    const dx = tx + .5 - (x + 17.5), dy = ty + .5 - (y + 14.5), d = Math.sqrt(dx * dx + dy * dy);
    return d >= r0 && d <= r1;
  };
  const lamps = (spots: readonly (readonly [number, number])[]) => { for (const [dx, dy] of spots) prop("lantern", dx, dy, { scale: .8 }); };
  switch (index) {
    case 12: // A firing range: sandbag lanes between staggered bunkers, a marked live-fire strip down the middle.
      pair(12, 6, 3, 3); pair(12, 20, 3, 3);
      block(15, 11, 5, 1, true); block(15, 17, 5, 1, true);
      for (const dy of [10, 18]) b.paint(box(7, dy, 21, 1), "metal");
      b.flag(box(7, 14, 21, 1), TILE_FLAG.Lane);
      for (const dx of [10, 25]) prop("barrel", dx, 14.5, { scale: .75 });
      break;
    case 13: // A summit plaza: the hill is a stone disc ringed in paint, four planters and two pillars to fight round it.
      b.paint(box(12, 9, 11, 11), "brick", disc(0, 3.6));
      b.flag(box(12, 9, 11, 11), TILE_FLAG.Bay, true, disc(0, 3.6));
      pair(11, 8, 2, 2, true); pair(11, 19, 2, 2, true);
      block(16, 4, 3, 2); block(16, 23, 3, 2);
      for (const [dx, dy] of [[14, 11.5], [21, 11.5], [14, 17.5], [21, 17.5]] as const) prop("lantern", dx, dy, { scale: .7 });
      break;
    case 14: // A penthouse: two wings with doorways onto a lounge of low sofas, a carpet down the middle.
      b.paint(box(11, 8, 13, 13), accent);
      for (const dx of [9, 25]) { block(dx, 3, 1, 9); block(dx, 18, 1, 9); }
      pair(13, 10, 2, 1, true); pair(13, 18, 2, 1, true);
      block(16, 6, 3, 2); block(16, 21, 3, 2);
      for (const dy of [5, 24]) for (const dx of [12, 23]) prop("rack", dx, dy, { scale: .8 });
      lamps([[7, 14.5], [28, 14.5], [17.5, 10], [17.5, 19]]);
      break;
    case 15: // A crypt: rows of sarcophagi between thick columns, lit only by lanterns.
      b.paint(box(10, 5, 15, 19), accent, (tx, ty) => (tx + ty) % 3 === 0);
      for (const dy of [6, 11, 17, 22]) pair(11, dy, 3, 1, true);
      block(17, 6, 1, 2); block(17, 21, 1, 2);
      pair(8, 13, 1, 3);
      lamps([[13, 8.5], [22, 8.5], [13, 20.5], [22, 20.5], [17.5, 12.5], [17.5, 16.5]]);
      break;
    case 16: // A hedge maze: tall hedges in a mirrored maze, gravel paths, a dark clearing at its heart.
      b.paint(box(7, 13, 21, 3), accent); b.paint(box(16, 4, 3, 21), accent);
      pair(8, 3, 1, 6); pair(8, 20, 1, 6);
      pair(11, 8, 5, 1); pair(11, 20, 5, 1);
      pair(13, 11, 1, 7);
      block(16, 5, 3, 1); block(16, 23, 3, 1);
      lamps([[10.5, 14.5], [24.5, 14.5], [17.5, 9.5], [17.5, 19.5], [10, 6.5], [25, 6.5], [10, 22.5], [25, 22.5]]);
      break;
    case 17: // A casino floor: card tables and bars round the wheel at the centre, pillars to break the sightlines.
      b.paint(box(13, 10, 9, 9), "metal", disc(0, 2.6));
      b.flag(box(13, 10, 9, 9), TILE_FLAG.Bay, true, disc(0, 2.6));
      pair(10, 6, 3, 2, true); pair(10, 21, 3, 2, true);
      block(15, 8, 5, 1, true); block(15, 20, 5, 1, true);
      pair(12, 13, 1, 3);
      lamps([[11.5, 9.5], [23.5, 9.5], [11.5, 19.5], [23.5, 19.5], [17.5, 6.5], [17.5, 22.5]]);
      break;
    case 18: // A cell block: roofed cells along both walls, open to a yard with two guard posts.
      for (const dx of [9, 13, 17, 21, 25]) { block(dx, 3, 1, 5); block(dx, 21, 1, 5); }
      b.cover(box(10, 3, 15, 5)); b.cover(box(10, 21, 15, 5));
      pair(11, 13, 2, 3);
      pair(15, 11, 1, 1, true); pair(15, 17, 1, 1, true);
      b.flag(box(7, 14, 21, 1), TILE_FLAG.Lane);
      lamps([[11, 5.5], [24, 5.5], [11, 23.5], [24, 23.5]]);
      break;
    case 19: // A frontier street: storefronts on both sides, boardwalks, water troughs to duck behind.
      pair(8, 3, 6, 4); pair(8, 22, 6, 4);
      block(16, 3, 3, 3); block(16, 23, 3, 3);
      for (const dy of [7, 21]) { b.paint(box(8, dy, 6, 1), accent); b.paint(box(21, dy, 6, 1), accent); }
      pair(12, 12, 2, 1, true); pair(12, 17, 2, 1, true);
      for (const dx of [10, 25]) for (const dy of [9, 20]) prop("barrel", dx, dy, { scale: .7 });
      break;
    case 20: // A fireworks yard: crate stacks in a loose ring, a marked open pad in the middle to run round.
      pair(10, 5, 2, 2); pair(14, 10, 2, 2, true); pair(14, 17, 2, 2, true); pair(10, 22, 2, 2);
      b.flag(box(15, 12, 5, 5), TILE_FLAG.Bay);
      for (const dx of [8, 27]) for (const dy of [10, 19]) prop("barrel", dx, dy, { scale: .8 });
      prop("floodlight", 8, 14.5, { rot: 0, scale: .7 });
      prop("floodlight", 27, 14.5, { rot: Math.PI, scale: .7 });
      break;
    default: // An embassy: two wings either side, a formal garden of planters and palms in the forecourt.
      b.paint(box(12, 9, 11, 11), accent);
      b.paint(box(16, 9, 3, 11), "paving");
      pair(8, 4, 4, 3); pair(8, 22, 4, 3);
      block(17, 5, 1, 2); block(17, 22, 1, 2);
      for (const [dx, dy] of [[13, 10], [20, 10], [13, 17], [20, 17]] as const) { block(dx, dy, 2, 2, true); prop("palm", dx + 1, dy + 1, { scale: .6 }); }
  }
}
