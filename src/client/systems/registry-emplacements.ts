/**
 * The emplacements track's client systems (own file): the camera of a manned emplacement (systems/seats.ts). Its
 * entity renderer is client/renderers/emplacement.ts, its HUD and targeting view ui/seat-hud.ts and ui/targeting.ts.
 */
import type { SystemFactory } from "../system";
import { seatsSystem } from "./seats";

export const EMPLACEMENT_SYSTEMS: readonly SystemFactory[] = [seatsSystem];
