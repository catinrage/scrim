/**
 * The drone track's entity renderers (own list: edit freely): the quadcopter (renderers/drone.ts) and its station's
 * table (renderers/drone-station.ts).
 */
import { droneRenderer } from "./drone";
import { stationRenderer } from "./drone-station";
import type { RendererFactory } from "./types";

export const DRONE_RENDERERS: readonly RendererFactory[] = [droneRenderer, stationRenderer];
