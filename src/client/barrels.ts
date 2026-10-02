/**
 * The barrels as shown (the Phase 3 heavies): for each soldier, the heat of
 * the gun in its hands and the angle its rotary barrels have turned to.
 *
 * - Heat: an item that heats in the sim (the M134) shows the sim's
 *   (`ItemInstance.heat`); a gun whose look has a `glow` (a machine gun) a
 *   heat of its own, shot by shot — each shot adds `perShot`, it loses `cool`
 *   a second —, kept with the gun (its item uid), so a hot gun put away and
 *   drawn again is still hot.
 * - Spin: an item that spins (`ItemInstance.spin`) turns its barrels at up to
 *   SPIN_RATE, but never more than MAX_STEP a frame: six barrels repeat every
 *   60°, and a step of more than half that would read as turning backwards.
 *
 * - A saw (its look's `saw`: Phase 4's chainsaw) runs its chain instead: the
 *   spin value is the chain's run (m, at `saw.chain` m/s at full revs) and
 *   the heat value its revs (the chain's blur) — the soldier shader's `chain`
 *   channel reads the same two values.
 * - A revolver (a look that reloads by its `cylinder`: the R8) turns its
 *   cylinder a chamber a shot (its magazine's rounds are its chambers): as its
 *   hammer comes back (a charge trigger's charge), or, fanned, right after the
 *   shot at up to CYLINDER_RATE; the spin value is how far it has turned (its
 *   flutes turn with it: every cluster turns by the spin angle).
 *
 * The soldier system updates it every frame and hands it to the soldier
 * shader (the model's spin and heat channels, client/rig/draw.ts); the
 * effects read it for the smoke off a hot barrel (effects-barrels.ts).
 * Cosmetic: nothing here is the sim's.
 */
import { ITEMS } from "../sim/content";
import type { SimEventMap } from "../sim/events";
import { spent, wielded } from "../sim/items/inventory";
import { lookOf } from "./looks";
import type { KnownItem, KnownSoldier } from "../sim/known";

/** Rad a second the barrels turn at full spin (almost 4 turns a second: 23° a 60 Hz frame), and the most a frame may turn them. */
export const SPIN_RATE = 24;
export const MAX_STEP = 0.42;
/** Rad a second a revolver's cylinder catches up with its chamber at most (an eighth of a turn in 0.06 s). */
export const CYLINDER_RATE = 13;

/** What a soldier's hands show of its gun. */
export interface Barrel {
  /** 0..1: the glow (a dull red from ~0.3, orange at 1). */
  heat: number;
  /** 0..1: how fast its barrels turn. */
  spin: number;
  /** Rad: how far they have turned. */
  angle: number;
  /** The item in hand (none: -1). */
  uid: number;
}

const TAU = Math.PI * 2;
/** How hot a flamethrower's igniter element shows while its pilot burns (the model's heat channel: orange). */
const PILOT_GLOW = 0.95;
/** Where a saw chain's run wraps (m): far enough that its pattern never visibly jumps. */
const CHAIN_WRAP = 1000;

export class Barrels {
  /** Shown heat by item uid (guns whose look glows), with what cools it. */
  private readonly heats = new Map<number, { heat: number; cool: number }>();
  private readonly shown = new Map<number, Barrel>();
  /** Chambers a revolver's cylinder has turned, by item uid (a chamber a shot). */
  private readonly chambers = new Map<number, number>();

  /** A shot: the gun it came from heats, if its look glows, and a revolver's cylinder turns on (the gun in the shooter's hands). */
  onShot(e: SimEventMap["shot"], shooter: KnownSoldier | undefined): void {
    const it = shooter ? wielded(shooter) : null;
    if (!it || it.def !== e.weapon) return;
    if (chambersOf(it.def) > 0) this.chambers.set(it.uid, (this.chambers.get(it.uid) ?? 0) + 1);
    const glow = lookOf(e.weapon, e.mode)?.gun?.glow;
    if (!glow) return;
    const h = this.heats.get(it.uid);
    if (h) h.heat = Math.min(1, h.heat + glow.perShot);
    else this.heats.set(it.uid, { heat: Math.min(1, glow.perShot), cool: glow.cool });
  }

