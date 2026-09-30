/**
 * Keyframed reloads and actions (PLAN §5 "Reloads are keyframed: off-hand to
 * the magazine, magazine out, new magazine in, bolt"). Magazine reloads run
 * on one timeline in fractions of the reload time, in step with the sim's
 * stage events (start 0, magOut 0.15, magIn 0.6, bolt 0.8, done 1).
 *
 * An item's look names its styles (client/looks) and its model's anchors
 * place the hands: a magazine at a rifle's tilt with the off hand on the
 * charging handle (`mag-rifle`), at a pistol's (`mag-pistol`), or with the
 * firing hand working a bolt (`bolt-right`); a revolver's cylinder swung out,
 * emptied and loaded on the same timeline (`cylinder`: reload-cylinder.ts); a
 * launcher's round pushed into its muzzle (`muzzle`: reload-muzzle.ts); a chainsaw
 * refuelled from a gas can (`refuel`: reload-refuel.ts); a
 * tube loaded shell by shell, a cycle per shell, then the pump (`shell-tube`).
 * Its cycle works the action after every shot: a pump, or a bolt by the
 * firing hand.
 */
import { anchorsOf, type CycleStyleId, type ItemLook, type ReloadStyleId } from "../looks";
import { MAG_STATE } from "./body";
import type { WeaponGeometry } from "./holds";
import { keyHand, keyNum, keyStep, onBody, onGun, type HandBlend, type HandKeys, type NumKeys } from "./keys";
import { beltReloadKeys } from "./reload-belt";
import { cylinderReloadKeys } from "./reload-cylinder";
import { muzzleReloadKeys } from "./reload-muzzle";
import { refuelReloadKeys } from "./reload-refuel";
import { cartridgeReloadKeys } from "./reload-cartridge";

/** Gun offset from the ready hold, in the aim frame (m, rad). */
export interface GunOffset {
  forward: number;
  right: number;
  up: number;
  yaw: number;
  pitch: number;
}

export const NO_OFFSET: GunOffset = { forward: 0, right: 0, up: 0, yaw: 0, pitch: 0 };

/** What an action does to the arms and the gun this frame. Null hands: the default grip. */
export interface ActionLayer {
  gun: GunOffset;
  action: number;
  mag: number;
  left: HandBlend | null;
  right: HandBlend | null;
  // appended (the Arsenal polish)
  /** A revolver's crane swung out, 0 shut .. 1 out (its cylinder in a reload: the model's `crane` parts); 0 when absent. */
  crane?: number;
}

interface GunKeys {
  forward: NumKeys;
  right: NumKeys;
  up: NumKeys;
  yaw: NumKeys;
  pitch: NumKeys;
}

const gunAt = (t: number, k: GunKeys): GunOffset => ({
  forward: keyNum(t, k.forward),
  right: keyNum(t, k.right),
  up: keyNum(t, k.up),
  yaw: keyNum(t, k.yaw),
  pitch: keyNum(t, k.pitch),
});

/** A tilt held between `from` and `to` (fractions or seconds), easing in and out over `ease`. */
function tilt(from: number, to: number, ease: number, o: GunOffset): GunKeys {
  const k = (v: number): NumKeys => [
    [from, 0],
    [from + ease, v],
    [to - ease, v],
    [to, 0],
  ];
  return { forward: k(o.forward), right: k(o.right), up: k(o.up), yaw: k(o.yaw), pitch: k(o.pitch) };
}

const POUCH = onBody(0.13, -0.13, 1.03);

interface MagKeys {
  gun: GunKeys;
  left: HandKeys;
  right: HandKeys;
  mag: NumKeys;
  action: NumKeys;
  /** A revolver's crane (reload-cylinder.ts). */
  crane?: NumKeys;
}

