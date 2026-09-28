/**
 * The weapon state machine (PLAN §4), run once per tick for each living
 * soldier after movement:
 *
 *   timers → switching (1–4, wheel, Q) → E pickup / G drop → reload → trigger
 *   → spread / recoil recovery
 *
 * What is in hand is an item definition (sim/items/types.ts); its Fire
 * action's kind says what happens. Trigger rules: a `hold` trigger fires
 * while Fire is held; a `press` trigger needs a fresh press (a press held
 * through a draw or a reload is spent). A press made while the gun cycles is
 * kept (`HandState.triggerArmed`) and fires the moment the cycle ends — if
 * Fire is still held then (CS), or was let go only within the cycle's last
 * TRIGGER_BUFFER — so clicking faster than the gun cycles never fires
 * slower; still one round per press. Held automatic fire carries the
 * cooldown's remainder into the next shot so the rate is exact on average;
 * everything else waits a whole cycle. Firing an empty gun clicks
 * (`dryfire`) and starts a reload if there is anything to load. A shell
 * reload is interrupted by a fresh trigger press with a shell in the tube.
 * A zoom Alt scopes (the Longshot: level 1, 2, off); a melee Alt stabs with
 * the knife. Grenades (slot 4) are switched to here and thrown by
 * sim/items/throw.ts (pin, hold to aim, release to throw).
 */
import { BUTTON, hasButton, pressedNow, type Command } from "../command";
import type { SimContext } from "../context";
import { heldItem } from "../loadout";
import { dropHeld, tryPickup } from "../pickup";
import { canReload, startReload, stepReload, stopReload } from "../reload";
import { heldDef } from "../soldiers";
import { recoverAccuracy } from "../spread";
import type { Soldier, WeaponItem } from "../state";
import { handleSwitching } from "../switching";
import { TICK_DT } from "../types";
import { fireGun } from "./hitscan";
import { weaponId } from "./legacy";
import { swing } from "./melee";
import { stepGrenadeHand } from "./throw";
import type { HitscanAction, ItemDef } from "./types";
import { wielderOf, type Wielder } from "./wielder";
import { scopeTo } from "./zoom";

/**
 * A press made while the gun cycles survives being let go once the cycle
 * has this long left (s): the Sidearm's whole cycle, the last moment of the
 * Longshot's bolt.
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

  const def = heldDef(s);
  const item = heldItem(s);
  const w = wielderOf(s);
  stepReload(ctx, w, item, def);
  const fire = def.fire;
  let fired = false;
  if (fire?.kind === "melee") fired = stepKnife(ctx, w, def, cmd, cycling);
  else if (fire?.kind === "throw") stepGrenadeHand(ctx, w, hasButton(cmd.buttons, BUTTON.Fire), fire);
  else if (fire?.kind === "hitscan") fired = stepGun(ctx, w, item, def, fire, cmd, prev, cycling);
  if (!fired) s.fireCooldown = Math.max(0, s.fireCooldown);
  recoverAccuracy(s, def, TICK_DT, fired);
}

function stepGun(
  ctx: SimContext,
  w: Wielder,
  item: WeaponItem | null,
  def: ItemDef,
  action: HitscanAction,
  cmd: Command,
  prev: number,
  cycling: boolean,
): boolean {
  if (!item) return false;
  const h = w.hands;
  const rules = ctx.state.rules;
  const ready = h.drawTimer <= 0;
  const zoom = def.alt?.kind === "zoom" ? def.alt : null;
  if (zoom && pressedNow(cmd.buttons, prev, BUTTON.Alt) && ready && h.reloadStage === "idle") {
    scopeTo(ctx, w, (h.scope + 1) % (zoom.levels + 1));
  }
  if (pressedNow(cmd.buttons, prev, BUTTON.Reload) && ready && h.reloadStage === "idle" && canReload(item, def.ammo, rules)) {
    startReload(ctx, w, def);
  }
  // A press held through a draw is spent.
  if (!ready) {
    h.triggerArmed = false;
    return false;
  }
  const held = hasButton(cmd.buttons, BUTTON.Fire);
  const press = pressedNow(cmd.buttons, prev, BUTTON.Fire);
  const needsPress = action.trigger.press === "press";
  if (needsPress && press) h.triggerArmed = true;
  // Let go with more than TRIGGER_BUFFER of the cycle to run: that press is spent (a quick click near its end is kept).
  if (!held && h.fireCooldown > TRIGGER_BUFFER) h.triggerArmed = false;
  if (!held && !h.triggerArmed) return false;
  if (h.reloadStage !== "idle") {
    h.triggerArmed = false;
    if (!held || def.ammo?.reload.kind !== "shell" || !press || item.mag <= 0) return false;
    stopReload(ctx, w, def);
  }
  if (h.fireCooldown > 0) return false;
  if (needsPress && !h.triggerArmed) return false;
  // The pull this tick: a fresh press, or (a press trigger) one kept through the cycle.
  const pull = press || (needsPress && h.triggerArmed);
  h.triggerArmed = false;
  if (item.mag <= 0) {
    if (canReload(item, def.ammo, rules)) {
      ctx.emit("dryfire", { soldierId: w.id, weapon: weaponId(def) });
      startReload(ctx, w, def);
    } else if (pull) {
      ctx.emit("dryfire", { soldierId: w.id, weapon: weaponId(def) });
    }
    return false;
  }
  const carry = cycling && !needsPress ? h.fireCooldown : 0;
  fireGun(ctx, w, def, action, item);
  h.fireCooldown = 60 / action.trigger.rpm + carry;
  return true;
}

/** A blade: Fire's swing while Fire is held, else Alt's (the knife's stab) while Alt is. */
function stepKnife(ctx: SimContext, w: Wielder, def: ItemDef, cmd: Command, cycling: boolean): boolean {
  const h = w.hands;
  if (h.drawTimer > 0 || h.fireCooldown > 0) return false;
  const slash = hasButton(cmd.buttons, BUTTON.Fire);
  const stab = !slash && hasButton(cmd.buttons, BUTTON.Alt);
  const action = slash ? def.fire : stab ? def.alt : undefined;
  if (action?.kind !== "melee") return false;
  swing(ctx, w, def, action);
  const interval = 60 / action.trigger.rpm;
  h.fireCooldown = interval + (cycling ? h.fireCooldown : 0);
  h.actionTimer = interval;
  h.sinceShot = 0;
  return true;
}
