/**
 * PAYLOADS (docs/design/foundation.md §3.6, F4): the code registry of what
 * goes off, by the `kind` of a payload definition. Shared by everything that
 * goes off — projectiles today; mines, satchels, barrels and burning wrecks
 * later —, so a handler takes only where it went off and whose it was (a
 * `PayloadSource`), never a projectile.
 *
 * - **blast** — an explosion (sim/projectiles/blast.ts): today's HE.
 * - **flashbang** — light and bang (sim/projectiles/flash.ts).
 * - **area** — an area of the payload's definition starts where it went off
 *   (sim/areas/area.ts `startArea`: smoke; fire, gas, a flare …); gone off on
 *   a roof, it pours off the roof's nearest open edge, or is lost up there
 *   (sim/roofs.ts `pourOff`).
 * - **none** — nothing.
 * - **portal** — a portal opens where it struck a wall face (the portal gun:
 *   sim/portals/place.ts); anywhere else it fizzles.
 * - **stun** — a taser's current through the body its probes struck
 *   (sim/damage/stun.ts); no body, nothing.
 * - **burst** — a status on every soldier the burst reaches (the freeze
 *   grenade's cold: sim/projectiles/burst.ts), then the area it leaves, as
 *   **area** starts one.
 * - **noise** — a sound heard as far as the payload's reach (sim/noise.ts: a
 *   noise maker), put down to whoever set it off.
 * - **teleport** — whoever threw it jumps to where it went off, room allowing
 *   (sim/projectiles/teleport.ts: a rift dagger).
 * - **swap** — whoever it struck changes places with whoever launched it, room
 *   allowing at both ends (sim/projectiles/swap.ts: a changeling bolt).
 * - **decoy** — a decoy lies where it went off and plays its script: the sounds of someone who is not there
 *   (sim/decoys/decoy.ts: a whisper stone).
 * - **mark** — whoever it struck takes the payload's statuses, its launcher's
 *   (sim/projectiles/mark.ts: a spirit's orb).
 *
 * A payload may be unable to go off where it lies (`ready`: a teleport with no
 * room for its thrower there): what asks first — a detonator — then leaves it be.
 */
import { startArea } from "../areas/area";
import type { SimContext } from "../context";
import type { ItemId } from "../items/types";
import { blast } from "./blast";
import { popFlash } from "./flash";
import { placePortal } from "../portals/place";
import { onRoof, pourOff } from "../roofs";
import { probesStruck } from "../damage/stun";
import { burstStatus } from "./burst";
import { makeNoise } from "../noise";
import { mark } from "./mark";
import { swap } from "./swap";
import { teleport, teleportReady } from "./teleport";
import type { AreaPayload, BurstPayload, DecoyPayload, NoisePayload, PayloadDef, PayloadKind } from "./types";
import { startDecoy } from "../decoys/decoy";

/**
 * What went off: its id (events name it: `explode.grenadeId` …), the soldier
 * credited and its team (friendly fire), what made it (an item: the kill
 * feed's icon, the look) and where (z: its lowest point above the floor).
 */
export interface PayloadSource {
  readonly id: number;
  readonly owner: number;
  readonly team: number;
  readonly item: ItemId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  // appended (the portal gun: what a portal opens on)
  /** The outward normal of the surface it struck, when it went off striking one (absent: in the air, by its fuse). */
  readonly nx?: number;
  readonly ny?: number;
  readonly nz?: number;
  // appended (Phase 5: the launchers)
  /** What went off, when it is a projectile: its definition (a rocket, a 40 mm round; the client's look sizes its blast). */
  readonly def?: string;
  // appended (Phase 4: the taser)
  /** The body it struck (a soldier's or a body entity's id), when it went off striking one (absent: none). */
  readonly body?: number;
  // appended (Buildings: what is shot out of the air — sim/projectiles/intercept.ts)
  /**
   * It went off in the air, shot out of it: a blast then reaches a body under it only as far as that body's top is
   * below it (sim/projectiles/blast.ts) — a shell burst high overhead hurts nobody.
   */
  readonly air?: boolean;
}

type Handler<P extends PayloadDef> = (ctx: SimContext, at: PayloadSource, payload: P) => void;

/**
 * An area of the payload's definition starts where it went off, owned by whoever set it off, named after what did —
 * gone off on a roof, where it pours off the roof's edge (none near: nothing, it is lost up there).
 */
function area(ctx: SimContext, at: PayloadSource, payload: AreaPayload): void {
  const spot = onRoof(ctx.map, at.x, at.y, at.z) ? pourOff(ctx.map, at.x, at.y) : at;
  if (!spot) return;
  startArea(ctx, payload.area, { x: spot.x, y: spot.y, owner: at.owner, team: at.team, item: at.item, source: at.id });
}

/** A burst of a status on everyone it reaches (sim/projectiles/burst.ts), then the area it leaves (`area`). */
function burst(ctx: SimContext, at: PayloadSource, payload: BurstPayload): void {
  burstStatus(ctx, at, payload);
  if (payload.area !== undefined) area(ctx, at, { kind: "area", area: payload.area });
}

/** A noise where it went off, as far as the payload says, put down to whoever set it off (sim/noise.ts). */
function noise(ctx: SimContext, at: PayloadSource, payload: NoisePayload): void {
  makeNoise(ctx, { x: at.x, y: at.y, z: at.z, reach: payload.reach, by: at.owner, source: at.item, sourceId: at.id, ...(payload.audible !== undefined ? { audible: payload.audible } : {}) });
}

/** A decoy where it went off (sim/decoys/decoy.ts): whoever set it off's, playing the payload's script as that soldier's own gun. */
function decoy(ctx: SimContext, at: PayloadSource, payload: DecoyPayload): void {
  startDecoy(ctx, { x: at.x, y: at.y, z: at.z, owner: at.owner, team: at.team, item: at.item, def: payload });
}

/** Every payload, by kind. */
const PAYLOADS: { readonly [K in PayloadKind]: Handler<Extract<PayloadDef, { kind: K }>> } = {
  blast,
  flashbang: popFlash,
  area,
  none: () => {},
  portal: placePortal,
  // appended (Phase 4: the taser)
  stun: probesStruck,
  // appended (the freeze grenade)
  burst,
  // appended (Heist's world pieces: the noise maker)
  noise,
  // appended (jumps: a rift dagger, a changeling bolt)
  teleport,
  swap,
  // appended (sound: a whisper stone)
  decoy,
  // appended (light and shadow: a spirit's orb)
  mark,
};

/** Which payloads may be unable to go off where they are, and how each tells (saying why not, as its own event). */
const READY: { readonly [K in PayloadKind]?: (ctx: SimContext, at: PayloadSource, payload: Extract<PayloadDef, { kind: K }>) => boolean } = {
  teleport: teleportReady,
};

/** Could `payload` go off at `at` now? True for every kind that always can. */
export function ready(ctx: SimContext, at: PayloadSource, payload: PayloadDef): boolean {
  const check = READY[payload.kind] as ((ctx: SimContext, at: PayloadSource, payload: PayloadDef) => boolean) | undefined;
  return check ? check(ctx, at, payload) : true;
}

/** Set `payload` off at `at`. */
export function setOff(ctx: SimContext, at: PayloadSource, payload: PayloadDef): void {
  // One entry per kind, each typed for its kind: the lookup by `payload.kind` is that entry.
  (PAYLOADS[payload.kind] as Handler<PayloadDef>)(ctx, at, payload);
}
