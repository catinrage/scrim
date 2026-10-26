/**
 * Mounts as the client sees them (sim/seats/; docs/tracks/emplacements.md): where a crewed entity's gun is this frame
 * — its pivot, and where it points, blended between ticks (the Interpolator keeps each mount under `mountKey`) — and
 * points on it. Its models are drawn at the soldiers' scale (client/rig/space.ts), so a point on the gun (its frame,
 * body units) lands in the world as the drawn gun has it, and the gunner's hands (body space) meet its grips.
 * The emplacement renderer, the soldier system's seated pose and the effects (a mounted gun's muzzle, its brass) read it.
 */
import { SENTRY } from "../sim/build/sentry-types";
import type { BuildingEntity } from "../sim/build/types";
import { sentryOf } from "../sim/build/work-sentry";
import { AMMO, BUILDINGS, ITEMS, PROJECTILES } from "../sim/content";
import { arcAt, arcTable, type ArcTable } from "../sim/projectiles/arc";
import { inFrame, pivotOf } from "../sim/seats/mount";
import { held, heldDef, type Holding, type ItemLike } from "../sim/items/inventory";
import type { ItemDef } from "../sim/items/types";
import { crewOf, ownHandsFree, seatedIn, seatWeapon } from "../sim/seats/seats";
import { chestAt } from "../sim/stance";
import type { SimView } from "../sim/view";
import type { CrewedEntity, EmplacementEntity, MountDef, MountState } from "../sim/seats/types";
import type { WPoint } from "./rig/holds";
import { DRAW_SCALE } from "./rig/space";
import { mountKey, type Interpolator, type Pose } from "./interpolate";
import { BUILDING_LOOKS } from "./looks/buildings";
import type { HeadLook } from "./looks/buildings/types";
import { EMPLACEMENT_LOOKS, type EmplacementLook, type MountLook } from "./looks/emplacement-looks";
import { VEHICLE_LOOKS } from "./looks/vehicle-looks";
import { rideGrips } from "./rides";
import type { Known, KnownSoldier } from "../sim/known";

/** Something with mounts and a definition (an emplacement, a vehicle: sim/seats/). */
export type Crewed = Known<CrewedEntity> & { readonly def: string };

/** Mount `index`'s definition on `e` (its kind's crew). */
const mountDef = (e: Crewed, index: number): MountDef => crewOf(e)!.mounts[index]!;

/**
 * A mount this frame: its model's origin (world; `z` the height it is drawn at — the pivot's, or its look's), where it
 * points (rad), how far off its aim point is (m), and its pitch (rad: a mortar's tube stands at its arc's).
 */
export interface MountFrame {
  x: number;
  y: number;
  z: number;
  yaw: number;
  aimDist: number;
  pitch: number;
}

export const mountFrame = (): MountFrame => ({ x: 0, y: 0, z: 0, yaw: 0, aimDist: 0, pitch: 0 });

const blend: Pose = { x: 0, y: 0, z: 0, angle: 0 };
const pivot = { x: 0, y: 0 };
/** Each launcher's high arc (by what it fires, how fast, from how high), tabulated once (sim/projectiles/arc.ts). */
const arcs = new Map<string, ArcTable>();

/** The arc a mount's loaded round flies to the ground (null: it is no launcher). */
export function mountArc(e: Crewed, index: number): ArcTable | null {
  const def = mountDef(e, index);
  const m = e.mounts[index]!;
  const fire = ITEMS.get(m.item.def).fire;
  if (fire?.kind !== "projectile") return null;
  const projectile = AMMO.find(m.item.ammo)?.projectile ?? fire.projectile;
  const key = `${projectile}|${fire.speed}|${def.at.z}`;
  let table = arcs.get(key);
  if (!table) {
    table = arcTable(PROJECTILES.get(projectile), fire.speed, def.at.z);
    arcs.set(key, table);
  }
  return table;
}

/**
 * Fill a frame's height and pitch from the mount's look: its model's origin (ahead of its pivot when the look says: a
 * gun forward in a turret's ring), and the arc it stands at.
 */
