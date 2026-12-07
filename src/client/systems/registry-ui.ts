import { scriptToolsSystem } from "./script-tools";
import { scriptScreenSystem } from "./script-screen";
import { panoramaSystem } from "./panorama";
/**
 * ui track systems (own file: edit freely): the HUD (crosshair, ammo,
 * health, hit markers, kill feed, radar, name tags, damage numbers, hints,
 * respawn prompt), the scoreboard, the sandbox panel, pause and settings, the
 * debug views and the sound pings in the world (systems/hud.ts); the team
 * pings — the wheel, the markers, the rings (systems/pings.ts); the net
 * graph — how the link is doing, on a link that takes time
 * (systems/net-graph.ts); the network information — frames a second, the
 * ping and the loss, small, in a corner, when the player's setting asks
 * (systems/net-info.ts); the link's notice — quiet, or lost and being come
 * back on (systems/link-notice.ts); the Tutorial's goal, a beacon in the world where the lesson in hand is done
 * (systems/tutorial-goal.ts).
 */
import type { SystemFactory } from "../system";
import { consoleLogSystem } from "./console-log";
import { hudSystem } from "./hud";
import { linkNoticeSystem } from "./link-notice";
import { netGraphSystem } from "./net-graph";
import { netInfoSystem } from "./net-info";
import { pingsSystem } from "./pings";
import { tutorialGoalSystem } from "./tutorial-goal";

/**
 * The team pings (systems/pings.ts) after the HUD: its markers and wheel go over the HUD's tags and numbers. The
 * game's log (systems/console-log.ts) draws nothing: the console prints it.
 */
export const UI_SYSTEMS: readonly SystemFactory[] = [hudSystem, pingsSystem, netGraphSystem, netInfoSystem, linkNoticeSystem, consoleLogSystem, scriptScreenSystem, scriptToolsSystem, panoramaSystem, tutorialGoalSystem];
