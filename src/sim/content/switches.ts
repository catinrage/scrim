/**
 * What turns the lamps off and on (sim/lamps/): definitions only.
 *
 * - **Light switch**: a press of E flips the lamps on its circuit, off or on; its click carries a couple of metres.
 * - **Fuse box**: E held 2.5 s pulls the main fuse — every lamp on its circuits goes dark, whatever the switches say
 *   — until someone resets it at the box (E held 4 s: a blackout is not put right in a moment); the breaker's clack
 *   is heard a room away.
 *
 * APPEND-ONLY, like every content list.
 */
import type { SwitchDef } from "../lamps/types";

export const LIGHT_SWITCH: SwitchDef = { id: "light-switch", name: "Light switch", drives: "switch", offTime: 0, onTime: 0, noise: 2.5, height: 1.25 };

export const FUSE_BOX: SwitchDef = { id: "fuse-box", name: "Fuse box", drives: "power", offTime: 2.5, onTime: 4, noise: 6, height: 1.35 };

/** The switches, in the registry's order: a placement that names none gets the first. */
export const SWITCH_DEFS: readonly SwitchDef[] = [LIGHT_SWITCH, FUSE_BOX];
