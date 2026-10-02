/**
 * The debug views as commands: each switches the view the sandbox panel's
 * own switch switches — a setting (`debug.hitboxes` …), flipped or set
 * through the page's settings (`switch`: client/console/commands/shared.ts).
 * The operator's, and no part of a mode without the sandbox's tools: what
 * they show is the match as it is (client/debug-channel.ts), not what a
 * player may know.
 */
import { define, type ArgDef, type DefinedCommand } from "../defs";

const view = { group: "debug", may: "operator", match: true, does: "switch" } as const;
const STATE: readonly ArgDef[] = [{ name: "state", type: "word", choices: ["on", "off"], optional: true }];

export const DEBUG_COMMANDS: readonly DefinedCommand[] = [
  define({ ...view, id: "hitboxes", setting: "debug.hitboxes", args: STATE, help: "Every body's shapes, on and off." }),
  define({ ...view, id: "rays", setting: "debug.rays", args: STATE, help: "Each round's line, on and off." }),
  define({ ...view, id: "occlusion", setting: "debug.occlusion", args: STATE, help: "The rows sight and lamp shadows are cast from, on and off." }),
  define({ ...view, id: "stats", setting: "debug.stats", args: STATE, help: "Frame timings, lights and particles, on and off." }),
  define({ ...view, id: "foetags", setting: "debug.foe_tags", args: STATE, help: "A name and a health bar over enemies in sight, on and off." }),
];
