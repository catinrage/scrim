/**
 * Spawn protection (the playtest round): after each spawn — joining, respawning — a soldier is protected for
 * `rules.spawnProtection` seconds, counted down by its ticks (`Soldier.spawnGuard`). A bare sim has none; the game
 * gives each spawn its mode's (a mode's `rules` may set it), else SPAWN_PROTECTION (`gameSpawnProtection`). While it
 * lasts:
 *
 * - no blow hurts it (sim/damage/damage.ts): a round, a blade, a blast, fire, gas, a hull running it down — each is
 *   turned away whole (no hit points, no armour, no aim punch, no status it carries), and a `deflect` event says
 *   where it struck (the looks' spark); a status that hurts or holds (burning, bleeding, gas, a taser's stun) takes
 *   no dose (sim/damage/status.ts);
 * - bots do not pick it as a target (sim/bot-senses.ts `visibleEnemy`): no shot is wasted on it.
 *
 * It ends early, as in CS, the moment the soldier attacks or uses something (`ENDS_GUARD`: its own events —
 * a shot, a swing, a beam, a stream, a launch, a throw, a consumable used, something placed or set off).
 * All of it is deterministic: state, ticks and events only.
 */
import type { SimContext } from "./context";
import type { DamageInfo, StatusDef } from "./damage/types";
import type { SimEvent, SimEventType } from "./events";
import type { Soldier } from "./state";
import type { GameModeDef } from "./teams/mode-registry";
import { TICK_DT } from "./types";
import type { KnownSoldier } from "./known";

/** Seconds of spawn protection a game gives when its mode does not say (the playtest: "a short duration"). */
export const SPAWN_PROTECTION = 3;

/** The spawn protection a game plays mode `mode` with: the mode's own (its `rules`), else SPAWN_PROTECTION. */
export const gameSpawnProtection = (mode: Pick<GameModeDef, "rules">): number => mode.rules?.spawnProtection ?? SPAWN_PROTECTION;

/** A soldier's own events that end its spawn protection: it fired, threw, or used an item. */
export const ENDS_GUARD: ReadonlySet<SimEventType> = new Set<SimEventType>(["shot", "melee", "beam", "stream", "launch", "throw", "use", "deploy", "detonate", "vest"]);

/** Is soldier `s` protected now? */
export const guarded = (s: Readonly<KnownSoldier>): boolean => s.spawnGuard > 0;

/** It (re)spawned: protected for the rules' time. */
export function guardAtSpawn(ctx: Pick<SimContext, "state">, s: Soldier): void {
  s.spawnGuard = Math.max(0, ctx.state.rules.spawnProtection);
}

/** One tick of a living soldier's protection running out. */
export function wearGuard(s: Soldier): void {
  if (s.spawnGuard > 0) s.spawnGuard = Math.max(0, s.spawnGuard - TICK_DT);
}

/** An event of the sim (Sim.emit): one of a soldier's own that ends its protection ends it. */
export function endGuardOn(ctx: Pick<SimContext, "state">, e: SimEvent): void {
  if (!ENDS_GUARD.has(e.type)) return;
  const id = (e as { soldierId?: number }).soldierId;
  for (const s of ctx.state.soldiers) {
    if (s.id !== id) continue;
    s.spawnGuard = 0;
    return;
  }
}

/**
 * A blow struck a protected soldier: it does nothing. A blow that lands (not a status's own pulse) says so with a
 * `deflect` event, where it struck. The damage dealt: none.
 */
export function deflectBlow(ctx: Pick<SimContext, "emit">, s: Soldier, blow: DamageInfo): number {
  if (!blow.pulse) ctx.emit("deflect", { soldierId: s.id, attackerId: blow.attackerId, source: blow.source, damageType: blow.type, x: blow.x, y: blow.y, z: blow.z, angle: blow.angle });
  return 0;
}

/** A dose of a status that hurts or holds (burning, bleeding, gas, a stun) does not take on a protected soldier. */
export function guardRefuses(bearer: object, def: StatusDef): boolean {
  const guard = (bearer as Partial<Soldier>).spawnGuard ?? 0;
  return guard > 0 && (def.damage !== undefined || def.holds === true);
}
