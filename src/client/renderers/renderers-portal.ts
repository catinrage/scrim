/**
 * The portal gun's entity renderers (own list: edit freely): open portals — their ovals on the wall faces, their
 * light, their sparks (renderers/portal.ts).
 */
import { portalRenderer } from "./portal";
import type { RendererFactory } from "./types";

export const PORTAL_RENDERERS: readonly RendererFactory[] = [portalRenderer];