function lookOn(e: Crewed, index: number, out: MountFrame): MountFrame {
  const look = mountLookOf(e.def, index);
  // A building's head that pitches (client/looks/buildings/: a tube at its arc, a gun laid up at what flies): drawn
  // on its trunnions, as a pit's tube on its baseplate.
  const head = look ? undefined : pitchedHead(e.def, index);
  if (look?.z !== undefined) out.z = look.z;
  else if (head) out.z = head.z;
  if (look?.ahead) {
    out.x += Math.cos(out.yaw) * look.ahead;
    out.y += Math.sin(out.yaw) * look.ahead;
  }
  const arc = look?.arc || head?.arc ? mountArc(e, index) : null;
  out.pitch = arc ? arcAt(arc, out.aimDist).pitch : head?.elevates ? elevationOf(e, index, head, out.aimDist) : 0;
  return out;
}

/** The head of a building's first gun when it pitches (a tube at its arc, a gun laid up at its aim point), else undefined. */
function pitchedHead(def: string, index: number): HeadLook | undefined {
  const head = index === 0 ? BUILDING_LOOKS.find(def)?.head : undefined;
  return head?.arc || head?.elevates ? head : undefined;
}

/**
 * How far up a building's gun that is laid at what it fires at points now (rad): from its trunnions to its aim
 * point's height while its sentry is on something (sim/build/sentry-brain.ts: its state's `tz`), its look's rest
 * pitch while it is not.
 */
function elevationOf(e: Crewed, index: number, head: HeadLook, aimDist: number): number {
  const rest = head.elevates?.rest ?? 0;
  const def = BUILDINGS.find(e.def);
  const st = def ? sentryOf(e as unknown as Known<BuildingEntity>, def, index)?.state : undefined;
  if (!st || st.mode === SENTRY.rest || st.tz < 0) return rest;
  return Math.atan2(st.tz - head.z, Math.max(0.3, aimDist));
}

/**
 * How mount `index` of a crewed thing of definition `def` launches, as it is seen (client/systems/effects-mortar.ts):
 * its mount look's (a pit's mortar), or a building's head's (a tube that fires by itself). Undefined: no launcher's look.
 */
export function launchLook(def: string, index: number): MountLook["launch"] {
  return EMPLACEMENT_LOOKS.find(def)?.mounts[index]?.launch ?? (index === 0 ? BUILDING_LOOKS.find(def)?.head?.launch : undefined);
}

const hull: Pose = { x: 0, y: 0, z: 0, angle: 0 };
const posed = { x: 0, y: 0, angle: 0, mounts: [] as Known<CrewedEntity>["mounts"] };

/**
 * Mount `index` of `e` this frame (`alpha`: the frame between ticks), into `out`: its pivot where the entity is drawn
 * (a vehicle moves: its pose between ticks), where it points blended between ticks.
 */
export function mountAt(e: Crewed, index: number, interp: Interpolator, alpha: number, out: MountFrame): MountFrame {
  const def = mountDef(e, index);
  const m = e.mounts[index]!;
  interp.pose(e.id, e.x, e.y, e.z, e.angle, alpha, hull);
  posed.x = hull.x;
  posed.y = hull.y;
  posed.angle = hull.angle;
  posed.mounts = e.mounts;
  pivotOf(posed as unknown as Known<CrewedEntity>, def, pivot);
  interp.pose(mountKey(e.id, index), pivot.x, pivot.y, m.aimDist, m.yaw, alpha, blend);
  out.x = pivot.x;
  out.y = pivot.y;
  out.z = def.at.z;
  out.yaw = blend.angle;
  out.aimDist = blend.z;
  return lookOn(e, index, out);
}

/** How full the magazine of a mount's gun that refills by itself is (a coil's charge), with what it has put back of its next round: 0..1. */
export function chargeOf(m: Readonly<MountState>): number {
  const ammo = ITEMS.get(m.item.def).ammo;
  return ammo ? Math.max(0, Math.min(1, (m.item.mag + m.item.regen) / Math.max(1, ammo.magazine))) : 0;
}

/** A point `p` on a gun at `f` pitched `pitch` (its frame, body units: x along the barrel, y right, z up) in the world. */
export function onGun(f: Readonly<MountFrame>, p: Readonly<WPoint>, pitch = 0, out = { x: 0, y: 0, z: 0 }): { x: number; y: number; z: number } {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const fx = p.x * cp - p.z * sp;
  const fz = p.x * sp + p.z * cp;
  const c = Math.cos(f.yaw);
  const s = Math.sin(f.yaw);
  out.x = f.x + (c * fx - s * p.y) * DRAW_SCALE.xy;
  out.y = f.y + (s * fx + c * p.y) * DRAW_SCALE.xy;
  out.z = f.z + fz * DRAW_SCALE.z;
  return out;
}

