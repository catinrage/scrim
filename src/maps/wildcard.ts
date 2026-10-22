/** Wildcard: twenty-two isolated, authored stages in one physical map, four abreast. */
import { encodeMap, MapBuilder, rect } from "./builder";
import type { MapDef } from "../sim/map-types";
import { CARDS } from "../sim/content/wildcard";
import { buildStage } from "./wildcard-stages";

export function buildWildcard(): MapDef {
  const b = new MapBuilder(150, 3 + Math.ceil(CARDS.length / 4) * 33, 0x71dc, "gravel");
  // Solid service space prevents walking or projectiles between the individual stages.
  b.block(rect(0, 0, b.w, b.h), "tall", { wall: "concrete", roof: "metal", trim: true });
  for (const [i, card] of CARDS.entries()) {
    const x = 3 + i % 4 * 37, y = 3 + Math.floor(i / 4) * 33;
    buildStage(b, i, x, y);
    b.entity("callout", x + 17.5, y + 14.5, 0, { name: `Wildcard:${card.id}`, w: 33, h: 27 });
    for (const team of [0, 1]) {
      b.entity("callout", x + (team === 0 ? 4 : 31), y + 14.5, 0, { name: `Wildcard:${card.id}:${team}`, team, w: 4, h: 16 });
      // Engine spawns are staging only; the script always assigns this round's own eight pads.
      if (i === 0) for (let n = 0; n < 8; n++) b.spawn(team, x + (team === 0 ? 3 : 30) + n % 2, y + 8 + Math.floor(n / 2) * 3, team === 0 ? 0 : Math.PI);
    }
    for (const px of [8, 17, 26]) for (const py of [6, 14, 23]) if (b.isOpen(x + px, y + py)) b.waypoint(x + px, y + py);
  }
  return encodeMap(b, { id: "wildcard", name: "Wildcard · The Circuit", radarRange: 25, modes: ["wildcard"] });
}
export const WILDCARD = buildWildcard();
