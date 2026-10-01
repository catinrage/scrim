/**
 * Bots' equipment and consumables (Phase 6; kept simple, and all of it read
 * from the items' data — no item is named here):
 *
 * - out of a fight (no enemy in sight, not engaging, not blinded), a bleeding
 *   bot wraps a bandage (whatever consumable cleanses the bleeding), a hurt
 *   one (≤ KIT.hurtBelow hp) opens its medkit (one that heals the most);
 *   it stands still and holds Fire through the channel, and a fight breaking
 *   out takes its gun back up (the switch cancels the channel);
 * - out of a fight, with a friend (or itself) near and short of rounds, it
 *   puts its ammo box down (a deployable whose crate restocks rounds) where
 *   it stands;
 * - in gas (a status its mask would block), it pulls the mask on; with no
 *   such cloud near any more, it takes it off;
 * - at night (the rules' `botFlashlights`) it wears its night vision down —
 *   and its flashlight off (sim/bots.ts `lamp`) —, by day up; thermal
 *   goggles (they see through smoke: sim/thermal-sight.ts) come down at night
 *   and whenever a smoke cloud is about (within KIT.smokeNear of its edge);
 * - none of it in the middle of a reload (the toggle would break it off), and
 *   in a fight only the mask: its goggles wait until its foe is out of sight.
 *
 * `kitStep` gives the hands' intent (null: nothing to use); `kitEquip` the
 * worn slot to toggle this tick (-1: none). Neither draws a random number:
 * a bot carrying none of it thinks exactly as before.
 */
import type { Vec2 } from "../core/math";
import * as smath from "../core/smath";
import { AREA } from "./areas/area";
import type { BotBrain } from "./state";
import { BUTTON } from "./command";
import { AREAS, ITEMS, STATUSES, SUPPLIES } from "./content";
import type { SimContext } from "./context";
import { statusAmount } from "./damage/status";
import { deploySpot } from "./items/deploy";
import { stocked, type ItemInstance } from "./items/inventory";
import { canSwitchOn } from "./items/regen";
import { isReloading } from "./items/reload";
import { wornIn } from "./items/toggle";
import { WORN_SLOTS, type ConsumeAction, type DeployAction, type ItemDef, type WornSlot } from "./items/types";
import type { Intent } from "./bots";
import type { Soldier } from "./state";
import { roundsShort } from "./supply/supply";
import { friendly } from "./teams/teams";

export const KIT = {
  /** At or below this many hit points, out of a fight, it heals. */
  hurtBelow: 55,
  /** A friend this close (m) short of rounds is worth an ammo box. */
  friendNear: 6,
  /** Where it puts the box: this far ahead, on the floor (m). */
  placeAt: 1.2,
  /** A gas cloud this far past its edge (m) still keeps the mask on. */
  gasMargin: 2.5,
  /** A smoke cloud this far past its edge (m) brings thermal goggles down. */
  smokeNear: 20,
} as const;

const ZERO: Vec2 = { x: 0, y: 0 };

/** Its hands are its own: no enemy in sight, not engaging one, not blinded, no pin out. */
const calm = (s: Soldier, b: BotBrain, target: Soldier | null): boolean => target === null && b.mode !== "engage" && b.mode !== "blind" && s.grenadeHold === 0;

/** An item's consume action, if Fire is one. */
const consumeOf = (def: ItemDef): ConsumeAction | null => (def.fire?.kind === "consume" ? def.fire : null);
/** An item's deploy action, if Fire is one. */
const deployOf = (def: ItemDef): DeployAction | null => (def.fire?.kind === "deploy" ? def.fire : null);

/** What `s` carries and could use now whose definition passes `pick`, the best by `rank` (higher first). */
function best(ctx: SimContext, s: Soldier, pick: (def: ItemDef) => number): ItemInstance | null {
  let found: ItemInstance | null = null;
  let top = 0;
  for (const it of s.items) {
    if (!stocked(it, ctx.state.rules)) continue;
    const score = pick(ITEMS.get(it.def));
    if (score > top) {
      top = score;
      found = it;
    }
  }
  return found;
}

/** A consumable that ends one of the hurting statuses `s` carries, the one that heals least first (a bandage before a medkit). */
function cleanserOf(s: Soldier): (def: ItemDef) => number {
  return (def) => {
    const use = consumeOf(def);
    if (!use) return 0;
    const cures = s.status.some((inst) => STATUSES.get(inst.id).damage && STATUSES.get(inst.id).cleansedBy.some((tag) => use.cleanse.includes(tag)));
    return cures ? CURE_RANK - Math.min(use.heal, CURE_RANK - 1) : 0;
  };
}

/** Ranks cures: the less a cure heals, the higher (kept for when the health is low too). */
const CURE_RANK = 1000;

/** A consumable that heals: its heal. */
const healerOf = (def: ItemDef): number => consumeOf(def)?.heal ?? 0;

/** A deployable whose crate restocks rounds. */
const ammoBoxOf = (def: ItemDef): number => {
  const d = deployOf(def);
  return d && SUPPLIES.find(d.def)?.stocks.includes("rounds") ? 1 : 0;
};

/** Someone on `s`'s side within KIT.friendNear (itself too) is short of rounds (a crate's `need` of a full load). */
function friendShort(ctx: SimContext, s: Soldier, need: number): boolean {
  for (const o of ctx.state.soldiers) {
    if (!o.alive || !friendly(ctx.state, s, o) || smath.hypot(o.x - s.x, o.y - s.y) > KIT.friendNear) continue;
    const { short, full } = roundsShort(o);
    if (full > 0 && short >= need * full) return true;
  }
  return false;
}

