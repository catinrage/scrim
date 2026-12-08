import { DEADWATCH_SPAWN_KIT, DEADWATCH_INFECTED_KIT, DEADWATCH_BUILDINGS } from "../content/deadwatch";
/** Rules and menu identity for the bundled custom game. Wave, loot and economy logic is the sandboxed script's. */
import { NIGHTFALL_TEAMS } from "../content/nightfall";
import { spawnInTurn } from "../respawn";
import { scoreEnemyKill } from "./mode-sandbox";
import type { GameModeDef } from "./mode-registry";

export const DEADWATCH: GameModeDef = {
  id: "deadwatch", name: "Deadwatch", map: "quarantine", teams: NIGHTFALL_TEAMS,
  bots: [0, 0], scriptedRoster: true, tools: false, link: true, away: "stands", gone: "out", hurry: false,
  rules: { friendlyFire: false, infiniteAmmo: false, noReloads: false, armour: false, fogOfWar: false, radar: true, regen: false, building: true, vehicles: false, tools: false, spawnProtection: 0 },
  buildings: DEADWATCH_BUILDINGS,
  env: { hour: 23, moonlight: 0.3 },
  setup: () => ({}),
  loadout: (_ctx, s) => s.isBot ? DEADWATCH_INFECTED_KIT : DEADWATCH_SPAWN_KIT,
  spawnAt: (ctx, s, _st, joining) => spawnInTurn(ctx, s, joining),
  respawnDelay: () => null,
  onKill: (ctx, victim, info, _st, assist) => scoreEnemyKill(ctx, victim, info, assist, false),
};
