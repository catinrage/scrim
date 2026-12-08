import { scoreValue } from "../hooks/control-values";
/**
 * The Sandbox (foundation P6b; docs/design/foundation.md §3.9): the first
 * game mode, today's rules moved behind the interface, number for number —
 * the golden master holds it byte for byte.
 *
 * - Teams: the raiders (0) and the task force (1), each allied with itself
 *   and hostile to the other (a sim's options may name others: `?teams=`,
 *   `?ffa`).
 * - Loadout: the sandbox's kit (content/kits.ts): the primary the soldier
 *   asked for (`spawnPrimary`: the Carbine unless another, or none), a
 *   sidearm, a knife, one of each grenade.
 * - Spawning: a soldier joining takes its team's spawn points in turn, one
 *   coming back the next free one after the point it used last
 *   (sim/respawn.ts `spawnInTurn`).
 * - Respawn: `rules.respawnDelay` (3 s), a bot's `rules.botRespawnDelay`
 *   (4 s); Space after MIN_DEAD_TIME.
 * - A kill of an enemy scores for the killer (`kills`) and its team
 *   (`TeamState.score`), and its assist for the assister (`assists`,
 *   sim/assists.ts); a friend's, a neutral's or one's own does not.
 * - A death flings the gun in hand along the blow (sim/death.ts).
 * - Building is allowed (`rules.building`: a builder's kit puts buildings up — sim/build/); no other mode allows it.
 * - No clock, no rounds, no end: it plays until the sandbox restarts.
 */
import { SANDBOX_KIT } from "../content/kits";
import { SANDBOX_TEAMS } from "../content/teams";
import type { Assist } from "../assists";
import type { SimContext, SimRead } from "../context";
import type { DamageInfo } from "../damage/types";
import { dropOnDeath } from "../death";
import { kitLoadout } from "../items/inventory";
import { spawnInTurn } from "../respawn";
import type { Soldier } from "../state";
import type { GameModeDef } from "./mode-registry";
import { hostile, score } from "./teams";
import type { KnownSoldier } from "../known";

/** The sandbox keeps nothing of its own. */
export type SandboxState = Record<string, never>;

/**
 * A kill of an enemy scores for the killer and (`team`) its team (sim/teams/teams.ts): not a friend's, a neutral's,
 * one's own; its assist (sim/assists.ts: only an enemy kill has one) for the assister.
 */
export function scoreEnemyKill(ctx: SimContext, victim: Soldier, info: DamageInfo, assist: Assist | null, team = true): void {
  const st = ctx.state;
  const killer = st.soldiers.find((o) => o.id === info.attackerId);
  if (!killer || !hostile(st, killer, victim)) return;
  killer.kills = scoreValue(ctx, -1, killer.id, "kills", killer.kills, killer.kills + 1);
  if (team) score(st, killer.team, 1, ctx);
  const helper = assist ? st.soldiers.find((o) => o.id === assist.id) : undefined;
  if (helper) helper.assists = scoreValue(ctx, -1, helper.id, "assists", helper.assists, helper.assists + 1);
}

/** The respawn delay the rules give (s): a bot's, or a player's. */
export const rulesDelay = (ctx: SimRead, s: Readonly<KnownSoldier>): number => (s.isBot ? ctx.state.rules.botRespawnDelay : ctx.state.rules.respawnDelay);

/** The dead soldier's gun flies loose along the killing blow. */
export const flingGun = (ctx: SimContext, victim: Soldier, info: DamageInfo): void => dropOnDeath(ctx, victim, info.angle);

export const SANDBOX: GameModeDef<SandboxState> = {
  id: "sandbox",
  name: "Sandbox",
  teams: SANDBOX_TEAMS,
  // A builder's kit (the Give picker has it) puts buildings up here: the sandbox allows building (sim/build/).
  rules: { building: true },
  // One bot to fight: Viper.
  bots: [0, 1],
  setup: () => ({}),
  loadout: (_ctx, s) => kitLoadout(SANDBOX_KIT, s.spawnPrimary),
  spawnAt: (ctx, s, _st, joining) => spawnInTurn(ctx, s, joining),
  respawnDelay: rulesDelay,
  onKill: (ctx, victim, info, _st, assist) => scoreEnemyKill(ctx, victim, info, assist),
  onDeath: flingGun,
  link: true,
  // A player away: its body stands where it was left; gone, it goes.
  away: "stands",
  gone: "out",
};
