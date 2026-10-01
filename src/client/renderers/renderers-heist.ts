/**
 * Heist's entity renderers (docs/plan M14; own list: edit freely): the loot bag, lying or across its carrier's back
 * (renderers/loot.ts), and the safe, its door shut or swung open (renderers/safe.ts).
 */
import { lootRenderer } from "./loot";
import { safeRenderer } from "./safe";
import type { RendererFactory } from "./types";

export const HEIST_RENDERERS: readonly RendererFactory[] = [lootRenderer, safeRenderer];