/** Use `it` (raise it; Fire pressed once it is up, then held through its channel), standing still, aimed `dist` ahead. */
function use(s: Soldier, it: ItemInstance, dist: number): Intent {
  const inHand = s.hand === it.uid;
  const channel = s.busy !== null && s.busy.ref === it.uid;
  // A press once it is up (Fire was up last tick), then held: letting go would cancel the channel.
  const press = channel ? BUTTON.Fire : inHand && s.drawTimer <= 0 && (s.buttons & BUTTON.Fire) === 0 ? BUTTON.Fire : 0;
  return { move: ZERO, aim: s.aim, aimDist: dist, fire: false, exact: s.aim, tolerance: 0, buttons: press, item: it.uid };
}

/** What a calm bot's hands do with its kit this tick (null: nothing — fight, search or patrol as ever). */
export function kitStep(ctx: SimContext, s: Soldier, b: BotBrain, target: Soldier | null): Intent | null {
  if (!calm(s, b, target)) return null;
  // Hurt: the medkit (it ends the bleeding too); bleeding: a bandage.
  const heal = s.hp <= KIT.hurtBelow ? best(ctx, s, healerOf) : null;
  if (heal) return use(s, heal, 4);
  const cure = s.status.length > 0 ? best(ctx, s, cleanserOf(s)) : null;
  if (cure) return use(s, cure, 4);
  const box = best(ctx, s, ammoBoxOf);
  const action = box ? deployOf(ITEMS.get(box.def)) : null;
  if (!box || !action) return null;
  const crate = SUPPLIES.find(action.def);
  if (!crate || !friendShort(ctx, s, crate.need)) return null;
  // Only where it can go (the floor ahead, open): else it keeps it for a better spot.
  const at = { ...s, aimDist: KIT.placeAt };
  return deploySpot(ctx, at, action) ? use(s, box, KIT.placeAt) : null;
}

/** A cloud near `s` doses a status the equipment in `slot` would keep off (a gas mask in gas). */
function threatNear(ctx: SimContext, s: Soldier, def: ItemDef): boolean {
  const tags = def.worn?.passive.immune;
  if (!tags || tags.length === 0) return false;
  for (const a of ctx.world.all(AREA)) {
    const apply = AREAS.get(a.def).apply;
    if (!apply || !STATUSES.get(apply.status).blockedBy.some((t) => tags.includes(t))) continue;
    if (smath.hypot(a.x - s.x, a.y - s.y) <= a.radius + KIT.gasMargin) return true;
  }
  return false;
}

/** Whether `s` wants what it wears in `slot` on now (null: it does not care — leave it). */
function wantOn(ctx: SimContext, s: Soldier, slot: WornSlot, def: ItemDef): boolean | null {
  const passive = def.worn!.passive;
  // A mask (it lends immunity): on in gas, or dosed by something it would block; off once none is near.
  if (passive.immune && passive.immune.length > 0) {
    const dosed = s.status.some((inst) => STATUSES.get(inst.id).blockedBy.some((t) => passive.immune!.includes(t)) && statusAmount(s, inst.id) > 0);
    return dosed || threatNear(ctx, s, def);
  }
  // Goggles (they run on a battery): down at night, up by day — thermal ones down with smoke about too.
  if (slot === "eyes" && passive.battery !== undefined) return ctx.state.rules.botFlashlights || (passive.thermal === true && smokeAbout(ctx, s));
  return null;
}

/** A smoke cloud (what hides sight: the world's sight blockers) within KIT.smokeNear of its edge. */
function smokeAbout(ctx: SimContext, s: Soldier): boolean {
  for (const c of ctx.world.sightBlockers()) if (smath.hypot(c.x - s.x, c.y - s.y) <= c.radius + KIT.smokeNear) return true;
  return false;
}

/** What it wears keeps something off it (a mask: it lends immunity): worth its hands even in a fight. */
const protects = (def: ItemDef): boolean => (def.worn?.passive.immune?.length ?? 0) > 0;

/**
 * The worn slot a bot toggles this tick (`Command.equip`; -1: none): one a tick. Never while its hands are busy or a
 * reload is under way — a toggle takes the hands and breaks a reload off (B6: it finishes loading first). And with an
 * enemy in sight (`target`) only what keeps something off it (a mask in gas): its goggles wait until the fight is
 * over, or the foe is out of its sight.
 */
export function kitEquip(ctx: SimContext, s: Soldier, target: Soldier | null): number {
  if (s.busy || isReloading(s)) return -1;
  for (let i = 0; i < WORN_SLOTS.length; i++) {
    const it = wornIn(s, i);
    if (!it) continue;
    const def = ITEMS.get(it.def);
    if (target !== null && !protects(def)) continue;
    const want = wantOn(ctx, s, WORN_SLOTS[i]!, def);
    if (want === null || want === it.on) continue;
    if (want && !canSwitchOn(it, def)) continue;
    return i;
  }
  return -1;
}

/** Night vision down: `s` wears goggles switched on (its flashlight stays off: sim/bots.ts). */
export function goggled(s: Soldier): boolean {
  for (const it of s.items) if (it.on && ITEMS.get(it.def).worn?.slot === "eyes") return true;
  return false;
}
