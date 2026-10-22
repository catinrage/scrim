/** Doghouse: 96 sealed item cells and a compact symmetric arena. Rules live in the server script. */
import { encodeMap, MapBuilder, rect } from "./builder";
import { TILE_FLAG, type MapDef } from "../sim/map-types";
import { doghouseArena } from "./doghouse-arena";

export function buildDoghouse(): MapDef {
  // Eight rows of sealed three-tile lanes: spawn, item, then the yellow deployment pad.
  const b = new MapBuilder(63, 57, 0xd096, "gravel");
  b.ring(rect(0, 0, 63, 57), "tall", { wall: "concrete", trim: true });
  for (let row = 0; row < 8; row++) for (let col = 0; col < 12; col++) {
    const x = 7 + col * 4, y = 1 + row * 2, team = col < 6 ? 0 : 1;
    b.ground(rect(x, y, 5, 3), "concrete");
    b.ring(rect(x, y, 5, 3), "tall", { wall: team === 0 ? "plaster" : "metal", trim: true });
    b.paint(rect(x + 1, y + 1, 3, 1), "paving");
    b.flag(rect(x + 3, y + 1, 1, 1), TILE_FLAG.Bay);
    b.spawn(team, x + 1, y + 1, 0);
    b.prop("sign", x + 1.5, y + 0.55, { label: row === 0 && col === 0 ? "C4" : String(team * 48 + row * 6 + col % 6 + 1).padStart(2, "0"), rot: Math.PI / 2, scale: 0.8 });
    b.prop("bulkhead", x + 3.5, y + 0.55, { rot: Math.PI / 2, scale: 0.6 });
  }
  doghouseArena(b, 0);
  return encodeMap(b, { id: "doghouse", name: "Doghouse", radarRange: 33, modes: [] });
}
export const DOGHOUSE = buildDoghouse();
