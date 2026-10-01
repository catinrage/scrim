/**
 * The `burst` payload's status (the freeze grenade: foundation P5's areas, the taser's holds): where it went off, every
 * soldier within its radius (to the body's edge) that it reaches takes its status for its hold — the cold that
 * encases a body in ice. Reaching is the blast's one line rule (sim/projectiles/blast-reach.ts `blastReaches`: an open
 * line from the burst, `lift` m over where it went off, to the body's middle — walls and tall blocks stop it, low
 * cover does not, a little wrap round a doorway's edge), so a burst never freezes anyone past a wall. Whom: the
 * thrower always, its friends only with friendly fire on (as a blast), never a soldier inside a hull. A body that
 * resists the status (frozen already, or thawed after a freeze: its `blocks`) is not taken. Deterministic: soldiers
 * in id order, no randomness drawn. The area it leaves is the payload's (sim/projectiles/payloads.ts).
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { applyStatus } from "../damage/status";
import { friendly, type Side } from "../teams/teams";
import { LAYER } from "../world/entity";
import { blastReaches } from "./blast-reach";
import type { PayloadSource } from "./payloads";
import type { BurstPayload } from "./types";

/** Bodies within this much more than the radius are looked at (m): the widest body's radius. */
const BODY_MARGIN = 0.6;

const near: number[] = [];

/** The burst's status on everyone it reaches; its `burst` event. How many it took. */
export function burstStatus(ctx: SimContext, at: PayloadSource, p: BurstPayload): number {
  const st = ctx.state;
  const ff = st.rules.friendlyFire;
  const thrower: Side = { id: at.owner, team: at.team };
  const oz = at.z + p.lift;
  let took = 0;
  for (const id of ctx.world.near(at.x, at.y, p.radius + BODY_MARGIN, LAYER.Body, near)) {
    const s = ctx.world.soldier(id);
    if (!s || !s.alive || s.hidden) continue;
    if (!ff && s.id !== at.owner && friendly(st, thrower, s)) continue;
    if (smath.hypot(s.x - at.x, s.y - at.y) - s.radius > p.radius) continue;
    if (!blastReaches(ctx.map, at.x, at.y, oz, s.x, s.y, p.bodyZ + s.lift)) continue;
    if (applyStatus(ctx, s, p.status, 1, { source: at.item, by: at.owner, hold: p.hold, fromX: at.x, fromY: at.y })) took++;
  }
  ctx.emit("burst", { grenadeId: at.id, ownerId: at.owner, x: at.x, y: at.y, z: at.z, radius: p.radius, status: p.status, hold: p.hold, took, item: at.item, ...(at.def !== undefined ? { def: at.def } : {}) });
  return took;
}