/** A magazine reload's keys for a model's anchors `g`, in reload style `style`. */
function magReloadKeys(g: WeaponGeometry, style: ReloadStyleId): MagKeys {
  const w = g.magWell;
  const h = g.handle;
  const s = g.support ?? w;
  const pistol = style === "mag-pistol";
  const gun = tilt(0, 0.97, 0.12, pistol ? { forward: -0.14, right: -0.03, up: -0.05, yaw: -0.5, pitch: 0.3 } : { forward: -0.07, right: -0.04, up: 0.03, yaw: -0.36, pitch: 0.12 });
  const boltByRight = style === "bolt-right";
  // A magazine well over the bore is a magazine on top (the P90's): the off hand lifts it off and sets the new one
  // down from above; any other is pulled out downward and pushed up in.
  const out = w.z > g.bore ? 1 : -1;
  const off = (d: number): number => w.z + out * d;
  const left: HandKeys = [
    [0, onGun(s.x, s.y, s.z)],
    [0.1, onGun(w.x, w.y, off(0.06))],
    [0.2, onGun(w.x, w.y - 0.02, off(0.13))],
    [0.27, onBody(0.24, -0.06, 1.0)],
    [0.4, POUCH],
    [0.46, POUCH],
    [0.58, onGun(w.x, w.y, off(0.15))],
    [0.64, onGun(w.x, w.y, off(0.045))],
    [0.68, onGun(w.x, w.y, off(0.02))],
    [0.76, onGun(w.x, w.y - 0.02, off(0.06))],
    ...(boltByRight
      ? ([[0.9, onGun(s.x, s.y, s.z)]] as const)
      : ([
          [0.85, onGun(h.x + 0.02, h.y - 0.03, h.z)],
          [0.9, onGun(h.x - g.travel, h.y - 0.03, h.z + 0.01)],
          [0.93, onGun(h.x - g.travel, h.y - 0.03, h.z + 0.01)],
          [1, onGun(s.x, s.y, s.z)],
        ] as const)),
  ];
  const right: HandKeys = boltByRight
    ? [
        [0.8, onGun(0, 0, 0)],
        [0.85, onGun(h.x, h.y, h.z)],
        [0.87, onGun(h.x, h.y + 0.02, h.z + 0.03)],
        [0.91, onGun(h.x - g.travel, h.y + 0.02, h.z + 0.03)],
        [0.94, onGun(h.x, h.y + 0.02, h.z + 0.03)],
        [0.96, onGun(h.x, h.y, h.z)],
        [1, onGun(0, 0, 0)],
      ]
    : [];
  const mag: NumKeys = [
    [0, MAG_STATE.In],
    [0.16, MAG_STATE.InHand],
    [0.27, MAG_STATE.Out],
    [0.43, MAG_STATE.InHand],
    [0.645, MAG_STATE.In],
  ];
  const action: NumKeys = boltByRight
    ? [
        [0.87, 0],
        [0.91, 1],
        [0.94, 0],
      ]
    : [
        [0.86, 0],
        [0.9, 1],
        [0.925, 1],
        [0.94, 0],
      ];
  return { gun, left, right, mag, action };
}

/**
 * The reload styles that swap a magazine (a revolver's cylinder is loaded on the same timeline: reload-cylinder.ts;
 * a machine gun's belt box too: reload-belt.ts; a launcher's round into its muzzle: reload-muzzle.ts; a chainsaw's
 * tank from a gas can: reload-refuel.ts; a taser's cartridge at its front: reload-cartridge.ts).
 */
const MAG_STYLES: ReadonlySet<ReloadStyleId> = new Set<ReloadStyleId>(["mag-rifle", "mag-pistol", "bolt-right", "cylinder", "belt-box", "muzzle", "refuel", "cartridge"]);

/** The styles with keys of their own: a revolver's cylinder, a belt box, a launcher's muzzle, a chainsaw's refuel (reload-*.ts). */
const SPECIAL_KEYS: Partial<Record<ReloadStyleId, (g: WeaponGeometry) => MagKeys>> = {
  cylinder: cylinderReloadKeys,
  "belt-box": beltReloadKeys,
  muzzle: muzzleReloadKeys,
  refuel: refuelReloadKeys,
  // (Phase 4) A taser's cartridge, off the front and a fresh one on (rig/reload-cartridge.ts).
  cartridge: cartridgeReloadKeys,
};

/** Each look's magazine reload keys, made once (null: its style swaps no magazine, or its model has no anchors). */
const MAG_KEYS = new Map<string, MagKeys | null>();

function magKeysOf(look: ItemLook): MagKeys | null {
  let k = MAG_KEYS.get(look.id);
  if (k === undefined) {
    const g = anchorsOf(look.model);
    k = g && MAG_STYLES.has(look.reload) ? (SPECIAL_KEYS[look.reload]?.(g) ?? magReloadKeys(g, look.reload)) : null;
    MAG_KEYS.set(look.id, k);
  }
  return k;
}

/** A magazine reload of the item `look` dresses at fraction u (0..1) of the reload time (null: its style swaps no magazine). */
export function magReload(look: ItemLook, u: number): ActionLayer | null {
  const k = magKeysOf(look);
  if (!k) return null;
  return {
    gun: gunAt(u, k.gun),
    action: keyNum(u, k.action),
    mag: keyStep(u, k.mag),
    left: keyHand(u, k.left),
    right: k.right.length > 0 ? keyHand(u, k.right) : null,
    crane: k.crane ? keyNum(u, k.crane) : 0,
  };
}

// ------------------------------------------------------------- shotgun shells

const SHELL_TILT: GunOffset = { forward: -0.09, right: -0.02, up: 0.02, yaw: -0.42, pitch: 0.16 };

