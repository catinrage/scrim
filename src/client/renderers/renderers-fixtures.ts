/**
 * The entity renderers of a building's fixtures (Heist's world pieces; own list: edit freely): doors
 * (renderers/door.ts) and switches (renderers/switch.ts).
 */
import { doorRenderer } from "./door";
import { switchRenderer } from "./switch";
import type { RendererFactory } from "./types";

export const FIXTURE_RENDERERS: readonly RendererFactory[] = [doorRenderer, switchRenderer];
