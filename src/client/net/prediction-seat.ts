/**
 * The player's own soldier in a seat (client/net/prediction.ts): a manned gun's or emplacement's gunner, a vehicle's
 * crew, the drone's pilot. Its command drives what it sits in, so that is predicted with it, on a **copy** of it made
 * from every state shown (sim/predict.ts `InertContext.refresh(standIn, seatIn)`): the mounts of its seat turn toward
 * the aim and their hands fire, a flown drone takes its ticks of flight. A vehicle's hull is not moved — its body is
 * the server's, in the past with the rest of the world — but the turret on it answers at once.
 *
 * - **what is shown**: the copy's mounts of the seat (where each points, how far off its aim point is, its hands and
 *   its gun: the HUD's belt, the heat, a reload) and a drone's flight (where it is, how it moves and faces, the height
 *   it holds, its feed's camera) are written into the replica's record of the thing, in place of the server's — the
 *   renderers, the effects, the HUD and the feed's camera read them unchanged — and taken out again before the next
 *   state is applied (`restore`).
 * - **how it is drawn**: between its own last two predicted ticks, by the command clock's blend, as the player's
 *   soldier is (`poses`: the interpolator's `ahead`, client/interpolate.ts) — a mount by its yaw and reach, its place
 *   its hull's; a drone whole.
 * - **what it does not take**: a step that would take the soldier out of its seat, or to another, is the server's
 *   word (`kept`: those parts of the command are left out) — as taking a seat is. (At a "hands" seat — a quad's
 *   pillion — the number keys are its own weapons', and kept: its hands are predicted as on foot.)
 */
import { BUTTON, pressedNow, type Command } from "../../sim/command";
import { DRONE, KIT } from "../../sim/drone/drone";
import { categoryIndex, type ItemInstance } from "../../sim/items/inventory";
import { crewOf } from "../../sim/seats/seats";
import type { CrewDef, CrewedEntity, MountState } from "../../sim/seats/types";
import { clonePlain } from "../../sim/snapshot";
import type { Soldier } from "../../sim/state";
import type { World } from "../../sim/world/world";
import { mountKey } from "../interpolate";
import type { AheadPose } from "./prediction-stand-ins";

/** What a drone's flight writes of it, and its pilot's stick and camera: what of a predicted drone the record shows. */
export const FLIGHT = ["x", "y", "z", "vx", "vy", "vz", "ax", "ay", "angle", "face", "alt", "stickX", "stickY", "nv", "thermal"] as const;

type Fields = Record<string, unknown>;

/** A pose the picture blends from (the `from` of an `AheadPose`), kept by key from tick to tick. */
interface Pose4 {
  x: number;
  y: number;
  z: number;
  angle: number;
  place: boolean;
}

export class SeatCopy {
  /** The copy of what the predicted soldier sits in — the same record from state to state while it is the same thing —, its crew, and the mounts of its seat. Null: none. */
  copy: CrewedEntity | null = null;
  private crew: CrewDef | null = null;
  private mounts: readonly number[] = [];
  private drone = false;
  /** Its seat's own hands are the soldier's (a quad's pillion: the "hands" control): its number keys are its weapons'. */
  private hands = false;
  /** Its soldier's body rides it (a gunner at an emplacement, a vehicle's crew); false: the seat is remote (the drone's pilot stays where it knelt). */
  rides = false;
  /** The replica's own record of it while the copy is shown, and what the copy's showing took out of it. */
  private record: CrewedEntity | null = null;
  private keptMounts: MountState[] | null = null;
  /** The server's flight of a drone shown (null: none is). */
  private keptFlight: Fields | null = null;
  /** The records the copy is shown through: the mounts list, a mount and its gun by index. */
  private readonly shownMounts: MountState[] = [];
  private readonly shownMount = new Map<number, MountState>();
  private readonly shownItem = new Map<number, ItemInstance>();
  /** Where each thing drawn of it stood the tick before the copy's newest (by the interpolator's key), and how it is drawn. */
  private readonly from = new Map<number, Pose4>();
  private readonly drawn = new Map<number, AheadPose>();
  /** How far the picture stands between the copy's last two ticks (the command clock's blend). */
  alpha = 1;

  /**
   * Soldier `s` (the replica's record) sits in what the replica's `world` holds for its seat: the copy, made afresh from
   * the state shown (`restore` first), or null — nothing it sits in that a prediction can drive (it is not in the
   * client's share, or has no crew).
   */
  take(world: World, s: Readonly<Soldier>): CrewedEntity | null {
    const e = s.seat >= 0 ? world.get(s.seat) : undefined;
    const crew = e ? crewOf(e) : null;
    const seat = crew?.seats[s.seatIndex];
    if (!e || !crew || !seat) {
      this.drop();
      return null;
    }
    const fresh = clonePlain(e) as unknown as CrewedEntity;
    if (this.copy?.id === e.id) refill(this.copy as unknown as Fields, fresh as unknown as Fields);
    else {
      this.from.clear();
      this.copy = fresh;
    }
    this.crew = crew;
    this.mounts = seat.mounts;
    this.drone = e.kind === DRONE.id && seat.control === "fly";
    this.hands = seat.control === "hands";
    this.rides = seat.remote !== true;
    return this.copy;
  }

