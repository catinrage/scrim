import { contentAllowed } from "./script-content";
/** Joining through the shared lifecycle, including script-created actors. Called only in an authoritative turn. */
import type { JoinInit } from "./actions";
import type { SimContext } from "./context";
import { askJoin, askSpawned } from "./hooks/life";
import { resetLoadout } from "./loadout";
import { createSoldier } from "./state";
import { botSkin, validSkin } from "./skins";
import { placeAtSpawn } from "./soldiers";
import { guardAtSpawn } from "./spawn-guard";
import { joinedMode, loadoutFor, spawnFor } from "./teams/mode-registry";
import { isTeam, skinsOf, teamDef } from "./teams/teams";

export function joinSoldier(ctx: SimContext & { readonly seed: number }, init: JoinInit): number {
  if (init.actor && !contentAllowed(ctx.state,init.actor,"actor")) return -1;
  if (!isTeam(ctx.state, init.team)) return -1;
  const team = askJoin(ctx, ctx.hooks.join, init.name, init.isBot ?? false, init.team);
  if (team === null) return -1;
  // Its team's members: their skins are dealt round.
  const mates = ctx.state.soldiers.filter((s) => s.team === team);
  // Made bare in its team's body, then dressed in its mode's loadout and put where its mode says (sim/teams/modes.ts).
  const s = createSoldier(ctx.state.nextId++, { ...init, team, x: init.x ?? 0, y: init.y ?? 0, actor: init.actor ?? teamDef(ctx.state, team).actor }, ctx.state, []);
  if (init.kills !== undefined) s.kills = init.kills;
  if (init.deaths !== undefined) s.deaths = init.deaths;
  if (init.assists !== undefined) s.assists = init.assists;
  resetLoadout(ctx.state, s, loadoutFor(ctx, s));
  const spot = spawnFor(ctx, s, true) ?? { index: 0, spawn: ctx.map.data.spawns[0]! };
  s.x = init.x ?? spot.spawn.x;
  s.y = init.y ?? spot.spawn.y;
  const skins = skinsOf(ctx.state, team);
  s.skin = init.isBot && init.skin === undefined ? botSkin(ctx.seed, s.id, mates.map((m) => m.skin), skins) : validSkin(init.skin, skins);
  if (init.x === undefined) placeAtSpawn(s, spot.spawn, ctx.state.rules.armour);
  s.spawnIndex = spot.index;
  // Protected for a while after it spawns (sim/spawn-guard.ts).
  guardAtSpawn(ctx, s);
  ctx.state.soldiers.push(s);
  // A late team member has a roster entry and dead-player camera, without a scored death or dropped spawn kit.
  if (init.waitForRound) { s.alive = false; s.hp = 0; s.respawnTimer = -1; s.spawnGuard = 0; }
  askSpawned(ctx, ctx.hooks.spawn, s, "join");
  ctx.emit("spawn", { soldierId: s.id, team: s.team, x: s.x, y: s.y, angle: s.aim });
  // What its mode gives one who joins (a mode of rounds: its first money, the freeze's hold).
  joinedMode(ctx, s);
  return s.id;
}
