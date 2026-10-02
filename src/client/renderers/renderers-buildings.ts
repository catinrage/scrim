/**
 * Buildings' entity renderers (docs/plan/milestones/buildings.md; own list: edit freely): what a builder's kit puts
 * up, from site to whole (renderers/building.ts), and the ruin it leaves (renderers/ruin.ts).
 */
import { buildingRenderer } from "./building";
import { ruinRenderer } from "./ruin";
import type { RendererFactory } from "./types";

export const BUILDING_RENDERERS: readonly RendererFactory[] = [buildingRenderer, ruinRenderer];
