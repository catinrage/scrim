/**
 * PAYLOADS (docs/design/foundation.md §3.6, F4): the code registry of what
 * goes off, by the `kind` of a payload definition. Shared by everything that
 * goes off — projectiles today; mines, satchels, barrels and burning wrecks
 * later —, so a handler takes only where it went off and whose it was (a
 * `PayloadSource`), never a projectile.
 *
 * - **blast** — an explosion (sim/projectiles/blast.ts): today's HE.
 * - **flash** — a flashbang (sim/projectiles/flash.ts): light and bang.
 * - **area** — an area starts where it went off: smoke today
 *   (sim/smoke-clouds.ts); fire, gas and flares with the areas framework (F5).
 * - **none** — nothing.
 */
import type { SimContext } from "../context";
import type { AreaId, ItemId } from "../items/types";
import { popSmoke } from "../smoke-clouds";
import { blast } from "./blast";
import { popFlash } from "./flash";
import type { AreaPayload, PayloadDef, PayloadKind } from "./types";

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
}

type Handler<P extends PayloadDef> = (ctx: SimContext, at: PayloadSource, payload: P) => void;

/**
 * The areas there are before the areas framework (F5), by id: what starts
 * one where something went off. F5's AREAS registry and area kind replace it.
 */
const AREA_STARTS: Readonly<Record<AreaId, (ctx: SimContext, at: PayloadSource) => void>> = { smoke: popSmoke };

function startArea(ctx: SimContext, at: PayloadSource, payload: AreaPayload): void {
  const start = AREA_STARTS[payload.area];
  if (!start) throw new Error(`No area "${payload.area}" yet (the areas framework, F5, brings them)`);
  start(ctx, at);
}

/** Every payload, by kind. */
const PAYLOADS: { readonly [K in PayloadKind]: Handler<Extract<PayloadDef, { kind: K }>> } = {
  blast,
  flash: popFlash,
  area: startArea,
  none: () => {},
};

/** Set `payload` off at `at`. */
export function setOff(ctx: SimContext, at: PayloadSource, payload: PayloadDef): void {
  // One entry per kind, each typed for its kind: the lookup by `payload.kind` is that entry.
  (PAYLOADS[payload.kind] as Handler<PayloadDef>)(ctx, at, payload);
}
