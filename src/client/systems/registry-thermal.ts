/**
 * Thermal goggles' systems (own file: edit freely): the thermal view's heat (thermal.ts). Last in the frame's draw
 * order: it reads the view the kit and the drone's feed set (`post.thermal`: kit-view.ts, drone-view.ts).
 */
import type { SystemFactory } from "../system";
import { thermalSystem } from "./thermal";

export const THERMAL_SYSTEMS: readonly SystemFactory[] = [thermalSystem];
