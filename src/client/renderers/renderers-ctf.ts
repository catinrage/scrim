/**
 * Capture the Flag's entity renderers (own list: edit freely): the flag — on its stand, on its carrier's back, lying
 * where it fell (renderers/flag.ts).
 */
import { flagRenderer } from "./flag";
import type { RendererFactory } from "./types";

export const CTF_RENDERERS: readonly RendererFactory[] = [flagRenderer];
