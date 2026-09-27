/**
 * Reloads (PLAN §4). Two kinds:
 *
 * - **mag**: the whole magazine over `reloadTime`, in keyframes the rig and
 *   audio follow — start, magOut, magIn, bolt — then `done`, when the rounds
 *   move from the reserve into the magazine.
 * - **shell** (Scattergun): `start` (hand to the loading port), then one
 *   `shell` event per shell inserted every `reloadTime`, then `bolt` (the
 *   pump) and `done`. Pulling the trigger with a shell in the tube interrupts
 *   it (the weapon code calls cancelReload and fires).
 *
 * `Soldier.reloadStage` is the stage in progress and `reloadTimer` the
 * seconds left in it. Stage timers carry their remainders so a reload lasts
 * its full time to within one tick. With infinite ammo the reserve is never
 * spent (a reload still has to happen).
 */
import type { SimContext } from "./context";
import { heldItem, setScope } from "./loadout";
import { activeWeapon } from "./soldiers";
import type { ReloadStage, SimRules, Soldier } from "./state";
import { TICK_DT } from "./types";
import type { WeaponDef } from "./weapons-data";

/** Magazine reload stages and their share of the reload time, in order. */
export const MAG_STAGES: readonly (readonly [ReloadStage, number])[] = [
  ["start", 0.15],
  ["magOut", 0.45],
  ["magIn", 0.2],
  ["bolt", 0.2],
];
/** Shell reloads: seconds to bring the hand to the port, and for the closing pump. */
export const SHELL_START = 0.25;
export const SHELL_PUMP = 0.3;

/** Seconds a reload stage lasts for a weapon (for animation timing). */
export function stageDuration(def: WeaponDef, stage: ReloadStage): number {
  if (def.reloadKind === "shell") {
    if (stage === "start") return SHELL_START;
    if (stage === "shell") return def.reloadTime;
    return stage === "bolt" ? SHELL_PUMP : 0;
  }
  const entry = MAG_STAGES.find(([name]) => name === stage);
  return entry ? entry[1] * def.reloadTime : 0;
}

/** A reload would do something: a reloadable gun, not full, rounds to load. */
export function canReload(s: Soldier, def: WeaponDef, rules: SimRules): boolean {
  const item = heldItem(s);
  if (!item || def.reloadKind === "none" || item.mag >= def.magazine) return false;
  return rules.infiniteAmmo || item.reserve > 0;
}

export function startReload(ctx: SimContext, s: Soldier, def: WeaponDef): void {
  setScope(ctx, s, 0);
  s.reloadStage = "start";
  s.reloadTimer = stageDuration(def, "start");
  ctx.emit("reload", { soldierId: s.id, weapon: def.id, stage: "start" });
}

/** Stop a reload in progress (switch, pickup, shotgun trigger). Rounds already loaded stay loaded. */
export function cancelReload(ctx: SimContext, s: Soldier): void {
  if (s.reloadStage === "idle") return;
  s.reloadStage = "idle";
  s.reloadTimer = 0;
  ctx.emit("reload", { soldierId: s.id, weapon: activeWeapon(s), stage: "cancel" });
}

/** A reload is in progress. */
export const isReloading = (s: Soldier): boolean => s.reloadStage !== "idle";

/** Advance a reload in progress by one tick. */
export function stepReload(ctx: SimContext, s: Soldier, def: WeaponDef): void {
  if (!isReloading(s)) return;
  s.reloadTimer -= TICK_DT;
  // Stages shorter than a tick may end together.
  while (isReloading(s) && s.reloadTimer <= 1e-9) advance(ctx, s, def);
}

function enter(ctx: SimContext, s: Soldier, def: WeaponDef, stage: ReloadStage): void {
  s.reloadStage = stage;
  s.reloadTimer += stageDuration(def, stage);
  ctx.emit("reload", { soldierId: s.id, weapon: def.id, stage });
}

function finish(ctx: SimContext, s: Soldier, def: WeaponDef): void {
  s.reloadStage = "idle";
  s.reloadTimer = 0;
  ctx.emit("reload", { soldierId: s.id, weapon: def.id, stage: "done" });
}

function advance(ctx: SimContext, s: Soldier, def: WeaponDef): void {
  const item = heldItem(s);
  if (!item) {
    cancelReload(ctx, s);
    return;
  }
  const infinite = ctx.state.rules.infiniteAmmo;
  if (def.reloadKind === "mag") {
    const next = MAG_STAGES[MAG_STAGES.findIndex(([name]) => name === s.reloadStage) + 1];
    if (next) {
      enter(ctx, s, def, next[0]);
      return;
    }
    const take = infinite ? def.magazine - item.mag : Math.min(def.magazine - item.mag, item.reserve);
    item.mag += take;
    if (!infinite) item.reserve -= take;
    finish(ctx, s, def);
    return;
  }
  switch (s.reloadStage) {
    case "start":
      // The first shell goes in one reloadTime from now; its event marks the insertion.
      s.reloadStage = "shell";
      s.reloadTimer += def.reloadTime;
      return;
    case "shell": {
      item.mag++;
      if (!infinite) item.reserve--;
      ctx.emit("reload", { soldierId: s.id, weapon: def.id, stage: "shell" });
      if (item.mag < def.magazine && (infinite || item.reserve > 0)) s.reloadTimer += def.reloadTime;
      else enter(ctx, s, def, "bolt");
      return;
    }
    default:
      finish(ctx, s, def);
  }
}
