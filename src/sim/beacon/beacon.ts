/**
 * The `beacon` entity kind: a field lantern on its tripod, standing on a beacon spot (definition: BEACONS,
 * content/beacon.ts). The mode puts one on every spot of the map as a match begins (sim/beacon/cycle.ts) and says which
 * burns: the lanterns never move, the light does.
 *
 * - **Dark**: a landmark, nothing more.
 * - **Next**: announced as the next to light — warming, a dim glow in its globe (the client's); no light yet.
 * - **Lit**: the beacon. Its light is a lamp the dark rule reads (`lamp`: sim/lamps/kind-lamps.ts) — all round, from
 *   its globe, its bright pool exactly the ring (`BeaconDef.ring`) — so whoever stands in the ring is lit, and at
 *   dusk or at night is seen from far off, by the one rule everybody's eyes see by.
 *
 * It never steps (the mode's tick moves the light), stops nothing (a tripod is walked past, shot past) and is known
 * to everyone wherever it is (sim/interest/kinds.ts): where the light is, and where it goes next, are everyone's.
 */
import { BEACONS } from "../content";
import { DARK_SIGHT } from "../dark-sight";
import type { SimContext } from "../context";
import type { EntityFields, EntityKindDef } from "../world/entity";
import type { BeaconSpot } from "./map";
import { BEACON_KIND, LANTERN, type BeaconEntity } from "./types";

/** How far a lantern reaches from its centre (m): its tripod's feet. */
const EXTENT = 0.7;

export const BEACON: EntityKindDef<BeaconEntity> = {
  id: BEACON_KIND,
  layers: 0,
  extent: () => EXTENT,
  interpolate: false,
  // A new match puts them out afresh (sim/beacon/rules.ts: the next match's lanterns, all dark).
  roundScoped: true,
  lamp(ctx, e) {
    if (e.state !== LANTERN.Lit) return null;
    const def = BEACONS.get(e.def);
    // Its pool is the ring: the dark rule's bright pool is DARK_SIGHT.lamp of a lamp's radius.
    return { x: e.x, y: e.y, z: ctx.map.groundAt(e.x, e.y) + def.z, radius: def.ring / DARK_SIGHT.lamp, cone: null };
  },
};

/** A dark lantern of definition `def` on `spot`. */
export function placeLantern(ctx: SimContext, def: string, spot: BeaconSpot): BeaconEntity {
  const fields: EntityFields<BeaconEntity> = {
    x: spot.x,
    y: spot.y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: 0,
    owner: -1,
    team: -1,
    def,
    spot: spot.index,
    state: LANTERN.Dark,
    since: ctx.state.time,
  };
  return ctx.world.spawn(BEACON, fields);
}

/** The lanterns in the world, in id order (one a spot, in the spots' order, as they were put out). */
export const lanterns = (ctx: Pick<SimContext, "world">): readonly BeaconEntity[] => ctx.world.all(BEACON);

/** The lantern on spot `spot` (undefined: none stands there). */
export const lanternOn = (ctx: Pick<SimContext, "world">, spot: number): BeaconEntity | undefined => lanterns(ctx).find((e) => e.spot === spot);

/** Set lantern `e` to `state` (LANTERN) as of now (nothing when it is so already). */
export function setLantern(ctx: SimContext, e: BeaconEntity, state: string): void {
  if (e.state === state) return;
  e.state = state;
  e.since = ctx.state.time;
}
