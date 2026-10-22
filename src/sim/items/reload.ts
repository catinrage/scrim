import { ammoChange } from "../hooks/control-values";
/**
 * Reloads (PLAN §4) of an item's ammunition (`AmmoUse.reload`,
 * sim/items/types.ts) in a pair of hands. Two kinds:
 *
 * - **mag**: the whole magazine over `time`, in keyframes the rig and audio
 *   follow — start, magOut, magIn, bolt (MAG_STAGES' shares, unless the item
 *   names its own) — then `done`, when the rounds move from the reserve into
 *   the magazine.
 * - **shell** (Scattergun): `start` (hand to the loading port), then one
 *   `shell` event per shell inserted every `perShell`, then `bolt` (the pump)
 *   and `done`. Pulling the trigger with a shell in the tube interrupts it
 *   (the trigger calls stopReload and fires).
 *
 * `HandState.reloadStage` is the stage in progress and `reloadTimer` the
 * seconds left in it. Stage timers carry their remainders so a reload lasts
 * its full time to within one tick. With infinite ammo the reserve is never
 * spent (a reload still has to happen).
 */
import type { SimContext } from "../context";
import type { AmmoUse, ItemDef, ReloadDef } from "./types";
import { throwPartClip } from "./clip";
import { mountOf, ownHands, type Hands, type HandState } from "./wielder";
import { scopeTo } from "./zoom";
import type { ReloadStage, SimRules, Soldier } from "../state";
import { wieldedDef, type ItemInstance } from "./inventory";
import { TICK_DT } from "../types";
import { askReload } from "../hooks/items";

/** Magazine reload stages and their share of the reload time, in order: every magazine's unless it names its own. */
export const MAG_STAGES: readonly (readonly [ReloadStage, number])[] = [
  ["start", 0.15],
  ["magOut", 0.45],
  ["magIn", 0.2],
  ["bolt", 0.2],
];
/** Shell reloads: seconds to bring the hand to the port, and for the closing pump, unless the item says. */
export const SHELL_START = 0.25;
export const SHELL_PUMP = 0.3;

const NO_RELOAD: ReloadDef = { kind: "none" };

/** How an item reloads ("none": a blade, a grenade). */
export const reloadOf = (def: ItemDef): ReloadDef => def.ammo?.reload ?? NO_RELOAD;

const magStages = (reload: Extract<ReloadDef, { kind: "mag" }>): readonly (readonly [ReloadStage, number])[] => reload.stages ?? MAG_STAGES;

/** Seconds a reload stage lasts (for animation timing). */
export function stageDuration(reload: ReloadDef, stage: ReloadStage): number {
  if (reload.kind === "shell") {
    if (stage === "start") return reload.start ?? SHELL_START;
    if (stage === "shell") return reload.perShell;
    return stage === "bolt" ? (reload.pump ?? SHELL_PUMP) : 0;
  }
  if (reload.kind !== "mag") return 0;
  const entry = magStages(reload).find(([name]) => name === stage);
  return entry ? entry[1] * reload.time : 0;
}

/**
 * A round leaves the magazine: a shot (every pellet of it), a launch, a pulse of a chainsaw's fuel — the one place a
 * firing spends one. Under `rules.noReloads` (the sandbox's "No reloads") it spends nothing: the magazine never runs
 * dry, a launcher stays loaded; the heat, the spin and the charge are the trigger's and still apply.
 */
export function spendRound(rules: Readonly<Pick<SimRules, "noReloads">>, item: ItemInstance, ctx?: SimContext, soldierId = -1): boolean {
  if (!rules.noReloads) {
    if (ctx) return ammoChange(ctx, soldierId, item, { mag: item.mag - 1 }, "fire");
    item.mag--;
  }
  return true;
}

/** A reload would do something: a reloadable item, not full, rounds to load. */
export function canReload(item: ItemInstance | null, ammo: AmmoUse | undefined, rules: SimRules): boolean {
  if (!item || !ammo || ammo.reload.kind === "none" || item.mag >= ammo.magazine) return false;
  return rules.infiniteAmmo || item.reserve > 0;
}

