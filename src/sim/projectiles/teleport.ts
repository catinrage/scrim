/**
 * The `teleport` payload (sim/projectiles/payloads.ts): whoever threw what went off jumps to where it went off — a
 * rift dagger's second press. A jump under the jumps' rules (sim/warp.ts): only the living, only where there is room
 * for a body (there, or pushed out to room within the payload's `nudge`), out of a seat first; it keeps its velocity
 * and its facing. What stops it is said (`warpFail`: "gone", "no-room", "seated") and nothing moves.
 *
 * It lands on the floor under where the thing is: one lying on a crate or a low wall puts its thrower down beside it,
 * when that is near enough; one on a roof, or flying over one, takes nobody up there (no room).
 */
import type { SimContext } from "../context";
import { onRoof } from "../roofs";
import type { Soldier } from "../state";
import { roomNear, unseat, warpFail, warpSoldier } from "../warp";
import type { PayloadSource } from "./payloads";
import type { TeleportPayload } from "./types";

const HOW = "teleport";
const spot = { x: 0, y: 0 };

/** The soldier a teleport at `at` is for and where it would land (into `spot`); null, with the reason said, when it cannot be. */
function landing(ctx: SimContext, at: PayloadSource, payload: TeleportPayload): Soldier | null {
  const s = ctx.world.soldier(at.owner);
  if (!s || !s.alive) {
    warpFail(ctx, at.owner, HOW, at.item, "gone", at.x, at.y, at.z);
    return null;
  }
  if (onRoof(ctx.map, at.x, at.y, at.z) || !roomNear(ctx, at.x, at.y, s.radius, payload.nudge, spot)) {
    warpFail(ctx, s.id, HOW, at.item, "no-room", at.x, at.y, at.z);
    return null;
  }
  return s;
}

/** Could a teleport at `at` take its thrower there now? Says why not (`warpFail`). */
export function teleportReady(ctx: SimContext, at: PayloadSource, payload: TeleportPayload): boolean {
  return landing(ctx, at, payload) !== null;
}

/** The `teleport` payload: `at`'s owner jumps to it. */
export function teleport(ctx: SimContext, at: PayloadSource, payload: TeleportPayload): void {
  const s = landing(ctx, at, payload);
  if (!s) return;
  const x = spot.x;
  const y = spot.y;
  if (!unseat(ctx, s)) {
    warpFail(ctx, s.id, HOW, at.item, "seated", at.x, at.y, at.z);
    return;
  }
  warpSoldier(ctx, s, x, y, { how: HOW, item: at.item, sourceId: at.id, otherId: -1 });
}
