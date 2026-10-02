/**
 * Where hands work on an entity (Heist: a held E, client/rig/work.ts), by its
 * kind — as its renderer draws it: the face of a safe's dial, the lock under
 * a door's handle on the side the worker stands. The soldiers system asks for
 * the spot of the entity a soldier's channel is on (`Soldier.busy.entity`)
 * and hands it to the rig; a kind without one here is worked standing as it
 * is. World metres.
 */
import { DOOR } from "../../sim/doors/door";
import type { DoorEntity } from "../../sim/doors/types";
import { SAFE } from "../../sim/heist/safe";
import type { SafeEntity } from "../../sim/heist/types";
import { SAFE_LOOKS } from "../looks/heist/looks";
import { handleOf } from "./door";
import type { Known, KnownEntity } from "../../sim/known";

/** A spot in the world (m). */
export interface Spot {
  x: number;
  y: number;
  z: number;
}

/** Where `e` is worked by someone standing at (x, y), into `out`; false: it has no spot of its own. */
type WorkPoint = (e: Readonly<KnownEntity>, x: number, y: number, out: Spot) => boolean;

/** A safe's lock: the face of its dial, on its door (its look's, at the scale it is drawn). */
function safeDial(e: Readonly<KnownEntity>, _x: number, _y: number, out: Spot): boolean {
  const look = SAFE_LOOKS[(e as Readonly<Known<SafeEntity>>).def];
  if (!look) return false;
  const c = Math.cos(e.angle);
  const s = Math.sin(e.angle);
  const d = look.dial;
  out.x = e.x + (c * d.x - s * d.y) * look.scale;
  out.y = e.y + (s * d.x + c * d.y) * look.scale;
  out.z = d.z * look.scale;
  return true;
}

/** A door's lock: under its handle, on the face toward the worker. */
function doorLock(e: Readonly<KnownEntity>, x: number, y: number, out: Spot): boolean {
  const front = (x - e.x) * Math.cos(e.angle) + (y - e.y) * Math.sin(e.angle) >= 0;
  handleOf(e as Readonly<Known<DoorEntity>>, front ? 1 : -1, out);
  return true;
}

export const WORK_POINTS: Readonly<Record<string, WorkPoint>> = { [SAFE.id]: safeDial, [DOOR.id]: doorLock };

/** The spot hands work on `e` from (x, y), into `out`; false: its kind names none. */
export const workPoint = (e: Readonly<KnownEntity>, x: number, y: number, out: Spot): boolean => WORK_POINTS[e.kind]?.(e, x, y, out) ?? false;