/** A direction `d` in a gun's frame at `f` in the world (unit). */
export function gunDir(f: Readonly<MountFrame>, d: Readonly<WPoint>, pitch = 0): { x: number; y: number; z: number } {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const fx = d.x * cp - d.z * sp;
  const fz = d.x * sp + d.z * cp;
  const c = Math.cos(f.yaw);
  const s = Math.sin(f.yaw);
  const x = c * fx - s * d.y;
  const y = s * fx + c * d.y;
  const l = Math.hypot(x, y, fz) || 1;
  return { x: x / l, y: y / l, z: fz / l };
}

/** An emplacement's look and its mount `index`'s (undefined: none). */
export function mountLook(def: string, index: number): { look: EmplacementLook; mount: MountLook } | undefined {
  const look = EMPLACEMENT_LOOKS.find(def);
  const mount = look?.mounts[index];
  return look && mount ? { look, mount } : undefined;
}

/** Mount `index`'s look on a crewed thing of definition `def`: an emplacement's, or (Phase 8) a vehicle's. */
export function mountLookOf(def: string, index: number): MountLook | undefined {
  return EMPLACEMENT_LOOKS.find(def)?.mounts[index] ?? VEHICLE_LOOKS.find(def)?.mounts[index];
}

/**
 * Were soldier `soldierId`'s own hands on what a hand event came from — its own item (no `mountId`), or a mount it
 * sits at? Not on a gun that fires by itself (a sentry: sim/build/sentry-gun.ts — its events name its owner, who may
 * be anywhere): what a shot does to its shooter's body, camera and ears it does to nobody then.
 */
export function handsOn(sim: SimView, soldierId: number, mountId: number | undefined): boolean {
  return mountId === undefined || sim.soldier(soldierId)?.seat === mountId;
}

/** Where a spent case leaves a mount, and which way: a point and a direction in the gun's frame (the mounts' units). */
export interface MountPort {
  readonly eject: WPoint;
  readonly ejectDir: WPoint;
}

/** A building's ports, by its definition (made once: its head's, brought into the mounts' units). */
const headPorts = new Map<string, MountPort | null>();

/**
 * Where a spent case leaves mount `index` of `e`: its mount look's (an emplacement's, a vehicle's) — or, a building's
 * gun (sim/build/work-sentry.ts), its head's port (client/looks/buildings/: written life size in the head's frame,
 * which stands on the building's pivot; here in the mounts' units, from the mount's own height).
 */
export function mountPort(e: Crewed, index: number): MountPort | undefined {
  const look = mountLookOf(e.def, index);
  if (look) return look;
  let port = headPorts.get(e.def);
  if (port === undefined) {
    const head = BUILDING_LOOKS.find(e.def)?.head;
    const at = head?.eject;
    const z = crewOf(e)?.mounts[0]?.at.z;
    port = head && at && z !== undefined ? { eject: { x: at.at.x / DRAW_SCALE.xy, y: at.at.y / DRAW_SCALE.xy, z: (head.z + at.at.z - z) / DRAW_SCALE.z }, ejectDir: at.dir } : null;
    headPorts.set(e.def, port);
  }
  return index === 0 && port ? port : undefined;
}

/** What the soldier system hands the rig for a seated soldier: its hands on the mount's grips (body space). */
export interface SeatedHands {
  left: { x: number; y: number; z: number };
  right: { x: number; y: number; z: number };
}

export const seatedHands = (): SeatedHands => ({ left: { x: 0, y: 0, z: 0 }, right: { x: 0, y: 0, z: 0 } });

const hands = mountFrame();

/**
 * Where soldier `s`'s hands go while it mans a gun (null: it mans nothing, or the mount has no look): the mount's grips
 * this frame, in body space (client/rig/space.ts), into `out`.
 */
