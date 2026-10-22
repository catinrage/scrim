/**
 * Every hook point of a Sim (docs/design/foundation.md §3.11, F8; M10 SC2): ordered, deterministic lists of
 * functions the sim calls at defined points, where a game mode — and a script, through its host (SC3) — may read what
 * is about to happen, change it or cancel it. Events are notifications (sim/scripts/bus.ts is the scripts' way to
 * hear them); hooks are interventions.
 *
 * A hook is configuration, like the map: a Sim built with the same mode and scripts has the same hooks in the same
 * order, so determinism holds. It writes the sim only through its API (applyDamage, heal …), never reads a clock or
 * Math.random (sim/scripts/env.ts: what a script has instead), and keeps its own data in the state. Hooks belong to a
 * Sim (`ctx.hooks`), not to the module: they survive `reset()`. A prediction's context has lists of its own (empty
 * but for its own two: sim/predict.ts), so a script's hooks run on the server alone.
 *
 * The points, by family (each file says what change and cancel mean at each):
 *
 * | family              | points                                                                    |
 * | ------------------- | ------------------------------------------------------------------------- |
 * | ./step.ts           | preStep, postStep                                                          |
 * | ./life.ts           | join, spawn, death, respawnDelay                                           |
 * | ./harm.ts           | damage (before armour), hurt (after armour), heal, statusApply, statusExpire |
 * | ./items.ts          | fire, reload, pickup, drop, interact                                       |
 * | ./economy.ts        | buy                                                                        |
 * | ./sound.ts          | footstep, noise                                                            |
 * | ./match.ts          | roundPhase, matchEnd                                                       |
 * | ./zones.ts          | zoneEnter, zoneLeave                                                       |
 *
 * The server's own (chat is relayed by the server, not stepped by the sim): server/hooks.ts — chat, command,
 * teamChange.
 */
import { CONTROL_POINTS, type ControlHooks } from "./control";
import type { DamageHook, HealHook, HurtHook, StatusApplyHook, StatusExpireHook } from "./harm";
import type { BuyHook } from "./economy";
import type { DropHook, FireHook, InteractHook, PickupHook, ReloadHook } from "./items";
import type { DeathHook, JoinHook, RespawnHook, SpawnHook, SuicideHook } from "./life";
import { HookList } from "./list";
import type { MatchEndHook, RoundPhaseHook } from "./match";
import type { FootstepHook, NoiseHook } from "./sound";
import type { StepHook } from "./step";
import type { ZoneHook } from "./zones";

/** Every hook point of a Sim. */
export interface SimHooks extends ControlHooks {
  readonly damage: HookList<DamageHook>;
  readonly heal: HookList<HealHook>;
  // appended (M10 SC2)
  readonly preStep: HookList<StepHook>;
  readonly postStep: HookList<StepHook>;
  readonly join: HookList<JoinHook>;
  readonly spawn: HookList<SpawnHook>;
  readonly death: HookList<DeathHook>;
  readonly respawnDelay: HookList<RespawnHook>;
  readonly hurt: HookList<HurtHook>;
  readonly statusApply: HookList<StatusApplyHook>;
  readonly statusExpire: HookList<StatusExpireHook>;
  readonly fire: HookList<FireHook>;
  readonly reload: HookList<ReloadHook>;
  readonly pickup: HookList<PickupHook>;
  readonly drop: HookList<DropHook>;
  readonly interact: HookList<InteractHook>;
  readonly buy: HookList<BuyHook>;
  readonly footstep: HookList<FootstepHook>;
  readonly noise: HookList<NoiseHook>;
  readonly roundPhase: HookList<RoundPhaseHook>;
  readonly matchEnd: HookList<MatchEndHook>;
  readonly zoneEnter: HookList<ZoneHook>;
  readonly zoneLeave: HookList<ZoneHook>;
  readonly suicide: HookList<SuicideHook>;
}

/** A hook point's name. */
export type HookPoint = keyof SimHooks;

/** What a hook of point `K` is. */
export type HookOf<K extends HookPoint> = SimHooks[K] extends HookList<infer F> ? F : never;

/** Every hook point, in the table's order (what a host lists, what a test walks). */
export const HOOK_POINTS: readonly HookPoint[] = [
  "damage",
  "heal",
  "preStep",
  "postStep",
  "join",
  "spawn",
  "death",
  "respawnDelay",
  "hurt",
  "statusApply",
  "statusExpire",
  "fire",
  "reload",
  "pickup",
  "drop",
  "interact",
  "buy",
  "footstep",
  "noise",
  "roundPhase",
  "matchEnd",
  "zoneEnter",
  "zoneLeave",
  "suicide",
  ...CONTROL_POINTS,
];

export function createHooks(): SimHooks {
  const out: Record<string, HookList<never>> = {};
  for (const point of HOOK_POINTS) out[point] = new HookList();
  return out as unknown as SimHooks;
}

export { HookList } from "./list";
export type { DamageHook, HealHook } from "./harm";