/** Begin reloading `def` (`item`: what is loaded — a part-spent en-bloc clip in it is thrown out first: ./clip.ts). */
export function startReload(ctx: SimContext, w: Hands, def: ItemDef, item?: ItemInstance | null): void {
  // Its hooks may keep it from starting (sim/hooks/items.ts).
  if (ctx.hooks.reload.size > 0 && !askReload(ctx, ctx.hooks.reload, w.id, def.id, item?.uid ?? -1, item?.mag ?? 0, item?.reserve ?? 0)) return;
  scopeTo(ctx, w, 0);
  w.hands.reloadStage = "start";
  w.hands.reloadTimer = stageDuration(reloadOf(def), "start");
  ctx.emit("reload", { soldierId: w.id, weapon: def.id, stage: "start", ...mountOf(w) });
  if (item) throwPartClip(ctx, w, item, def);
}

/** Stop a soldier's reload in progress (a switch, a pickup, death). Rounds already loaded stay loaded. */
export function cancelReload(ctx: SimContext, s: Soldier): void {
  if (isReloading(s)) stopReload(ctx, ownHands(s), wieldedDef(s));
}

/** Stop the reload in progress in these hands (a fresh trigger press cuts a shell reload short). */
export function stopReload(ctx: SimContext, w: Hands, def: ItemDef): void {
  const h = w.hands;
  if (!isReloading(h)) return;
  h.reloadStage = "idle";
  h.reloadTimer = 0;
  ctx.emit("reload", { soldierId: w.id, weapon: def.id, stage: "cancel", ...mountOf(w) });
}

/** A reload is in progress. */
export const isReloading = (h: HandState): boolean => h.reloadStage !== "idle";

/** Advance a reload in progress by one tick: `item` is what is being loaded, `def` its definition. */
export function stepReload(ctx: SimContext, w: Hands, item: ItemInstance | null, def: ItemDef): void {
  const h = w.hands;
  if (!isReloading(h)) return;
  // (Faster in hands a tuning speeds: sim/scripts/tune.ts — exactly a tick's time with none.)
  h.reloadTimer -= TICK_DT * (w.reloadPace ?? 1);
  // Stages shorter than a tick may end together.
  while (isReloading(h) && h.reloadTimer <= 1e-9) advance(ctx, w, item, def);
}

function enter(ctx: SimContext, w: Hands, def: ItemDef, stage: ReloadStage): void {
  w.hands.reloadStage = stage;
  w.hands.reloadTimer += stageDuration(reloadOf(def), stage);
  ctx.emit("reload", { soldierId: w.id, weapon: def.id, stage, ...mountOf(w) });
}

function finish(ctx: SimContext, w: Hands, def: ItemDef): void {
  w.hands.reloadStage = "idle";
  w.hands.reloadTimer = 0;
  ctx.emit("reload", { soldierId: w.id, weapon: def.id, stage: "done", ...mountOf(w) });
}

function advance(ctx: SimContext, w: Hands, item: ItemInstance | null, def: ItemDef): void {
  const ammo = def.ammo;
  if (!item || !ammo || ammo.reload.kind === "none") {
    stopReload(ctx, w, def);
    return;
  }
  const h = w.hands;
  const reload = ammo.reload;
  const infinite = ctx.state.rules.infiniteAmmo;
  if (reload.kind === "mag") {
    const stages = magStages(reload);
    const next = stages[stages.findIndex(([name]) => name === h.reloadStage) + 1];
    if (next) {
      enter(ctx, w, def, next[0]);
      return;
    }
    const take = infinite ? ammo.magazine - item.mag : Math.min(ammo.magazine - item.mag, item.reserve);
    ammoChange(ctx, w.id, item, { mag: item.mag + take, reserve: infinite ? item.reserve : item.reserve - take }, "reload");
    finish(ctx, w, def);
    return;
  }
  switch (h.reloadStage) {
    case "start":
      // The first shell goes in one perShell from now; its event marks the insertion.
      h.reloadStage = "shell";
      h.reloadTimer += reload.perShell;
      return;
    case "shell": {
      if (!ammoChange(ctx, w.id, item, { mag: item.mag + 1, reserve: infinite ? item.reserve : item.reserve - 1 }, "reload")) { stopReload(ctx, w, def); return; }
      ctx.emit("reload", { soldierId: w.id, weapon: def.id, stage: "shell", ...mountOf(w) });
      if (item.mag < ammo.magazine && (infinite || item.reserve > 0)) h.reloadTimer += reload.perShell;
      else enter(ctx, w, def, "bolt");
      return;
    }
    default:
      finish(ctx, w, def);
  }
}