  /** It sits in nothing to predict (on its feet, down, gone): nothing is shown or drawn of a seat. */
  drop(): void {
    this.restore();
    this.copy = null;
    this.crew = null;
    this.mounts = [];
    this.drone = false;
    this.hands = false;
    this.rides = false;
    this.from.clear();
    this.drawn.clear();
  }

  /** Command `c` for seated soldier `s`, less what would take it out of its seat or to another: those are the server's word. */
  kept(c: Command | null, s: Readonly<Soldier>): Command | null {
    const crew = this.crew;
    if (!c || !crew) return c;
    let out = c;
    if (pressedNow(c.buttons, s.buttons, BUTTON.Use)) out = { ...out, buttons: out.buttons & ~BUTTON.Use };
    if (out.seat !== undefined && out.seat >= 0) out = { ...out, seat: -1 };
    // (A number key moves the crew between a vehicle's seats — the server's word —, but at a "hands" seat it is the soldier's own weapon's.)
    if (out.slot >= 0 && ((crew.seatKeys && !this.hands) || (this.drone && out.slot === categoryIndex(KIT)))) out = { ...out, slot: -1 };
    return out;
  }

  /** The copy as it stands now is where the picture blends from toward its next tick. */
  before(): void {
    const e = this.copy;
    if (!e) return;
    for (const i of this.mounts) {
      const m = e.mounts[i];
      if (m) this.mark(mountKey(e.id, i), 0, 0, m.aimDist, m.yaw, false);
    }
    if (this.drone) this.mark(e.id, e.x, e.y, e.z, e.angle, true);
  }

  private mark(key: number, x: number, y: number, z: number, angle: number, place: boolean): void {
    let p = this.from.get(key);
    if (!p) this.from.set(key, (p = { x, y, z, angle, place }));
    p.x = x;
    p.y = y;
    p.z = z;
    p.angle = angle;
    p.place = place;
  }

  /** How the picture draws what of the copy is shown, by the interpolator's key, into `into` (the interpolator's `ahead`). */
  poses(into: Map<number, AheadPose>): void {
    if (!this.copy) return;
    for (const [key, from] of this.from) {
      let pose = this.drawn.get(key);
      if (!pose) this.drawn.set(key, (pose = { exact: false, ox: 0, oy: 0, oz: 0, from, alpha: 1 }));
      pose.from = from;
      pose.alpha = this.alpha;
      into.set(key, pose);
    }
  }

  /** Whether anything of a seat is drawn ahead of the world. */
  get drawing(): boolean {
    return this.copy !== null && this.from.size > 0;
  }

  /** The copy's mounts of the seat and a drone's flight into `record` (the replica's own: kept for `restore`). */
  show(record: CrewedEntity | undefined): void {
    const e = this.copy;
    if (!e || !record || record.id !== e.id) return this.restore();
    if (this.record !== record) {
      this.restore();
      this.record = record;
      this.keptMounts = record.mounts;
      if (this.drone) {
        const from = record as unknown as Fields;
        this.keptFlight = {};
        for (const k of FLIGHT) this.keptFlight[k] = from[k];
      }
    }
    const shown = this.shownMounts;
    const real = this.keptMounts!;
    shown.length = 0;
    for (let i = 0; i < real.length; i++) shown.push(real[i]!);
    for (const i of this.mounts) {
      const m = e.mounts[i];
      if (!m || !real[i]) continue;
      let mine = this.shownMount.get(i);
      if (!mine) this.shownMount.set(i, (mine = { ...m }));
      let item = this.shownItem.get(i);
      if (!item) this.shownItem.set(i, (item = { ...m.item }));
      Object.assign(mine, m);
      mine.item = Object.assign(item, m.item);
      shown[i] = mine;
    }
    record.mounts = shown;
    if (this.keptFlight) {
      const to = record as unknown as Fields;
      const of = e as unknown as Fields;
      for (const k of FLIGHT) to[k] = of[k];
    }
  }

  /** The record as the server sent it again: before a state is applied to the replica. */
  restore(): void {
    const record = this.record;
    if (!record) return;
    this.record = null;
    if (this.keptMounts) record.mounts = this.keptMounts;
    this.keptMounts = null;
    const flight = this.keptFlight;
    if (!flight) return;
    this.keptFlight = null;
    const to = record as unknown as Fields;
    for (const k of FLIGHT) to[k] = flight[k];
  }
}

/** `target` made what `source` is (a fresh copy's fields, taken over: the same record goes on). */
function refill(target: Fields, source: Fields): void {
  for (const k of Object.keys(target)) if (!(k in source)) delete target[k];
  Object.assign(target, source);
}
