/**
 * Strike's client systems (docs/plan M6; own list: edit freely): the purse and the buy list
 * (systems/strike/strike-system.ts), and what the dead do in a mode whose dead watch their side — the camera on a
 * living team mate, the fog its side's, one line that says whom (systems/dead-view.ts). They come after the world's
 * own: the watched eye's fog is written over the local body's.
 */
import type { SystemFactory } from "../system";
import { deadViewSystem } from "./dead-view";
import { strikeSystem } from "./strike/strike-system";

export const STRIKE_SYSTEMS: readonly SystemFactory[] = [strikeSystem, deadViewSystem];
