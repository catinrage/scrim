/**
 * Base war (sim/basewar/; the design: the base-war doc): two bases face each other across a town. Each player earns
 * money (a drip, and kills' bounties), spends it on spawners — buildings that send squads of units down the lanes on
 * their own timer — and the units fight on their own until one HQ falls.
 *
 * - **Teams**: the sandbox's two, each allied with itself, hostile to the other; a base each, shared by its players.
 * - **Money** is each player's own (sim/basewar/economy.ts); **orders** spend it (the `order` action:
 *   sim/basewar/orders.ts — build, upgrade, age, lane, rally, stance).
 * - **The cap**: 200 living units a side; at it, the side's spawners wait (sim/basewar/cap.ts).
 * - **What wins**: wrecking the enemy HQ — shielded until its side holds no forward pad and has lost three
 *   buildings (sim/basewar/shield.ts). No time limit by default.
 * - **The players have no bodies**: they command from above (the client's commander view), on the bench
 *   (sim/basewar/bench.ts). A player may **possess** a unit of its side (the orders "possess" and "release":
 *   sim/basewar/possess.ts): its body stands up in the unit's place with its gun, and is benched again when it lets
 *   go or dies. A side with no player gets a bot commander, level 1 (sim/basewar/bot.ts), by itself.
 * - **Everyone knows everything**: its state is public, and there is no fog of war.
 * - The turrets are the sentries a kit puts up elsewhere, here by order, on the build ground or a pad held.
 */
import { BASEWAR_OPTIONS } from "../content/basewar";
import { SANDBOX_KIT } from "../content/kits";
import { SANDBOX_TEAMS } from "../content/teams";
import { giveOrder } from "../basewar/orders";
import { joinBaseWar, soldierKilled, startBaseWar, tickBaseWar, unitKilled } from "../basewar/rules";
import { BASEWAR_MODE, type BaseWarState } from "../basewar/types";
import { kitLoadout } from "../items/inventory";
import { spawnInTurn } from "../respawn";
import { matchOver, playing } from "./match";
import { MATCH_RETUNES } from "./retunes";
import { flingGun, scoreEnemyKill } from "./mode-sandbox";
import type { GameModeDef } from "./mode-registry";

/** What an order may put up: the tier 1 spawners (a tier up is an upgrade's), and the sentries as turrets. */
export const BASEWAR_BUILDS: readonly string[] = [
  "barracks",
  "rocket-range",
  "sniper-lodge",
  "field-hospital",
  "motor-pool",
  "airfield",
  "barracks-assault",
  "barracks-marksmen",
  "sentry-turret",
  "flame-sentry",
  "spotter-mortar",
  "interceptor",
  "tesla-coil",
];

export const BASEWAR: GameModeDef<BaseWarState> = {
  id: BASEWAR_MODE,
  name: "Base War",
  teams: SANDBOX_TEAMS,
  options: BASEWAR_OPTIONS,
  // No fog: everything is seen. Turrets keep firing (nobody restocks them), and the units' blows from afar count.
  rules: { fogOfWar: false, infiniteAmmo: true, building: true, offscreenDamage: true },
  buildings: BASEWAR_BUILDS,
  retunes: MATCH_RETUNES,
  // A side with no player gets a bot commander by itself (sim/basewar/bench.ts): no bots to set.
  bots: [0, 0],
  scriptedRoster: true,
  // Its own town: two walled bases, three lanes and nine forward pads (maps/old-town/).
  map: "old-town",
  setup: (ctx, o) => startBaseWar(ctx, o),
  loadout: (_ctx, s) => kitLoadout(SANDBOX_KIT, s.spawnPrimary),
  spawnAt: (ctx, s, _st, joining) => spawnInTurn(ctx, s, joining),
  // A commander has no body to bring back (sim/basewar/bench.ts).
  respawnDelay: () => null,
  onJoin: (ctx, s, st) => joinBaseWar(ctx, st, s),
  onKill: (ctx, victim, info, st, assist) => {
    if (!playing(st)) return;
    scoreEnemyKill(ctx, victim, info, assist, false);
    soldierKilled(ctx, st, victim, info);
  },
  onDeath: (ctx, victim, info) => flingGun(ctx, victim, info),
  frozen: (_ctx, st) => matchOver(st),
  tick: (ctx, st) => tickBaseWar(ctx, st),
  order: (ctx, s, order, args, st) => giveOrder(ctx, st, s, order, args),
  onUnitDeath: (ctx, d, st) => unitKilled(ctx, st, d),
  tools: false,
  away: "bot",
  gone: "bot",
};
