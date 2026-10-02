/**
 * The `swap` payload (sim/projectiles/payloads.ts): whoever what went off struck changes places with whoever launched
 * it — a changeling bolt. Two jumps at once under the jumps' rules (sim/warp.ts): both alive, each with room for its
 * body where the other stands (there, or pushed out to room within the payload's `nudge`); each keeps its own
 * velocity and facing. The one struck is let out of what it sits in first (a gun's seat: the shooter takes its place
 * at the gun, on its feet); a shooter who has taken a seat since it fired stays in it, and nothing happens.
 *
 * What stops it is said once, by the shooter's `warpFail`: "miss" (it struck no soldier — a wall, a prop, a hull, a
 * dummy, its own shooter round a portal's corner, or nothing: its range run out), "gone" (the shooter is dead or has
 * left), "seated", "no-room" (at either end: where it would have landed). Nobody moves unless both do.
 */
import type { SimContext } from "../context";
import { roomNear, unseat, warpFail, warpSoldier } from "../warp";
import type { PayloadSource } from "./payloads";
import type { SwapPayload } from "./types";

const HOW = "swap";
/** Where the shooter lands (the struck one's place) and where the struck one does (the shooter's). */
const there = { x: 0, y: 0 };
const here = { x: 0, y: 0 };

/** The `swap` payload: `at`'s owner and the soldier it struck change places. */
export function swap(ctx: SimContext, at: PayloadSource, payload: SwapPayload): void {
  const hit = at.body !== undefined ? ctx.world.soldier(at.body) : undefined;
  if (!hit || !hit.alive || hit.id === at.owner) {
    warpFail(ctx, at.owner, HOW, at.item, "miss", at.x, at.y, at.z, at);
    return;
  }
  const s = ctx.world.soldier(at.owner);
  if (!s || !s.alive) {
    warpFail(ctx, at.owner, HOW, at.item, "gone", at.x, at.y, at.z);
    return;
  }
  if (s.seat >= 0) {
    warpFail(ctx, s.id, HOW, at.item, "seated", at.x, at.y, at.z);
    return;
  }
  // Room at both ends before anybody moves (neither is in the other's way: they change places).
  if (!roomNear(ctx, hit.x, hit.y, s.radius, payload.nudge, there)) {
    warpFail(ctx, s.id, HOW, at.item, "no-room", hit.x, hit.y, at.z);
    return;
  }
  if (!roomNear(ctx, s.x, s.y, hit.radius, payload.nudge, here)) {
    warpFail(ctx, s.id, HOW, at.item, "no-room", s.x, s.y, at.z);
    return;
  }
  const tx = there.x;
  const ty = there.y;
  const hx = here.x;
  const hy = here.y;
  if (!unseat(ctx, hit)) {
    warpFail(ctx, s.id, HOW, at.item, "seated", hit.x, hit.y, at.z);
    return;
  }
  warpSoldier(ctx, s, tx, ty, { how: HOW, item: at.item, sourceId: at.id, otherId: hit.id });
  warpSoldier(ctx, hit, hx, hy, { how: HOW, item: at.item, sourceId: at.id, otherId: s.id });
}
