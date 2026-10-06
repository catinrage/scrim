/**
 * Strike's entity renderers (docs/plan M6.4; own list: edit freely): the bomb — on its carrier's back, lying, planted
 * with its light blinking, defused (renderers/bomb.ts).
 */
import { bombRenderer } from "./bomb";
import type { RendererFactory } from "./types";

export const STRIKE_RENDERERS: readonly RendererFactory[] = [bombRenderer];