export function handsOnMount(sim: SimView, s: Readonly<KnownSoldier>, interp: Interpolator, alpha: number, out: SeatedHands): SeatedHands | null {
  // A remote seat (the drone's pilot): both hands on its controller, in front of the chest.
  if (pilotHands(sim, s, interp, alpha, out)) return out;
  // Astride a saddle at the bars (a quad's rider): both hands on the grips, turned with the steering (client/rides.ts).
  if (rideGrips(sim, s, interp, alpha, out)) return out;
  const seat = seatWeapon(sim, s);
  const look = seat ? mountLookOf((seat.e as Crewed).def, seat.index) : undefined;
  if (!seat || !look) return null;
  const e = seat.e as Crewed;
  mountAt(e, seat.index, interp, alpha, hands);
  const [l, r] = look.grips;
  toBodyPoint(onGun(hands, l, hands.pitch, out.left));
  if (look.rounds) loaderHand(e as Known<EmplacementEntity>, seat.index, hands, look, out.right);
  else onGun(hands, r, hands.pitch, out.right);
  toBodyPoint(out.right);
  return out;
}

/** How far a loader is through its cycle after a round: 0 as it fires .. 1 ready again (a mount that never fired: 1). */
export function loaderCycle(e: Known<EmplacementEntity>, index: number): number {
  const m = e.mounts[index]!;
  const fire = ITEMS.get(m.item.def).fire;
  const cycle = fire && "trigger" in fire ? 60 / fire.trigger.rpm : 1;
  return m.reloadStage !== "idle" ? 0.3 : Math.max(0, Math.min(1, 1 - m.fireCooldown / cycle));
}

const crate = { x: 0, y: 0, z: 0 };
const muzzle = { x: 0, y: 0, z: 0 };
const low = { x: 0, y: 0, z: 0 };

/**
 * Where a loader's right hand is (world), into `out`: over the muzzle with the next round while it is ready; as a round
 * goes, away from the blast and down, then to the nearest round at hand, and back up over the muzzle with it.
 * Whether it holds a round: `holding` (the round drawn in its hand).
 */
export function loaderHand(e: Known<EmplacementEntity>, index: number, f: Readonly<MountFrame>, look: MountLook, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  const t = loaderCycle(e, index);
  onGun(f, look.grips[1], f.pitch, muzzle);
  if (t >= 0.85) return copyTo(out, muzzle);
  // The round nearest the tube's back, as the spots lie round the pit.
  nearestRound(e, index, look, f, crate);
  // Away from the blast: down by the breech, toward the loader's side.
  onGun(f, { x: 0.3, y: -0.35, z: -0.1 }, 0, low);
  if (t < 0.12) return mixTo(out, muzzle, low, smooth(t / 0.12));
  if (t < 0.45) return mixTo(out, low, crate, smooth((t - 0.12) / 0.33));
  return mixTo(out, crate, muzzle, smooth((t - 0.45) / 0.4));
}

/** Whether a loader's hand holds a round now (on its way back from the crates, and over the muzzle). */
export const loaderHolds = (e: Known<EmplacementEntity>, index: number): boolean => loaderCycle(e, index) >= 0.45;

const spotAt = { x: 0, y: 0 };

/** The round at hand nearest the loader's side of the tube (world, into `out`). */
function nearestRound(e: Known<EmplacementEntity>, index: number, look: MountLook, f: Readonly<MountFrame>, out: { x: number; y: number; z: number }): void {
  const spots = look.rounds?.spots ?? [];
  const def = mountDef(e, index);
  pivotOf(e, def, pivot);
  let best = Infinity;
  const bx = f.x - Math.cos(f.yaw) * 0.5;
  const by = f.y - Math.sin(f.yaw) * 0.5;
  for (const p of spots) {
    inFrame(pivot.x, pivot.y, e.angle, { x: p.x * DRAW_SCALE.xy, y: p.y * DRAW_SCALE.xy }, spotAt);
    const d = Math.hypot(spotAt.x - bx, spotAt.y - by);
    if (d >= best) continue;
    best = d;
    out.x = spotAt.x;
    out.y = spotAt.y;
    out.z = p.z * DRAW_SCALE.z + 0.08;
  }
}

const smooth = (t: number): number => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};

function copyTo(out: { x: number; y: number; z: number }, a: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  out.x = a.x;
  out.y = a.y;
  out.z = a.z;
  return out;
}