/** A tube's reload: the gun comes up and over (seconds since the reload started, before the first shell); `g` its anchors. */
export function shellStart(g: WeaponGeometry, t: number): ActionLayer {
  const s = g.support ?? g.magWell;
  return {
    gun: gunAt(t, tilt(0, 1e6, 0.2, SHELL_TILT)),
    action: 0,
    mag: MAG_STATE.In,
    left: keyHand(t, [
      [0, onGun(s.x, s.y, s.z)],
      [0.22, POUCH],
    ]),
    right: null,
  };
}

/** A tube's reload: one shell cycle, c = 0..1 from one shell going in to the next. */
export function shellCycle(g: WeaponGeometry, c: number): ActionLayer {
  const w = g.magWell;
  return {
    gun: { ...SHELL_TILT },
    action: 0,
    mag: c < 0.3 ? MAG_STATE.In : MAG_STATE.Shell,
    left: keyHand(c, [
      [0, onGun(w.x, w.y, w.z - 0.03)],
      [0.3, POUCH],
      [0.75, onGun(w.x, w.y, w.z - 0.09)],
      [1, onGun(w.x, w.y, w.z - 0.025)],
    ]),
    right: null,
  };
}

/** A tube's reload: the pump after the last shell (t seconds into the 0.3 s stage), the gun coming back level. */
export function shellPump(g: WeaponGeometry, t: number): ActionLayer {
  const s = g.support ?? g.magWell;
  const k = Math.min(1, t / 0.3);
  return {
    gun: {
      forward: SHELL_TILT.forward * (1 - k),
      right: SHELL_TILT.right * (1 - k),
      up: SHELL_TILT.up * (1 - k),
      yaw: SHELL_TILT.yaw * (1 - k),
      pitch: SHELL_TILT.pitch * (1 - k),
    },
    action: pumpTravel(t, 0),
    mag: MAG_STATE.In,
    left: keyHand(t, [
      [0, POUCH],
      [0.08, onGun(s.x, s.y, s.z)],
    ]),
    right: null,
  };
}

/** Pump travel 0..1 for a rack that starts at `at` seconds. */
export const pumpTravel = (t: number, at: number): number =>
  keyNum(t, [
    [at, 0],
    [at + 0.11, 1],
    [at + 0.14, 1],
    [at + 0.25, 0],
  ]);

// ---------------------------------------------------------- after each shot

/**
 * The keys after a shot are written for a gun that cycles in its style's CYCLE_REFERENCE (client/looks/cycle.ts); the
 * rig plays them stretched by the gun's own cycle (`cycleScale`), as its look's cycle sound and casing are.
 */
/** Seconds after a shot a pump is worked (a look hears it 0.3 s after: its `cycleDelay`). */
export const PUMP_AT = 0.2;
/** Seconds after a shot a bolt is worked (a look hears it 0.5 s after). */
export const BOLT_AT = 0.32;
/** How long a cycle keeps the hands busy (s, at its style's reference cycle), by its style. */
export const CYCLE_TIME: Readonly<Record<CycleStyleId, number>> = { pump: PUMP_AT + 0.3, bolt: BOLT_AT + 0.58 };

/** The pump or bolt the item `look` dresses works t seconds after a shot, at its style's reference (null for guns that cycle themselves). */
export function shotCycle(look: ItemLook, t: number): ActionLayer | null {
  if (look.cycle === "pump") return { gun: { ...NO_OFFSET }, action: pumpTravel(t, PUMP_AT), mag: MAG_STATE.In, left: null, right: null };
  const g = anchorsOf(look.model);
  if (look.cycle !== "bolt" || !g) return null;
  const h = g.handle;
  const travel = g.travel;
  const b = BOLT_AT;
  return {
    gun: gunAt(t, tilt(b - 0.05, b + 0.6, 0.1, { forward: -0.03, right: 0, up: -0.02, yaw: -0.08, pitch: -0.05 })),
    action: keyNum(t, [
      [b + 0.17, 0],
      [b + 0.27, 1],
      [b + 0.37, 0],
    ]),
    mag: MAG_STATE.In,
    left: null,
    right: keyHand(t, [
      [b, onGun(0, 0, 0)],
      [b + 0.1, onGun(h.x, h.y, h.z)],
      [b + 0.17, onGun(h.x, h.y + 0.02, h.z + 0.03)],
      [b + 0.27, onGun(h.x - travel, h.y + 0.02, h.z + 0.03)],
      [b + 0.37, onGun(h.x, h.y + 0.02, h.z + 0.03)],
      [b + 0.43, onGun(h.x, h.y, h.z)],
      [b + 0.55, onGun(0, 0, 0)],
    ]),
  };
}
