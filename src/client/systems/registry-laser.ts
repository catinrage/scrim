/**
 * The laser rifle's client systems (Phase 4; own file: edit freely): its beams — the core and glow, their light, the
 * glow in smoke and mist, the emitter, sparks, molten spots and scorch (systems/beams.ts).
 */
import type { SystemFactory } from "../system";
import { beamsSystem } from "./beams";

export const LASER_SYSTEMS: readonly SystemFactory[] = [beamsSystem];
