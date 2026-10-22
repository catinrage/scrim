/**
 * A seated soldier's tick (docs/design/foundation.md §3.8 "The actor stage"; docs/tracks/emplacements.md): instead
 * of moving and using its own hands, its command drives its seat (CONTROLS by the seat's `control`).
 *
 *   stance (a "kneel" seat keeps it down; a "stand" seat ducks while Crouch is held) → E leaves, `Command.seat`
 *   moves → the aim punch settles → the control → it stands where the seat now is → what it carries (heat cools …)
 *
 * The "aim" control: each of the seat's mounts turns toward the aim point — from its own pivot — clamped into its arc,
 * at most its traverse speed a tick; a number key picks the round its first mount loads next (a mortar's shells:
 * `Command.slot` is an index into its ammunition's types); then the first mount's hands step as a soldier's do
 * (sim/items/hands.ts: timers, the reload, the trigger and its behaviour — a gun's rounds, a launcher's shells — the
 * spread's recovery), through a mount wielder (sim/seats/mount.ts). Ducked, nothing fires; nor while a trigger held
 * down as it sat (`MountState.latched`) is still down. The mount's heat cools in the entity's own step
 * (sim/seats/emplacement.ts), manned or not.
 *
 * Its own hands hold nothing all along: anything raised meanwhile (the sandbox's Give) is put away at once
 * (`stowHand`), to come up as it leaves — except at a "hands" seat (a quad's pillion: sim/seats/hands-seat.ts),
 * whose soldier aims, fires and throws with its own, its legs still.
 */
import { angleDiff } from "../../core/math";
import * as smath from "../../core/smath";
import { BUTTON, hasButton, pressedNow, type Command } from "../command";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { carryItems } from "../items/carry";
import { useHeld } from "../items/hands";
import { stepReload } from "../items/reload";
import { recoverAccuracy } from "../items/spread";
import { settlePunch } from "../punch";
import { proposedStance, CROUCH } from "../stance";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import { flyControl, releaseFly } from "../drone/fly";
import type { DroneEntity } from "../drone/types";
import { aimInArc, mountWielder, pileBrass, pivotOf, traverse } from "./mount";
import { leaveSeat, moveSeat, placeInSeat, seatedIn, stowHand } from "./seats";
import { driveControl, releaseDrive } from "../vehicles/drive-control";
import type { VehicleEntity } from "../vehicles/types";
import type { CrewDef, CrewedEntity, SeatDef } from "./types";
import type { Known } from "../known";
import { handsControl } from "./hands-seat";

/** Past this far down, a gunner at a "stand" seat is ducked behind the parapet: its gun does not fire. */
export const DUCKED = 0.5;

/**
 * One tick of seated soldier `s` (alive). False when it is no longer seated after it (it left, or what it sat in is
 * gone): the caller steps it on its feet from the next tick.
 */
export function stepSeated(ctx: SimContext, s: Soldier, cmd: Command): boolean {
  const seated = seatedIn(ctx, s);
  if (!seated) {
    leaveSeat(ctx, s, "gone");
    return false;
  }
  const { e, crew } = seated;
  const seat = crew.seats[s.seatIndex]!;
  // (A "hands" seat's soldier keeps what it holds up: sim/seats/hands-seat.ts.)
  if (seat.control !== "hands") stowHand(s);
  const prev = s.buttons;
  seatStance(ctx, s, seat, cmd, prev);
  // Out (where its seat lets it: a vehicle's door; boxed in, it stays).
  if (pressedNow(cmd.buttons, prev, BUTTON.Use) && leaveSeat(ctx, s, "left")) return false;
  if (cmd.seat !== undefined && cmd.seat >= 0 && cmd.seat < crew.seats.length) moveSeat(ctx, s, cmd.seat);
  // A vehicle's number keys move its crew between seats (a mortar's pick its shells: the "aim" control) — at a "hands"
  // seat they are its own weapons'.
  if (crew.seatKeys && seat.control !== "hands" && cmd.slot >= 0 && cmd.slot < crew.seats.length) moveSeat(ctx, s, cmd.slot);
  const now = crew.seats[s.seatIndex]!;
  // Its own hands (a quad's pillion): its aim, its gun, its throws; it stands where the seat is.
  if (now.control === "hands") {
    handsControl(ctx, s, now, now === seat ? cmd : { ...cmd, slot: -1 });
    placeInSeat(s, e, crew, s.seatIndex);
    return true;
  }
  settlePunch(s, TICK_DT);
  if (now.control === "aim") aimControl(ctx, s, e, crew, now, crew.seatKeys ? { ...cmd, slot: -1 } : cmd, prev);
  else if (now.control === "fly" && !flyControl(ctx, s, e, cmd, prev)) return false;
  else if (now.control === "drive") driveControl(ctx, e, s, now, cmd, prev);
  else if (now.control === "none") s.aim = e.angle;
  placeInSeat(s, e, crew, s.seatIndex);
  s.aimDist = cmd.aimDist;
  s.aimZ = null;
  carryItems(ctx, s, null, false);
  return true;
}

/**
 * Seated soldier `s` while play is frozen (a match's end: sim/sim.ts): its command is not read, so nobody is at the
 * controls of what it sits in. What its seat drives gets no input — a vehicle no throttle and its handbrake, a drone
 * no stick — instead of keeping the last command's: the inputs are entity fields that only this soldier's step writes
 * (defects A3 and H8).
 */
