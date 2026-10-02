/**
 * The mark payload (light and shadow: a spirit's orb settling over a head — `MarkPayload`, sim/projectiles/types.ts):
 * the living soldier it struck takes each of the payload's statuses, held as long as the payload says, dosed by
 * whoever launched it (a status that is someone's — `spotted` — is theirs). Striking nobody, or one who has died,
 * nothing happens. A `mark` event says who, by whom, and for how long (the longest hold of those that took).
 */
import type { SimContext } from "../context";
import { applyStatus } from "../damage/status";
import type { PayloadSource } from "./payloads";
import type { MarkPayload } from "./types";

export function mark(ctx: SimContext, at: PayloadSource, payload: MarkPayload): void {
  const s = at.body === undefined ? undefined : ctx.world.soldier(at.body);
  if (!s || !s.alive) return;
  let took = 0;
  let hold = 0;
  for (const m of payload.statuses) {
    if (!applyStatus(ctx, s, m.status, 1, { source: at.item, by: at.owner, hold: m.hold, fromX: at.x, fromY: at.y })) continue;
    took++;
    hold = Math.max(hold, m.hold);
  }
  ctx.emit("mark", { sourceId: at.id, targetId: s.id, owner: at.owner, item: at.item, def: at.def ?? "", x: s.x, y: s.y, z: at.z, took, hold });
}
