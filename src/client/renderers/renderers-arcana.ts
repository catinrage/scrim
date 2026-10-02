/**
 * Arcana's entity renderers (docs/plan/milestones/arcana.md; own list: edit freely): a decoy lying where it was left
 * (renderers/decoy.ts). A pulse (sim/pulse.ts) has none: it is a wave, drawn by its system
 * (client/systems/arcana/pulse-fx.ts).
 */
import { decoyRenderer } from "./decoy";
import type { RendererFactory } from "./types";

export const ARCANA_RENDERERS: readonly RendererFactory[] = [decoyRenderer];
