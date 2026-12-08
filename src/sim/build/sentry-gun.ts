/**
 * A sentry's gun in nobody's hands (sim/build/work-sentry.ts): one of a building's mounts (sim/seats/types.ts
 * `MountState`: an item instance and a pair of hands) worked by its own brain, through the hand code every gun fires
 * through — as a seated gunner works a nest's (sim/seats/control.ts `stepMountHands`), less the gunner.
 *
 * - **Its wielder** (`gunWielder`): the hands are the mount's; the soldier credited is the building's owner (its
 *   kills, its friends: what its rounds pass); the events and the blows name the building (`mountId`, a blow's
 *   `byId`: a bot it hurts shoots back at it, sim/bot-buildings.ts); it stands at the mount's pivot, points where
 *   the mount points, through the aim point its brain gave it. Nothing shakes it: it is as steady as its item.
 * - **Its trigger** (`stepGun`): pulled or not, by its brain. A pull is a fresh press every tick, so a trigger that
 *   wants presses (a burst, a single shell) goes as soon as its cycle lets it, and one that fires while held, or
 *   charges, just runs.
 * - **Its rounds**: no hands reload it. Under infinite ammo its belt never ends; else it runs dry, and what restocks
 *   an emplacement's mounts restocks it (sim/seats/restock.ts: an ammo box, a depot). An item whose magazine
 *   refills by itself (a coil's charge) refills while it rests; one that heats cools.
 */
import { BUTTON } from "../command";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { behaviourOf, type ButtonState } from "../items/behaviour-registry";
import { coolDown } from "../items/heat";
import { fireOf } from "../items/modes";
import { regenerate } from "../items/regen";
import { canReload, stepReload } from "../items/reload";
import { recoverAccuracy } from "../items/spread";
import { releaseTrigger } from "../items/trigger";
import type { ItemDef } from "../items/types";
import type { Wielder } from "../items/wielder";
import { pileBrass, pivotOf } from "../seats/mount";
import type { MountDef, MountState } from "../seats/types";
import { TICK_DT } from "../types";
import type { CrewedEntity } from "../seats/types";

type Scratch = { -readonly [K in keyof Wielder]: Wielder[K] };
type Button = { -readonly [K in keyof ButtonState]: ButtonState[K] };

const at = { x: 0, y: 0 };
/** The one scratch wielder (its hands are set before anything reads it). */
const scratch = { id: -1, mountId: -1, jitterId: -1, team: 0, x: 0, y: 0, vx: 0, vy: 0, aim: 0, aimDist: 0, aimZ: null, muzzleZ: 0, reach: 0, soldier: null, steady: 1, pace: 1 } as Scratch;
/** (Its bit is set as it is used: nothing of another module is read while this one loads — the kind's modules lead back here.) */
const button: Button = { held: false, pressed: false, cycling: false, bit: 0 };

/**
 * Mount `index` of building `e` as a wielder: see the file's comment. `aimZ`: the height of its aim point (null:
 * chest to chest). Valid until the next call: never keep it.
 */
export function gunWielder(e: CrewedEntity, mount: MountDef, index: number, aimZ: number | null): Wielder {
  const m = e.mounts[index]!;
  const w = scratch;
  pivotOf(e, mount, at);
  w.hands = m;
  w.id = e.owner;
  w.mountId = e.id;
  w.jitterId = e.id * 8 + index;
  w.team = e.team;
  w.x = at.x;
  w.y = at.y;
  w.aim = m.yaw;
  w.aimDist = m.aimDist;
  w.aimZ = aimZ;
  w.muzzleZ = e.z + mount.at.z;
  w.reach = mount.reach;
  return w;
}

/** Has mount `m` a round to fire, or the means to load one? (Dry, its brain pulls nothing: an empty gun clicks once.) */
export function loaded(ctx: Pick<SimContext, "state">, m: Readonly<MountState>, def: ItemDef = ITEMS.get(m.item.def)): boolean {
  return !def.ammo || m.item.mag > 0 || canReload(m.item, def.ammo, ctx.state.rules);
}

/** Does a gun of `def` fire along its aim (rounds, a stream, a beam) — not over what stands between, on an arc it solves? */
export function firesDirect(def: ItemDef, m: Readonly<MountState>): boolean {
  const fire = fireOf(def, m.item);
  return fire !== undefined && (fire.kind !== "projectile" || fire.pitch === "level");
}

/**
 * One tick of mount `index` of building `e`, its trigger pulled (`pull`) or not, aimed through `aimZ` m up at its
 * aim's distance (null: chest to chest). `reloads`: this brain reloads magazines itself, even with infinite reserves.
 * True when it fired this tick.
 */
export function stepGun(ctx: SimContext, e: CrewedEntity, mount: MountDef, index: number, pull: boolean, aimZ: number | null, reloads = false): boolean {
  const m = e.mounts[index]!;
  const def = ITEMS.get(m.item.def);
  const ammo = def.ammo;
  // Under infinite ammo its belt never ends (nobody's hands reload it; one that refills by itself does so anyway).
  if (!reloads && ammo && !ammo.regen && ctx.state.rules.infiniteAmmo && m.item.mag < ammo.magazine) m.item.mag = ammo.magazine;
  const cycling = m.fireCooldown > 0;
  m.fireCooldown -= TICK_DT;
  m.drawTimer = Math.max(0, m.drawTimer - TICK_DT);
  m.actionTimer = Math.max(0, m.actionTimer - TICK_DT);
  const w = gunWielder(e, mount, index, aimZ);
  stepReload(ctx, w, m.item, def);
  const fire = fireOf(def, m.item);
  let fired = false;
  if (fire) {
    const down = pull && loaded(ctx, m, def);
    // Let go, nothing is kept: a press its last burst left armed would click an empty gun where nobody is to hear it.
    if (!down) m.triggerArmed = false;
    button.bit = BUTTON.Fire;
    button.held = down;
    button.pressed = down;
    button.cycling = cycling;
    const shots = m.shotCount;
    fired = behaviourOf(fire).use(ctx, w, m.item, def, fire, button);
    pileBrass(m, shots);
  }
  if (!fired) m.fireCooldown = Math.max(0, m.fireCooldown);
  recoverAccuracy(m, def, TICK_DT, fired, m.item);
  // What is not firing — none this tick, its cycle over — cools, and a magazine that refills by itself refills.
  if (fired || m.fireCooldown > 0) return fired;
  if (def.heat) coolDown(ctx, e.owner, m.item, def, TICK_DT);
  if (ammo?.regen) regenerate(m.item, ammo, TICK_DT, ctx, e.owner);
  return fired;
}

/** Mount `index` of `e` is let go for good (its building going, or its power): a burst under way ends, a charge is lost. */
export function releaseGun(ctx: SimContext, e: CrewedEntity, index: number): void {
  const m = e.mounts[index];
  if (!m) return;
  releaseTrigger(ctx, { hands: m, id: e.owner, mountId: e.id }, ITEMS.get(m.item.def));
  m.triggerArmed = false;
}
