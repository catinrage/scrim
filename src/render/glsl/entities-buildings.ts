/**
 * Buildings' entity shaders (own file: docs/plan/milestones/buildings.md). A building's body is a model of the
 * atlas (the `model` look); what a model cannot be gets its own look here:
 *  - tent: a tent's canvas over its frame — cloth that hangs and moves in the wind (entity-tent.ts).
 */
import { TENT_FS } from "./entity-tent";

export const BUILDING_ENTITY_SHADERS = {
  tent: TENT_FS,
} as const;