export function releaseSeat(ctx: SimContext, s: Soldier): void {
  const seated = seatedIn(ctx, s);
  if (!seated) return;
  const control = seated.crew.seats[s.seatIndex]!.control;
  if (control === "drive") releaseDrive(seated.e as VehicleEntity);
  else if (control === "fly") releaseFly(seated.e as DroneEntity);
}

/**
 * Down or up: a "kneel" seat keeps it down all along, a "sit" seat (a saddle) up; a "stand" seat as its Crouch says (a
 * `stance` event as it changes).
 */
function seatStance(ctx: SimContext, s: Soldier, seat: SeatDef, cmd: Command, prev: number): void {
  const kneel = seat.stance === "kneel";
  const sit = seat.stance === "sit";
  const want = kneel || (!sit && hasButton(cmd.buttons, BUTTON.Crouch));
  const rate = TICK_DT / CROUCH.time;
  const desired = want ? Math.min(1, s.crouch + rate) : Math.max(0, s.crouch - rate);
  const next = proposedStance(ctx, s, desired);
  if (!kneel && !sit && want !== hasButton(prev, BUTTON.Crouch) && (next !== s.crouch || desired === s.crouch)) ctx.emit("stance", { soldierId: s.id, crouch: ctx.hooks.stanceChange.size && next !== s.crouch ? next > s.crouch : want, x: s.x, y: s.y });
  s.crouch = next;
}

const aimAt = { x: 0, y: 0 };
const pivot = { x: 0, y: 0 };

/** The "aim" control: the seat's mounts turn toward the aim point inside their arcs; the first one's rounds and hands. */
function aimControl(ctx: SimContext, s: Soldier, e: CrewedEntity, crew: CrewDef, seat: SeatDef, cmd: Command, prev: number): void {
  // Where the command aims (from where the soldier stands): each mount turns toward it from its own pivot.
  aimAt.x = s.x + smath.cos(cmd.aimAngle) * cmd.aimDist;
  aimAt.y = s.y + smath.sin(cmd.aimAngle) * cmd.aimDist;
  for (const index of seat.mounts) {
    const def = crew.mounts[index]!;
    const m = e.mounts[index]!;
    pivotOf(e, def, pivot);
    const want = smath.atan2(aimAt.y - pivot.y, aimAt.x - pivot.x);
    m.yaw = traverse(m.yaw, aimInArc(want, e.angle, def.arc), def.turn * TICK_DT);
    m.aimDist = smath.hypot(aimAt.x - pivot.x, aimAt.y - pivot.y);
  }
  const first = seat.mounts[0];
  if (first === undefined) return;
  const m = e.mounts[first]!;
  s.aim = m.yaw;
  pickRound(ctx, s, e, first, cmd.slot);
  const ducked = seat.stance === "stand" && s.crouch >= DUCKED;
  // A trigger held down as it sat (a pin it was holding out) fires nothing until it is let go.
  if (m.latched && !hasButton(cmd.buttons, BUTTON.Fire)) m.latched = false;
  stepMountHands(ctx, s, e, crew, first, ducked || m.latched ? { ...cmd, buttons: cmd.buttons & ~BUTTON.Fire } : cmd, prev);
}

/** A number key while seated picks the round the mount loads next (its ammunition's types, in order): a `toggle` "ammo". */
function pickRound(ctx: SimContext, s: Soldier, e: CrewedEntity, index: number, slot: number): void {
  const m = e.mounts[index]!;
  const types = ITEMS.get(m.item.def).ammo?.types ?? [];
  const next = types[slot];
  if (slot < 0 || next === undefined || next === m.item.ammo || types.length < 2) return;
  m.item.ammo = next;
  ctx.emit("toggle", { soldierId: s.id, item: m.item.def, what: "ammo", mode: slot, on: true });
}

/** One tick of a manned mount's hands, as a soldier's own (sim/items/hands.ts): timers, reload, the trigger, the recovery. */
function stepMountHands(ctx: SimContext, s: Soldier, e: CrewedEntity, crew: CrewDef, index: number, cmd: Command, prev: number): void {
  const m = e.mounts[index]!;
  const def = ITEMS.get(m.item.def);
  const cycling = m.fireCooldown > 0;
  m.fireCooldown -= TICK_DT;
  m.drawTimer = Math.max(0, m.drawTimer - TICK_DT);
  m.actionTimer = Math.max(0, m.actionTimer - TICK_DT);
  const w = mountWielder(ctx, e, crew.mounts[index]!, index, s);
  stepReload(ctx, w, m.item, def);
  const shots = m.shotCount;
  const fired = useHeld(ctx, w, m.item, def, cmd, prev, cycling);
  pileBrass(m, shots);
  if (!fired) m.fireCooldown = Math.max(0, m.fireCooldown);
  recoverAccuracy(m, def, TICK_DT, fired, m.item);
}

/** Whether a mount of `crew` can bear on (x, y) from `e`: inside its arc (the bots' test for a target). */
export function bears(e: Readonly<Known<CrewedEntity>>, crew: CrewDef, index: number, x: number, y: number): boolean {
  const def = crew.mounts[index]!;
  pivotOf(e, def, pivot);
  const want = smath.atan2(y - pivot.y, x - pivot.x);
  return def.arc >= Math.PI || Math.abs(angleDiff(e.angle, want)) <= def.arc;
}
