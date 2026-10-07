/**
 * Spectating's client systems (own list: edit freely): what the local player does while it is down, as the match's
 * rule lets it watch — the camera on whom it follows or its free camera, the fog theirs, the bar
 * (systems/spectate.ts). Last of all: the watched eye's fog is written over the local body's, and the colour given
 * back over the death's drain.
 */
import type { SystemFactory } from "../system";
import { spectateSystem } from "./spectate";

export const SPECTATE_SYSTEMS: readonly SystemFactory[] = [spectateSystem];
