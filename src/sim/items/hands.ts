/**
 * The weapon state machine (PLAN §4), run once per tick for each living
 * soldier after movement:
 *
 *   timers → switching (1–4, wheel, Q) → E pickup / G drop → reload → trigger
 *   → spread / recoil recovery
 *
 * Trigger rules: `auto` and `pump` fire while Fire is held; `semi` and `bolt`
 * need a fresh press (a press held through a draw or a reload is spent). A
 * press made while the gun cycles is kept (`Soldier.triggerArmed`) and fires
 * the moment the cycle ends — if Fire is still held then (CS), or was let go
 * only within the cycle's last TRIGGER_BUFFER — so clicking faster than the
 * gun cycles never fires slower; still one round per press.
 * Held auto fire carries the cooldown's remainder into the next shot so the
 * rate is exact on average; everything else waits a whole cycle. Firing an
 * empty gun clicks (`dryfire`) and starts a reload if there is anything to
 * load. A shell reload is interrupted by a fresh trigger press with a shell
 * in the tube. Alt scopes the Longshot (level 1, 2, off) and stabs with the
 * knife. Grenades (slot 4) are switched to here and thrown by
 * sim/items/throw.ts (pin, hold to aim, release to throw).
 */
import { BUTTON, hasButton, pressedNow, type Command } from "../command";
import type { SimContext } from "../context";
import { fireGun } from "./hitscan";
import { stepGrenadeHand } from "./throw";
import { heldItem, setScope } from "../loadout";
import { swingKnife } from "./melee";
import { dropHeld, tryPickup } from "../pickup";
import { cancelReload, canReload, startReload, stepReload } from "../reload";
import { activeWeapon } from "../soldiers";
import { recoverAccuracy } from "../spread";
import type { Soldier } from "../state";
import { handleSwitching } from "../switching";
import { TICK_DT } from "../types";
import { fireInterval, WEAPONS, type WeaponDef } from "../weapons-data";

/**
 * A semi-automatic or bolt press made while the gun cycles survives being let
 * go once the cycle has this long left (s): the Sidearm's whole cycle, the
 * last moment of the Longshot's bolt.
 */
export const TRIGGER_BUFFER = 0.15;

/** One tick of a living soldier's weapons. `cmd` is sanitised; `s.buttons` still holds last tick's buttons. */
export function stepWeapons(ctx: SimContext, s: Soldier, cmd: Command): void {
  const prev = s.buttons;
  // Was the weapon still cycling when this tick began? (Only then does a shot carry the remainder.)
  const cycling = s.fireCooldown > 0;
  s.fireCooldown -= TICK_DT;
  s.drawTimer = Math.max(0, s.drawTimer - TICK_DT);
  s.actionTimer = Math.max(0, s.actionTimer - TICK_DT);

  handleSwitching(ctx, s, cmd);
  if (pressedNow(cmd.buttons, prev, BUTTON.Use)) tryPickup(ctx, s);
  if (pressedNow(cmd.buttons, prev, BUTTON.Drop)) dropHeld(ctx, s);

  const def = WEAPONS[activeWeapon(s)];
  stepReload(ctx, s, def);
  let fired = false;
  if (def.mode === "melee") fired = stepKnife(ctx, s, def, cmd, cycling);
  else if (def.mode === "throw") stepGrenadeHand(ctx, s, cmd);
  else fired = stepGun(ctx, s, def, cmd, prev, cycling);
  if (!fired) s.fireCooldown = Math.max(0, s.fireCooldown);
  recoverAccuracy(s, def, TICK_DT, fired);
}

function stepGun(ctx: SimContext, s: Soldier, def: WeaponDef, cmd: Command, prev: number, cycling: boolean): boolean {
  const item = heldItem(s);
  if (!item || item.id !== def.id) return false;
  const rules = ctx.state.rules;
  const ready = s.drawTimer <= 0;
  if (def.scopes && pressedNow(cmd.buttons, prev, BUTTON.Alt) && ready && s.reloadStage === "idle") {
    setScope(ctx, s, (s.scope + 1) % (def.scopes + 1));
  }
  if (pressedNow(cmd.buttons, prev, BUTTON.Reload) && ready && s.reloadStage === "idle" && canReload(s, def, rules)) {
    startReload(ctx, s, def);
  }
  // A press held through a draw is spent.
  if (!ready) {
    s.triggerArmed = false;
    return false;
  }
  const held = hasButton(cmd.buttons, BUTTON.Fire);
  const press = pressedNow(cmd.buttons, prev, BUTTON.Fire);
  const needsPress = def.mode === "semi" || def.mode === "bolt";
  if (needsPress && press) s.triggerArmed = true;
  // Let go with more than TRIGGER_BUFFER of the cycle to run: that press is spent (a quick click near its end is kept).
  if (!held && s.fireCooldown > TRIGGER_BUFFER) s.triggerArmed = false;
  if (!held && !s.triggerArmed) return false;
  if (s.reloadStage !== "idle") {
    s.triggerArmed = false;
    if (!held || def.reloadKind !== "shell" || !press || item.mag <= 0) return false;
    cancelReload(ctx, s);
  }
  if (s.fireCooldown > 0) return false;
  if (needsPress && !s.triggerArmed) return false;
  // The pull this tick: a fresh press, or (semi / bolt) one kept through the cycle.
  const pull = press || (needsPress && s.triggerArmed);
  s.triggerArmed = false;
  if (item.mag <= 0) {
    if (canReload(s, def, rules)) {
      ctx.emit("dryfire", { soldierId: s.id, weapon: def.id });
      startReload(ctx, s, def);
    } else if (pull) {
      ctx.emit("dryfire", { soldierId: s.id, weapon: def.id });
    }
    return false;
  }
  const carry = cycling && !needsPress ? s.fireCooldown : 0;
  fireGun(ctx, s, def, item);
  s.fireCooldown = fireInterval(def) + carry;
  return true;
}

function stepKnife(ctx: SimContext, s: Soldier, def: WeaponDef, cmd: Command, cycling: boolean): boolean {
  if (s.drawTimer > 0 || s.fireCooldown > 0) return false;
  const slash = hasButton(cmd.buttons, BUTTON.Fire);
  const stab = !slash && hasButton(cmd.buttons, BUTTON.Alt);
  if (!slash && !stab) return false;
  swingKnife(ctx, s, def, stab);
  const interval = 60 / (stab ? (def.altRpm ?? def.rpm) : def.rpm);
  s.fireCooldown = interval + (cycling ? s.fireCooldown : 0);
  s.actionTimer = interval;
  s.sinceShot = 0;
  return true;
}
