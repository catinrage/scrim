/**
 * A command's aim and reach as the sim takes them (sim/command.ts: held to their grids — under a millimetre at 30 m), for
 * the tests that hold a soldier's aim, or what it aimed, to the very number a command gave (not a test file itself).
 */
import { AIM_REACH_GRID, AIM_TURN_GRID } from "../src/sim/command";

/** Turn `a` (rad) as the sim takes it. */
export const onAim = (a: number): number => Math.round(a * AIM_TURN_GRID) / AIM_TURN_GRID + 0;
/** Reach `d` (m) as the sim takes it. */
export const onReach = (d: number): number => Math.trunc(d * AIM_REACH_GRID) / AIM_REACH_GRID + 0;