  /** One frame (`dt` s of game time): the shown heats cool, every soldier's hands show their gun's heat and spin. */
  update(soldiers: readonly KnownSoldier[], dt: number): void {
    for (const [uid, h] of this.heats) {
      h.heat -= h.cool * dt;
      if (h.heat <= 0) this.heats.delete(uid);
    }
    for (const s of soldiers) {
      const it = s.alive ? wielded(s) : null;
      let b = this.shown.get(s.id);
      if (!b) this.shown.set(s.id, (b = { heat: 0, spin: 0, angle: 0, uid: -1 }));
      if (!it) {
        b.heat = 0;
        b.spin = 0;
        b.uid = -1;
        continue;
      }
      const chambers = chambersOf(it.def);
      if (chambers > 0) {
        // A revolver: its cylinder a chamber on for every shot, and the next coming round as the hammer comes back.
        const target = ((this.chambers.get(it.uid) ?? 0) + hammerBack(s, it.def)) * (TAU / chambers);
        // It only ever turns on (a hammer let down early leaves it where it got to), catching up at CYLINDER_RATE.
        b.angle = b.uid !== it.uid ? target : Math.max(b.angle, Math.min(target, b.angle + CYLINDER_RATE * dt));
        b.uid = it.uid;
        b.heat = 0;
        b.spin = 0;
        continue;
      }
      b.uid = it.uid;
      b.spin = ITEMS.find(it.def)?.spin ? it.spin : 0;
      // A flamethrower's pilot (its look's `stream`): its igniter's element glows while there is fuel to light.
      if (lookOf(it.def)?.stream) {
        b.heat = spent(it) ? 0 : PILOT_GLOW;
        continue;
      }
      const saw = lookOf(it.def)?.saw;
      if (saw) {
        // A saw's chain runs as far as its revs take it; its "heat" is its revs.
        b.heat = b.spin;
        b.angle = (b.angle + b.spin * saw.chain * dt) % CHAIN_WRAP;
        continue;
      }
      b.heat = heatOf(it, this.heats.get(it.uid)?.heat ?? 0);
      if (b.spin > 0) b.angle = (b.angle + Math.min(MAX_STEP, b.spin * SPIN_RATE * dt)) % TAU;
    }
  }

  /** What soldier `id`'s hands show (undefined: not seen yet). */
  of(id: number): Readonly<Barrel> | undefined {
    return this.shown.get(id);
  }

  /** A soldier gone: forget its hands. */
  forget(id: number): void {
    this.shown.delete(id);
  }

  clear(): void {
    this.heats.clear();
    this.shown.clear();
    this.chambers.clear();
  }
}

/** A revolver's chambers (its look reloads by its cylinder; its magazine's rounds), else 0. */
function chambersOf(item: string): number {
  return lookOf(item)?.reload === "cylinder" ? (ITEMS.find(item)?.ammo?.magazine ?? 0) : 0;
}

/** How far soldier `s`'s hammer is back on `item` (0..1: its Fire's charge built, of the charge's time; 0 with none). */
function hammerBack(s: KnownSoldier, item: string): number {
  const fire = ITEMS.find(item)?.fire;
  const time = fire && "trigger" in fire ? (fire.trigger.charge?.time ?? 0) : 0;
  // (How long a trigger has been held is its bearer's to know: of anyone else's the hammer shows down.)
  return time > 0 ? Math.min(1, Math.max(0, (s.charge ?? 0) / time)) : 0;
}

/** An item's heat as shown: the sim's for one that heats, else the shown heat its shots built. */
function heatOf(it: Pick<KnownItem, "def" | "heat">, shown: number): number {
  return ITEMS.find(it.def)?.heat ? it.heat : shown;
}

/** The soldier system's barrels (the effects read them); null before it attaches. */
let current: Barrels | null = null;

/** Soldier system only: publish its barrels (null: detached). */
export const publishBarrels = (b: Barrels | null): void => {
  current = b;
};

/** Soldier system only, as its match ends: its barrels are published no more (another match's since are left alone). */
export const retractBarrels = (b: Barrels): void => {
  if (current === b) current = null;
};

/** What soldier `id`'s hands show of its gun, as the soldier system last drew them. */
export const barrelOf = (id: number): Readonly<Barrel> | undefined => current?.of(id);
