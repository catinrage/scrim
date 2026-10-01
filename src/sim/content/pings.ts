/**
 * The pings (sim/pings.ts), Dota 2's: the kinds a player picks — the plain ping (a quick ping, the wheel's middle),
 * and the wheel's "Enemy here", "Go here", "Danger", "Defend here", "Need help" — and the two the context makes of the
 * plain ping and "Enemy here": on an enemy the pinger's side sees, "Enemy spotted" (it rides the enemy while they see
 * it, then holds 2 s where it was last seen); on a thing E acts on, "Item here" (it follows it). What a player's bot
 * teammates do about each is its `bots` (sim/bot-orders.ts). How each looks and sounds is the client's
 * (client/looks/ping-looks.ts).
 *
 * APPEND-ONLY: `Command.ping` names a kind by its index here.
 */
import type { PingDef } from "../ping-types";

/** The plain ping: a spot on the map (white). */
const SPOT: PingDef = { id: "spot", life: 5, onEnemy: "spotted", onThing: "item" };
/** "Enemy here" (red): the nearest two bots go and check it. */
const ENEMY: PingDef = { id: "enemy", life: 5, onEnemy: "spotted", bots: { order: "check", count: 2, reach: 35, time: 16, stay: 2 } };
/** "Go here" (blue): up to three bots near it or the pinger walk there and wait a while. */
const GO: PingDef = { id: "go", life: 5, bots: { order: "go", count: 3, reach: 45, time: 25, stay: 8 } };
/** "Danger" (orange): a warning to the players; bots do nothing about it. */
const DANGER: PingDef = { id: "danger", life: 5 };
/** "Defend here" (green): two bots go there and hold it, watching outward. */
const DEFEND: PingDef = { id: "defend", life: 5, bots: { order: "hold", count: 2, reach: 45, time: 45, stay: 30 } };
/** "Need help" (yellow): the nearest two bots come, from further off than for "Go here". */
const HELP: PingDef = { id: "help", life: 5, bots: { order: "go", count: 2, reach: 80, time: 30, stay: 8 } };
/** "Enemy spotted": the plain ping or "Enemy here" on an enemy its side sees; bots check where it is. */
const SPOTTED: PingDef = { id: "spotted", life: 5, attach: "enemy", hold: 2, fallback: "enemy", bots: ENEMY.bots! };
/** "Item here": the plain ping on a weapon, an item, a crate, a gun or a vehicle. */
const ITEM: PingDef = { id: "item", life: 5, attach: "thing", fallback: "spot" };

export const PING_DEFS: readonly PingDef[] = [SPOT, ENEMY, GO, DANGER, DEFEND, HELP, SPOTTED, ITEM];
