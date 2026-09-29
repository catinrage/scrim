/**
 * The emplacements track's entity renderers (own list: edit freely): MG nests and mortar pits (renderers/emplacement.ts).
 */
import { emplacementRenderer } from "./emplacement";
import type { RendererFactory } from "./types";

export const EMPLACEMENT_RENDERERS: readonly RendererFactory[] = [emplacementRenderer];
