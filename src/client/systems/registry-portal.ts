/**
 * The portal gun's client systems (own file: edit freely): portals' windows, the bolts in flight and the portals'
 * events' effects (systems/portals.ts). The portals are drawn by their renderer (client/renderers/portal.ts).
 */
import type { SystemFactory } from "../system";
import { portalSystem } from "./portals";

export const PORTAL_SYSTEMS: readonly SystemFactory[] = [portalSystem];
