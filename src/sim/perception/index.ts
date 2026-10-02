/**
 * The perception service (docs/plan M2.1; principles 3 and 6): the one implementation of who can see what. Bots,
 * the teams' sight, gunners and pings ask it; a server's interest management and scripts will.
 *
 * - `canSee(ctx, viewer, target)`: soldier sees soldier — the screen, the weather, the dark and `lit`, the line
 *   between their eyes, smoke and its holes, heat, portals (sim/perception/sight.ts has the rule in full).
 * - `canSeePoint(ctx, viewer, x, y, z)`: soldier sees a point at its height; in the sky, past roofs and canopies.
 * - `seenBy(state, team, id)`: the soldier's team sees it this tick (team sight's records: by a member's eyes, or
 *   by a device that spotted it — sim/team-sight.ts; `sightingOf` has where and when it was last seen).
 * - `openLook` / `closeLook`: the per-tick cache (sim/perception/look.ts) — between the two, each soldier's eyes
 *   are made once and each pair's line is traced once, whoever asks.
 *
 * - `hears(ctx, listener, sound)`: how well a soldier hears a sound, 0 for not at all (docs/plan M2.2;
 *   sim/perception/hearing.ts has the rule in full: the sound's reach — SOUNDS, the one table —, the weather, the
 *   ear, and the walls and shut doors between). `hearsAt` for an ear that is no soldier's.
 *
 * - `viewerSees(ctx, viewer, target)`, `viewerSeesPoint`, `viewerFoes`: a viewer that is no soldier — a turret's,
 *   a camera's or a tower's eye, as a place, a height, a facing and an arc, a team, and optional thermal or night
 *   sight (sim/perception/viewer.ts) — by the soldiers' rules: the weather, the dark, the line, the smoke.
 *
 * What is not behind it yet, each with its own rule: what a drone's camera spots (sim/drone/spot.ts), who knows of
 * a mine (sim/deployables/spotting.ts), and the player's fog of war (client/visibility.ts: M2.4).
 */
export { canSee, canSeePoint, eyeToEye, inView, makesOut, seesDirect, seesThrough } from "./sight";
export { closeLook, eyeLine, eyeOf, heatOf, onScreen, openLook, type Eye } from "./look";
export { HEARING, hears, hearsAt, SOUNDS, soundThrough, type HearingContext, type Sound, type SoundDef } from "./hearing";
export { BLIND_LIMIT, botView, inBotView, sightScale, VIEW, type BotView } from "./view";
export { sightingOf, teamSees as seenBy } from "../team-sight";
export { inArc, viewerFoes, viewerMakesOut, viewerSees, viewerSeesPoint, type Viewer } from "./viewer";
