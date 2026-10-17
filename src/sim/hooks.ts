/**
 * Hooks (docs/design/foundation.md §3.11, F8): the hook points of a Sim live in sim/hooks/ — one file per family, the
 * list of them and what each is in sim/hooks/index.ts. This module is where the sim has always taken them from.
 */
export { createHooks, HOOK_POINTS, HookList, type DamageHook, type HealHook, type HookOf, type HookPoint, type SimHooks } from "./hooks/index";
