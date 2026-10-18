/** Dense, symmetric service yards: covered workshops, stalls, barricades and planted courts. */
import { rect, type MapBuilder } from "./builder";
import { TILE_FLAG } from "../sim/map-types";

export function doghouseClutter(b: MapBuilder, shift: number): void {
  const box = (x: number, y: number, w: number, h: number) => rect(x, y + shift, w, h);
  const prop: MapBuilder["prop"] = (kind, x, y, opts) => b.prop(kind, x, y + shift, opts);
  // A workshop and its opposite: two open doorways, a shaded interior, roof machinery and a loading porch.
  for (const [x, y] of [[11, 19], [46, 47]] as const) {
    b.paint(box(x, y, 6, 7), "concrete");
    b.block(box(x, y, 6, 1), "wall", { wall: "metal", trim: true });
    b.block(box(x, y + 1, 1, 5), "wall", { wall: "metal", trim: true });
    b.block(box(x + 5, y + 1, 1, 3), "wall", { wall: "metal", trim: true });
    b.block(box(x + 1, y + 6, 2, 1), "low", { wall: "crate", roof: "planks" });
    b.cover(box(x + 1, y + 1, 4, 4));
    prop("awning", x + 3, y + 4.7, { scale: 1.1 });
    prop("vent", x + 2.5, y + 0.5, { scale: 0.65 });
    prop("lantern", x + 2, y + 2);
    prop("barrel", x + 1.7, y + 4.7, { scale: 0.85 });
    prop("bulkhead", x + 4, y + 1.1, { rot: Math.PI / 2 });
  }
  // Two corrugated storage containers, each with a staggered loading pallet rather than a blank sandy corner.
  for (const [x, y] of [[43, 20], [14, 50]] as const) {
    b.block(box(x, y, 7, 2), "wall", { wall: "metal", roof: "concrete", trim: true });
    b.block(box(x + 3, y + 3, 3, 1), "low", { wall: "crate", roof: "planks" });
    b.paint(box(x - 1, y + 2, 9, 3), "paving");
    b.flag(box(x, y + 2, 7, 1), TILE_FLAG.Bay);
    prop("vent", x + 2, y + 0.7, { scale: 0.6 });
    prop("barrel", x + 1, y + 3.1, { scale: 0.8 });
  }
  // Market alcoves beside both arrival lanes. Entry pads stay entirely clear (x 4–10 and 53–59).
  for (const [x, y, rot] of [[11, 30, 0], [49, 40, Math.PI]] as const) {
    b.block(box(x, y, 3, 1), "low", { wall: "crate", roof: "planks", trim: true });
    b.block(box(x, y + 1, 1, 3), "wall", { wall: "plaster", trim: true });
    b.cover(box(x + 1, y + 1, 3, 2));
    prop("awning", x + 2, y + 2, { rot, scale: 0.9 });
    prop("lantern", x + 2, y + 1.4);
    prop("barrel", x + 2, y + 3.5, { scale: 0.75 });
  }
  // Break the long crossing's firing lines, retaining broad, alternating gaps to push through.
  for (const [x, y] of [[18, 35], [42, 38], [26, 37], [34, 35]] as const) {
    b.block(box(x, y, 3, 1), "low", { wall: "sandbag", trim: true });
    b.flag(box(x - 1, y - 1, 5, 3), TILE_FLAG.Rubble | TILE_FLAG.Cracks);
  }
  // Raised planters frame the two landmarks; the narrow waist remains open between the courts.
  for (const [x, y] of [[27, 28], [35, 28], [27, 43], [35, 43]] as const) {
    b.block(box(x, y, 1, 3), "low", { wall: "sandstone", trim: true });
    b.paint(box(x + 1, y, 2, 3), "earth");
    prop("palm", x + 1.8, y + 1.5, { scale: 0.5 });
  }
  // Roof pipes, lights and drum stores fill the dead space behind the center sheds.
  for (const [x, y] of [[23, 20], [38, 51], [21, 46], [40, 26]] as const) {
    b.block(box(x, y, 2, 2), "low", { wall: "crate", roof: "planks" });
    prop("barrel", x + 2.7, y + 0.6, { scale: 0.9 });
    prop("barrel", x + 2.5, y + 1.5, { scale: 0.75 });
    b.flag(box(x - 1, y - 1, 5, 4), TILE_FLAG.Rubble);
  }
  for (const x of [19, 43]) for (const y of [18.2, 54.8]) prop("bulkhead", x, y, { rot: y < 36 ? Math.PI / 2 : -Math.PI / 2 });
}
