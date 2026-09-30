/**
 * The taser's client systems (Phase 4; own file: edit freely): its probes' wires, the shot's spark and confetti, a
 * drive stun's contact, the spent cartridge (systems/taser.ts). A stunned body's arcs are its status look's
 * (systems/status-fx.ts).
 */
import type { SystemFactory } from "../system";
import { taserSystem } from "./taser";

export const TASER_SYSTEMS: readonly SystemFactory[] = [taserSystem];
