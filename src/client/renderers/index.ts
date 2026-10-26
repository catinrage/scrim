/**
 * ENTITY_RENDERERS (foundation §3.10, P7c): one renderer per entity kind,
 * made once per game by the `entities` client system (client/systems/
 * entities.ts). Each track keeps its own list (renderers-<track>.ts, as
 * client systems do) and this file only concatenates them; kinds must be
 * unique (tests/renderers.test.ts).
 *
 * Kinds without one are drawn elsewhere or not at all: a rack (`rack`) is a
 * map prop the props system draws, its gun a `pickup`. Smoke clouds are area
 * entities (P5.1) that no renderer draws yet: the effects draw their puffs
 * (effects-blasts.ts drawSmokes) and the projectile renderer the canister
 * under each. The hook: an `area` renderer in renderers-looks.ts drawing a
 * cloud's puffs and its canister (handed over at the `smoke` event, as the
 * projectile renderer's `canisters` takes it now), then fire and gas by their
 * looks.
 */
import { LOOKS_RENDERERS } from "./renderers-looks";
import { EMPLACEMENT_RENDERERS } from "./renderers-emplacements";
import { EQUIPMENT_RENDERERS } from "./renderers-equipment";
import { PORTAL_RENDERERS } from "./renderers-portal";
import { DRONE_RENDERERS } from "./renderers-drone";
import { VEHICLE_RENDERERS } from "./renderers-vehicles";
import { HEIST_RENDERERS } from "./renderers-heist";
import { FIXTURE_RENDERERS } from "./renderers-fixtures";
import { BUILDING_RENDERERS } from "./renderers-buildings";
import { ARCANA_RENDERERS } from "./renderers-arcana";
import { STRIKE_RENDERERS } from "./renderers-strike";
import { BEACON_RENDERERS } from "./beacon";
import { CTF_RENDERERS } from "./renderers-ctf";
import { unitRenderer } from "./unit";
import type { RendererFactory } from "./types";

export const ENTITY_RENDERERS: readonly RendererFactory[] = [...LOOKS_RENDERERS, ...EMPLACEMENT_RENDERERS, ...EQUIPMENT_RENDERERS, ...PORTAL_RENDERERS, ...DRONE_RENDERERS, ...VEHICLE_RENDERERS, ...HEIST_RENDERERS, ...FIXTURE_RENDERERS, ...BUILDING_RENDERERS, ...ARCANA_RENDERERS, ...STRIKE_RENDERERS, ...BEACON_RENDERERS, ...CTF_RENDERERS, unitRenderer as RendererFactory];

export type { EntityRenderer, RendererFactory } from "./types";