function mixTo(out: { x: number; y: number; z: number }, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, k: number): { x: number; y: number; z: number } {
  out.x = a.x + (b.x - a.x) * k;
  out.y = a.y + (b.y - a.y) * k;
  out.z = a.z + (b.z - a.z) * k;
  return out;
}

/** A world point into body space, in place. */
function toBodyPoint(p: { x: number; y: number; z: number }): void {
  p.x /= DRAW_SCALE.xy;
  p.y /= DRAW_SCALE.xy;
  p.z /= DRAW_SCALE.z;
}

/** Mount `index` of `e` as the sim has it now (no blending: an event's own tick), into `out`. */
export function mountNow(e: Crewed, index: number, out: MountFrame): MountFrame {
  const def = mountDef(e, index);
  const m = e.mounts[index]!;
  pivotOf(e, def, pivot);
  out.x = pivot.x;
  out.y = pivot.y;
  out.z = e.z + def.at.z;
  out.yaw = m.yaw;
  out.aimDist = m.aimDist;
  return lookOn(e, index, out);
}

/** The crewed thing (an emplacement, a vehicle) and the mount a hand event came from (`mountId`, and the item it fired), or null. */
export function eventMount(sim: SimView, mountId: number | undefined, item: string): { e: Known<EmplacementEntity>; index: number } | null {
  if (mountId === undefined) return null;
  const e = sim.world.get(mountId) as Known<EmplacementEntity> | undefined;
  // (A thing with mounts and no crew def — a base-war unit, its gun in its own hands — has no mount to draw from.)
  if (!e || !Array.isArray(e.mounts) || !crewOf(e)) return null;
  const index = e.mounts.findIndex((m) => m.item.def === item);
  return index >= 0 ? { e, index } : null;
}

/**
 * What `s` holds up in its own hands — what its held-item UI is drawn for: a grenade's throw arc and rings, a gun's
 * hip-spread ring — or null: seated, its hands are the seat's (the sim puts the item away; this also covers the frame
 * an item is raised while it sits, before the next tick puts that away too) — but at a "hands" seat (a quad's
 * pillion) they are its own.
 */
export const ownItemUp = <I extends ItemLike>(sim: SimView, s: Holding<I> & Readonly<Pick<KnownSoldier, "seat" | "seatIndex">>): I | null => (ownHandsFree(sim, s) ? held(s) : null);

/** What `s` aims with: the gun it mans (a mortar aims at the floor), else what it holds (client/aim.ts `cursorAimHeight`). */
export function aimedItem(sim: SimView, s: Readonly<KnownSoldier>): ItemDef {
  const seat = s.alive ? seatWeapon(sim, s) : null;
  return seat ? ITEMS.get(seat.e.mounts[seat.index]!.item.def) : heldDef(s);
}

// appended (the drone: a remote seat's pilot holds its controller, client/renderers/drone.ts draws it in its hands)

/** Where a pilot holds its controller: this far out in front of the chest, the hands this far apart, this far under it. */
const CONTROLLER = { out: 0.3, apart: 0.1, under: 0.14 } as const;
const blend2: Pose = { x: 0, y: 0, z: 0, angle: 0 };

/**
 * Where soldier `s`'s hands hold a remote seat's controller (the drone's pilot), in body space, into `out`; null: it
 * sits in no remote seat.
 */
export function pilotHands(sim: SimView, s: Readonly<KnownSoldier>, interp: Interpolator, alpha: number, out: SeatedHands): SeatedHands | null {
  if (s.seat < 0 || !s.alive) return null;
  const seated = seatedIn(sim, s);
  if (!seated?.crew.seats[s.seatIndex]?.remote) return null;
  interp.pose(s.id, s.x, s.y, s.crouch, s.aim, alpha, blend2);
  const c = Math.cos(blend2.angle);
  const sn = Math.sin(blend2.angle);
  const z = chestAt(blend2.z) - CONTROLLER.under;
  for (const [hand, side] of [[out.left, -1], [out.right, 1]] as const) {
    hand.x = blend2.x + c * CONTROLLER.out - sn * side * CONTROLLER.apart;
    hand.y = blend2.y + sn * CONTROLLER.out + c * side * CONTROLLER.apart;
    hand.z = z;
    toBodyPoint(hand);
  }
  return out;
}
