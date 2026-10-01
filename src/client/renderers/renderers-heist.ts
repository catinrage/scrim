/**
 * Heist's entity renderers (docs/plan M14; own list: edit freely): the loot bag, lying or across its carrier's back
 * (renderers/loot.ts).
 */
import { lootRenderer } from "./loot";
import type { RendererFactory } from "./types";

export const HEIST_RENDERERS: readonly RendererFactory[] = [lootRenderer];
