/**
 * Strike's client systems (docs/plan M6; own list: edit freely): the purse and the buy list
 * (systems/strike/strike-system.ts). (What the dead watch is every mode's now: systems/spectate.ts.)
 */
import type { SystemFactory } from "../system";
import { strikeSystem } from "./strike/strike-system";

export const STRIKE_SYSTEMS: readonly SystemFactory[] = [strikeSystem];
