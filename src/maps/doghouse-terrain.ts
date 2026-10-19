/** Surface storytelling without changing the arena's collision, routes or arrival pads. */
import { noise2, rect, type MapBuilder } from "./builder";

export function doghouseTerrain(b: MapBuilder, shift: number): void {
  const box = (x: number, y: number, w: number, h: number) => rect(x, y + shift, w, h);
  // Reclaimed brick courts around the two landmarks, edged by the existing limestone and raised planters.
  for (const y of [27, 42]) b.paint(box(27, y, 10, 5), "brick");
  b.paint(box(29, 28, 5, 4), "stone");
  b.paint(box(30, 43, 3, 3), "grass");
  for (const [x, y] of [[27, 28], [35, 28], [27, 43], [35, 43]] as const) {
    b.paint(box(x + 1, y, 2, 3), "grass");
    b.paint(box(x + 1, y + 1, 1, 1), "mud");
  }
  // Steel decking inside the two workshops and on their loading aprons. Existing bay paint remains on top.
  for (const [x, y] of [[11, 19], [46, 47]] as const) b.paint(box(x, y, 6, 7), "metal");
  for (const [x, y] of [[43, 22], [14, 52]] as const) b.paint(box(x, y, 7, 2), "metal");
  // Irrigated corner gardens: rounded turf with sandy, ragged margins rather than giant green rectangles.
  for (const x of [7, 56]) for (const y of [22, 51]) {
    const garden = box(x - 3, y - 4, 6, 8);
    b.paint(garden, "grass", (tx, ty) => {
      const dx = (tx + 0.5 - x) / 3;
      const dy = (ty + 0.5 - y - shift) / 4;
      return dx * dx + dy * dy < 0.8 + noise2(tx, ty, 2, b.seed + 73) * 0.35;
    });
    b.paint(box(x - 1, y - 1, 2, 2), "mud");
  }
  // Worn wet earth beside the drum stores: mirror the shapes, keeping both teams' routes equivalent.
  for (const [cx, cy] of [[19, 29], [44, 44]] as const) {
    b.paint(box(cx - 3, cy - 2, 6, 4), "mud", (tx, ty) => {
      if (b.floorAt(tx, ty) !== "sand") return false;
      const dx = (tx + 0.5 - cx) / 3;
      const dy = (ty + 0.5 - cy - shift) / 2;
      return dx * dx + dy * dy < 0.8 + noise2(tx, ty, 2, b.seed + 91) * 0.3;
    });
  }
}
