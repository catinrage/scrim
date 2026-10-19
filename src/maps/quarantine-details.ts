/** Environmental storytelling without blocking the survival loop. */
import { rect, type MapBuilder } from "./builder";

export function quarantineDetails(b: MapBuilder): void {
  // Neglected verges, drainage channels, and rusted loading aprons.
  for (const [x, y, w, h] of [[2, 11, 2, 23], [48, 11, 2, 23], [11, 2, 30, 2], [11, 42, 30, 2]]) {
    b.ground(rect(x!, y!, w!, h!), "grass");
    for (let i = 0; i < 4; i++) b.prop("palm", x! + 0.6 + (w! > 5 ? i * 7 : 0.5), y! + 0.6 + (h! > 5 ? i * 6 : 0.5), { scale: 0.65 });
  }
  for (const [x, y] of [[9, 18], [39, 27], [9, 35], [41, 10]]) b.ground(rect(x!, y!, 3, 2), "mud");
  for (const x of [10, 41]) for (const y of [19, 28]) {
    b.block(rect(x, y, 1, 2), "low", { wall: "sandbag" });
    b.prop("barrel", x + (x < 26 ? 1.8 : -0.8), y + 0.4, { scale: 0.85 });
  }
  for (const [x, y] of [[13, 18], [39, 18], [13, 28], [39, 28], [22, 9], [30, 36]]) {
    b.block(rect(x!, y!, 1, 1), "low", { wall: "crate", roof: "planks" });
    b.prop("barrel", x! + 0.9, y! + 0.2, { scale: 0.6 });
    b.prop("rack", x! + 0.4, y! + 1.3, { scale: 0.7 });
  }
  for (const [label, x, y] of [["SECTOR 09", 25.8, 18], ["MEDICAL", 16, 21.5], ["MUNITIONS", 37, 21.5], ["KEEP CLEAR", 26, 36], ["QUARANTINE", 26, 3.5]] as const) {
    b.prop("sign", x, y, { label, rot: 0, scale: 1.1 });
  }
  // Lamps have real pools of light. Small beacons mark each incoming breach.
  for (const [x, y] of [[22, 21], [30, 21], [16, 26], [37, 26], [26, 31], [26, 15]]) b.prop("lantern", x!, y!, { scale: 0.7 });
  for (const [x, y] of [[6, 7], [26, 6], [46, 7], [6, 39], [26, 39], [46, 39]]) {
    b.prop("barrel", x! - 1.2, y!, { scale: 0.8 });
    b.prop("barrel", x! + 1.2, y!, { scale: 0.8 });
    b.prop("sign", x!, y! - 2, { label: "BREACH", scale: 0.7 });
    b.prop("lantern", x!, y!, { scale: 1.2 });
  }
  for (const x of [14, 38]) b.prop("streetlight", x, 27, { scale: 0.65, rot: x < 26 ? Math.PI : 0 });
  for (const x of [11, 34]) {
    b.prop("rack", x, 36, { rot: Math.PI / 2, scale: 0.8 });
    b.prop("vent", x + 2.5, 32, { scale: 0.8 });
  }
}
