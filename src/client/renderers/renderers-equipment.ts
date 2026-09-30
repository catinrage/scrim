/**
 * The equipment track's entity renderers (Phase 6; own list: edit freely): the ammo box's crate (renderers/supply.ts).
 */
import type { RendererFactory } from "./types";
import { supplyRenderer } from "./supply";

export const EQUIPMENT_RENDERERS: readonly RendererFactory[] = [supplyRenderer];
