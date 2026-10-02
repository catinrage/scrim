/**
 * The `portal` entity kind (the portal gun, ROADMAP Phase 4): an open portal
 * on a wall face, owned by the soldier whose bolt opened it
 * (sim/portals/place.ts). It never steps (foundation §3.3: "a portal never
 * steps") and is no query target: what passes through it asks the pairs
 * (sim/portals/transit.ts). A soldier owns one of each end; opening one again
 * moves it (the old one closes: `portalClose` "moved"), and a soldier leaving
 * the game takes both with it ("left"). A portal is its gun's: the moment the
 * gun that opened it is no longer its owner's — dropped with G, fallen from
 * its hands at its death, gone with its kit at a respawn — both close
 * ("dropped", with their closing look and sound), and whoever picks the gun
 * up starts with no portals. Its owner's death alone leaves them open, as in
 * Portal, while the gun stays with the body; a mode's new round clears them
 * (`roundScoped`).
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { NO_ITEM } from "../items/inventory";
import { PHASE, type EntityKindDef } from "../world/entity";
import type { PortalEntity, PortalPayload } from "./types";

export const PORTAL: EntityKindDef<PortalEntity> = {
  id: "portal",
  // No layers: nothing queries for it. It stays where it opened; its step only asks whether its gun is still held.
  layers: 0,
  phase: PHASE.Deployed,
  step: (ctx, p) => {
    if (!gunHeld(ctx, p)) closePortal(ctx, p, "dropped");
  },
  extent: (p) => p.half,
  interpolate: false,
  roundScoped: true,
  clear: (ctx, p) => closePortal(ctx, p, "round"),
};

/** Portal `p`'s gun is still its owner's (true for one no gun holds open: a sandbox action's, a test's). */
function gunHeld(ctx: SimContext, p: PortalEntity): boolean {
  if (p.gun === NO_ITEM) return true;
  const s = ctx.state.soldiers.find((o) => o.id === p.owner);
  return s !== undefined && s.items.some((it) => it.uid === p.gun);
}

/** Where a portal opens: the face (its tile and outward normal), its centre on the face's line, the free stretch it sits in. */
export interface PortalSpot {
  readonly x: number;
  readonly y: number;
  readonly nx: number;
  readonly ny: number;
  readonly tx: number;
  readonly ty: number;
  readonly lo: number;
  readonly hi: number;
}

/**
 * Open a portal (its one factory: the record's fields in a fixed order) for `owner` of `team`, as `payload` says,
 * held open by the gun `gun` (an item instance's uid; NO_ITEM: none).
 */
export function spawnPortal(ctx: SimContext, owner: number, team: number, payload: PortalPayload, at: PortalSpot, gun = NO_ITEM): PortalEntity {
  return ctx.world.spawn(PORTAL, {
    x: at.x,
    y: at.y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: smath.atan2(at.ny, at.nx),
    owner,
    team,
    end: payload.end,
    nx: at.nx,
    ny: at.ny,
    tx: at.tx,
    ty: at.ty,
    half: payload.half,
    bottom: payload.bottom,
    top: payload.top,
    reach: payload.reach,
    wide: payload.wide,
    lo: at.lo,
    hi: at.hi,
    since: ctx.state.time,
    gun,
  });
}

/** Every open portal, in id order. */
export const portals = (ctx: SimContext): readonly PortalEntity[] => ctx.world.all(PORTAL);

/** Soldier `owner`'s open portal `end`, if any. */
export function portalOf(ctx: SimContext, owner: number, end: number): PortalEntity | undefined {
  for (const p of ctx.world.all(PORTAL)) if (p.owner === owner && p.end === end) return p;
  return undefined;
}

/** Close portal `p` (`reason`: "moved", "left", "dropped", "round"): out of the world (`entityEnd`), announced (`portalClose`). */
export function closePortal(ctx: SimContext, p: PortalEntity, reason: string): void {
  if (p.dead) return;
  ctx.world.remove(p, reason);
  ctx.emit("portalClose", { entityId: p.id, owner: p.owner, end: p.end, x: p.x, y: p.y, nx: p.nx, ny: p.ny, reason });
}

/** Soldier `owner` left the game: its portals close with it. */
export function closePortalsOf(ctx: SimContext, owner: number): void {
  for (const p of [...ctx.world.all(PORTAL)]) if (p.owner === owner) closePortal(ctx, p, "left");
}
