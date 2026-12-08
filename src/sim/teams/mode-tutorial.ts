/**
 * The Tutorial (the itch.io demo's first game: sim/tutorial/): one player walks a course of lessons on Dust Yard — move
 * and look, shoot and reload, pick up and swap, grenades, sight and sound, the armoury, a fight — each lesson finished
 * by doing what it asks. Its lessons and its course are data (content/tutorial.ts), what finishes one is its goal's
 * kind (sim/tutorial/goals.ts), and the step card that teaches it is its HUD's (client/looks/mode-hud-tutorial.ts).
 *
 * - **Sides**: the player (team 0) and the enemies the lessons put in (team 1), at the Easy difficulty. The sandbox's
 *   teams, so the yard's spawns and looks are theirs.
 * - **Loadout**: the player the sandbox's kit; an enemy its course's (a gun and a pistol, no grenades).
 * - **Coming back**: the player after the rules' wait, at the last checkpoint a lesson gave (its team's spawn points
 *   before one); an enemy never — a lesson is over once its enemies are down.
 * - **Its state** (sim/tutorial/types.ts): the lesson in hand and how far its goal has come. Play is held once the
 *   last lesson is met: the course's result is up.
 * - It is played alone (no link). The sandbox panel's tools are there (F1, or the Cheats handle in the demo): a lesson
 *   shows the way to it, and its cheats start off.
 */
import { SANDBOX_KIT } from "../content/kits";
import { SANDBOX_TEAMS } from "../content/teams";
import { kitLoadout } from "../items/inventory";
import { spawnInTurn } from "../respawn";
import { spawnGroupOf } from "./teams";
import { courseFor, courseOn, playerOf, startCourse, tickCourse, TUTORIAL_SIDE } from "../tutorial/course";
import { TUTORIAL_MODE, type TutorialState } from "../tutorial/types";
import { flingGun, rulesDelay, scoreEnemyKill } from "./mode-sandbox";
import type { GameModeDef } from "./mode-registry";

/** The afternoon a course is walked in: high sun, long enough shadows to read the yard. */
export const TUTORIAL_HOUR = 15;

export const TUTORIAL: GameModeDef<TutorialState> = {
  id: TUTORIAL_MODE,
  name: "Tutorial",
  teams: SANDBOX_TEAMS,
  // The enemies a lesson puts in fight at Easy. Ammunition runs out, as in a match: a reload is a lesson, and the range
  // lays out more (content/tutorial.ts); the panel's cheats are the player's to turn on.
  rules: { teamBotDifficulty: ["", "easy"], infiniteAmmo: false },
  env: { hour: TUTORIAL_HOUR },
  // Nobody but the player at the start: the lessons put their enemies in themselves.
  bots: [0, 0],
  map: "dust-yard",
  scriptedRoster: true,
  setup: (ctx) => startCourse(ctx),
  loadout: (ctx, s) => kitLoadout(s.team === TUTORIAL_SIDE.Enemy ? courseFor(ctx.map.data.def.id).enemyKit : SANDBOX_KIT, s.spawnPrimary),
  spawnAt: (ctx, s, st, joining) => {
    if (joining || s.team !== TUTORIAL_SIDE.Player || st.hasCheckpoint === 0) return spawnInTurn(ctx, s, joining);
    return { index: s.spawnIndex, spawn: { x: st.checkX, y: st.checkY, angle: st.checkAngle, team: spawnGroupOf(ctx.state, s.team) } };
  },
  // The player comes back after the rules' wait; an enemy stays down.
  respawnDelay: (ctx, s) => (s.isBot ? null : rulesDelay(ctx, s)),
  onKill: (ctx, victim, info, st, assist) => {
    if (victim.id === playerOf(ctx.state)?.id) st.falls++;
    scoreEnemyKill(ctx, victim, info, assist, false);
  },
  onDeath: (ctx, victim, info) => flingGun(ctx, victim, info),
  frozen: (_ctx, st) => !courseOn(st),
  tick: (ctx, st) => tickCourse(ctx, st),
  // One whose player is away stands where it was left; gone, it goes.
  away: "stands",
  gone: "out",
};
