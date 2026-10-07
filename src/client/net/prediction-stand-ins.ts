/**
 * What the player's own hands put into the world, shown at once (docs/plan M8.6; client/net/prediction.ts): a
 * grenade thrown on a link that takes time leaves the hand on the frame of the throw, not a round trip later.
 *
 * The predicted step makes the grenade and keeps it out of the world (sim/predict.ts: `spawned`). What flies as a
 * thrown thing does (the bounce motion) gets a **stand-in**: a projectile record of this module's own, under an id
 * no server gives (`STAND_IN_IDS`), flown on the arc the throw predicts — the sim's own bounce physics against the
 * map (sim/projectiles/motion-bounce.ts: what the held grenade's arc is drawn with), a little slower than it truly
 * flies (`STAND_IN_PACE`), so that the server's own, which is shown later, can catch up with it.
 *
 * - **Until the server's own is shown** the stand-in is in the replica's world: an entity like any other, drawn,
 *   trailed and lit by whatever draws projectiles (`show` puts it in, `restore` takes it out before a state is
 *   applied). `entity` and `entityEnd` say when it comes and goes; the prediction's `throw` names it.
 * - **From then** (the server's `throw`, answered by the prediction's: client/net/prediction-events.ts) the
 *   stand-in's flight is shown in the server's own record of the grenade (`show` / `restore`, as a predicted
 *   soldier's body is), and the picture draws that record as it stands (`ahead`: client/interpolate.ts) — so one
 *   grenade is drawn, where the stand-in is, under the server's id.
 * - **Where the two meet** — the stand-in slows by how far ahead it is, and the server's grenade comes to have
 *   flown as long (`STAND_IN_MET`) — the record is the server's again, and what little is left between them is
 *   eased in.
 *
 * It is flight only: a stand-in goes off on nothing (one that would go off on impact holds where it struck), hurts
 * nothing, and is gone when the server's is — or when no word of the server's comes (`STAND_IN_WAIT`: a throw the
 * server never made).
 */
import { PROJECTILES } from "../../sim/content";
import type { SimEventMap, SimEventType } from "../../sim/events";
import type { GameMap } from "../../sim/game-map";
import { bounceOf, isAudible, stepGrenadeBody, strikePoint, type Contact, type PhysicsMap } from "../../sim/projectiles/motion-bounce";
import type { ProjectileEntity } from "../../sim/projectiles/projectile";
import type { SimState } from "../../sim/state";
import { TICK_DT } from "../../sim/types";
import type { Entity } from "../../sim/world/entity";
import type { World } from "../../sim/world/world";
import { STAND_IN_APART, STAND_IN_ASTRAY, STAND_IN_EASE, STAND_IN_MET, STAND_IN_PACE, STAND_IN_SLOWEST, STAND_IN_WAIT } from "./tuning";

/** The ids stand-ins take: above every id a server gives (its own count from 1; the map's from 1 000 000 000). */
export const STAND_IN_IDS = 2_000_000_000;

/** How the picture draws an entity that is ahead of the world (client/interpolate.ts `Interpolator.ahead`). */
export interface AheadPose {
  /** Drawn as its record stands — the stand-in's flight — not between the last two states. */
  exact: boolean;
  /** What is left to ease in once the picture has gone over to the server's own (m): added to where it is drawn. */
  ox: number;
  oy: number;
  oz: number;
  // appended (the player's seat, predicted: client/net/prediction-seat.ts)
  /**
   * Drawn between its own last two predicted ticks, not the last two states: where it stood the tick before (its x and
   * y only when `place`: a mount's place is its hull's, drawn as that is), and how far the picture stands between
   * (`alpha`, 0..1: the command clock's blend). Absent: as above.
   */
  from?: { readonly x: number; readonly y: number; readonly z: number; readonly angle: number; readonly place: boolean };
  alpha?: number;
}

/** The replica, as far as a stand-in needs it: its entities, its map, and the store that indexes them. */
export interface StandInHost {
  readonly state: SimState;
  readonly map: GameMap;
  readonly world: World;
}

/** The fields of a projectile its flight writes: what of a stand-in the server's own record shows. */
const FLIGHT = ["x", "y", "z", "vx", "vy", "vz", "angle", "resting", "bounces", "spinRate", "age"] as const;
const TAU = Math.PI * 2;

type Fields = Record<string, unknown>;

interface StandIn {
  /** Its own record: flown here. */
  readonly e: ProjectileEntity;
  /** Seconds it has flown with no word of the server's own. */
  waited: number;
  /** It struck, and goes off on impact: it holds where it struck. */
  spent: boolean;
  /** In the replica's list of entities now (until the server's own is shown). */
  listed: boolean;
  /** The server's own, once its word is shown (-1: not yet). */
  real: number;
  /** Seconds of lead that would stop it altogether (its pace is 1 less its lead over this): set as the server's own is first seen; 0 until then. */
  close: number;
  /** The server's record and its own values of the flight's fields, while the stand-in's are shown in it. */
  record: ProjectileEntity | null;
  readonly kept: Fields;
}

/** What a stand-in says of itself, to the replica's listeners: handed on by whoever keeps the prediction's events. */
export type SayStandIn = <K extends SimEventType>(type: K, payload: SimEventMap[K]) => void;

const contacts: Contact[] = [];

export class StandIns {
  /** How the picture draws what is ahead of the world, by entity id (the server's own, while a stand-in's flight is shown in it, and a moment after). */
  readonly ahead = new Map<number, AheadPose>();
  private readonly flying: StandIn[] = [];
  private next = STAND_IN_IDS;

  constructor(
    private readonly host: StandInHost,
    private readonly say: SayStandIn,
  ) {}

  /** Stand-ins in flight (tests; a tool). */
  get count(): number {
    return this.flying.length;
  }

  /** The stand-in with this id, or the one shown in the server's record with it (tests: where it is). */
  at(id: number): Readonly<ProjectileEntity> | null {
    return this.flying.find((s) => s.e.id === id || s.real === id)?.e ?? null;
  }

  /**
   * A predicted step made `made` and did not keep it: when it is a thrown thing, a stand-in of it flies from now.
   * Returns the stand-in's id (what the prediction's `throw` names), or -1: nothing stands in for it.
   */
  add(made: Readonly<Entity>): number {
    if (made.kind !== "projectile") return -1;
    const thrown = made as ProjectileEntity;
    const def = PROJECTILES.find(thrown.def);
    if (!def || def.motion !== "bounce" || def.homing) return -1;
    const e: ProjectileEntity = { ...thrown, id: this.next++ };
    this.flying.push({ e, waited: 0, spent: false, listed: false, real: -1, close: 0, record: null, kept: {} });
    this.say("entity", { entityId: e.id, kind: e.kind, x: e.x, y: e.y, z: e.z, owner: e.owner });
    return e.id;
  }

  /** The server's word of the throw stand-in `id` stood in for is shown: its own grenade is entity `real`. */
  link(id: number, real: number): void {
    const s = this.flying.find((o) => o.e.id === id);
    if (!s || s.real >= 0) return;
    s.real = real;
    this.unlist(s);
    this.ahead.set(real, { exact: true, ox: 0, oy: 0, oz: 0 });
  }

  /**
   * `seconds` of the match pass: each stand-in flies on (at its pace), the picture goes over to the server's own
   * where the two meet, and what was left between two that met falls away. `alpha`: how far the picture stands
   * between the last two states (the server's own is drawn there).
   */
  advance(seconds: number, realSeconds: number, alpha: number): void {
    const flying = this.flying;
    for (let i = flying.length - 1; i >= 0; i--) {
      const s = flying[i]!;
      // (The server's own record as the server sent it: what the two are compared by.)
      this.unshow(s);
      if (s.real < 0) {
        this.fly(s, seconds * STAND_IN_PACE);
        s.waited += realSeconds;
        // No word of it: the server never made this throw.
        if (s.waited > STAND_IN_WAIT) this.drop(i);
        continue;
      }
      const own = this.host.world.get(s.real) as ProjectileEntity | undefined;
      // The server's own is gone (it went off) — or is no grenade of this throw (a match begun again dealt the ids anew): so is what stood in for it.
      if (!own || own.kind !== s.e.kind || own.def !== s.e.def) {
        this.ahead.delete(s.real);
        this.drop(i);
        continue;
      }
      // How far ahead of the server's own it is, in seconds of flight — the server's as the picture draws it, between
      // its last two states: it flies the slower for it, and the gap falls away.
      const back = (1 - alpha) * TICK_DT;
      const lead = s.e.age - (own.age - back);
      const dx = s.e.x - (own.x - own.vx * back);
      const dy = s.e.y - (own.y - own.vy * back);
      const dz = s.e.z - (own.z - own.vz * back);
      const apart = Math.hypot(dx, dy, dz);
      // Still ahead on the same arc (no further from it than its lead's flight and a body's width: the server's
      // grenade may have met a body the stand-in knows nothing of): it flies on, slower.
      if (lead > STAND_IN_MET && apart <= lead * Math.hypot(own.vx, own.vy, own.vz) + STAND_IN_ASTRAY) {
        // Slower by a share of its lead: as slow as it flew until now at first (no step in its pace), then faster
        // as the gap closes.
        if (s.close <= 0) s.close = lead / (1 - STAND_IN_PACE);
        this.fly(s, seconds * Math.max(STAND_IN_SLOWEST, 1 - lead / s.close));
        continue;
      }
      // They meet (or have parted): the record is the server's from now, and what is left between the two is eased in.
      const pose = this.ahead.get(s.real)!;
      pose.exact = false;
      pose.ox = dx;
      pose.oy = dy;
      pose.oz = dz;
      if (apart > STAND_IN_APART) this.ahead.delete(s.real);
      this.drop(i);
    }
    // What two that met left between them falls away.
    const k = Math.exp(-realSeconds / STAND_IN_EASE);
    for (const [id, pose] of this.ahead) {
      if (pose.exact) continue;
      pose.ox *= k;
      pose.oy *= k;
      pose.oz *= k;
      if (Math.abs(pose.ox) + Math.abs(pose.oy) + Math.abs(pose.oz) < 1e-3) this.ahead.delete(id);
    }
  }

  /** One stand-in's flight for `dt` s: the bounce motion against the map (sim/projectiles/motions.ts `bounce.fly`, less the bodies, the gates and the events). */
  private fly(s: StandIn, dt: number): void {
    const p = s.e;
    if (dt <= 0 || s.spent) return;
    p.age += dt;
    if (p.resting) return;
    const def = PROJECTILES.get(p.def);
    const body = bounceOf(def);
    contacts.length = 0;
    stepGrenadeBody(this.host.map as unknown as PhysicsMap, p, body, dt, contacts);
    const first = contacts[0];
    if (first && def.trigger === "impact") {
      // It would go off here: the server's will, when it gets here.
      strikePoint(first, p);
      s.spent = true;
      return;
    }
    for (const c of contacts) if (isAudible(c, body.bounce)) p.bounces++;
    if (p.resting) p.spinRate = 0;
    else if (p.vz === 0) p.spinRate = Math.hypot(p.vx, p.vy) / body.radius;
    p.angle = (p.angle + p.spinRate * dt) % TAU;
  }

  /** What is ahead of the world into the replica: a stand-in the server has not answered into its entities, an answered one's flight into the server's own record. */
  show(): void {
    let joined = false;
    for (const s of this.flying) {
      if (s.real < 0) {
        if (s.listed) continue;
        this.host.state.entities.push(s.e);
        s.listed = true;
        joined = true;
        continue;
      }
      if (s.record) continue;
      const own = this.host.world.get(s.real) as ProjectileEntity | undefined;
      if (!own) continue;
      s.record = own;
      const to = own as unknown as Fields;
      const of = s.e as unknown as Fields;
      for (const k of FLIGHT) {
        s.kept[k] = to[k];
        to[k] = of[k];
      }
    }
    if (joined) this.host.world.rebuild();
  }

  /** The replica as the server sent it again: before a state is applied to it. */
  restore(): void {
    let left = false;
    for (const s of this.flying) {
      if (s.listed) left = this.unlisted(s) || left;
      this.unshow(s);
    }
    if (left) this.host.world.rebuild();
  }

  /** The server's own record of `s`'s grenade as the server sent it again (if the stand-in's flight was shown in it). */
  private unshow(s: StandIn): void {
    const own = s.record as unknown as Fields | null;
    if (!own) return;
    for (const k of FLIGHT) own[k] = s.kept[k];
    s.record = null;
  }

  /** Everything ahead of the world is gone (the soldier is another, the match began again). */
  clear(): void {
    this.restore();
    for (let i = this.flying.length - 1; i >= 0; i--) this.drop(i);
    this.ahead.clear();
  }

  /** Stand-in `i` is over: out of the replica, and said so if it was an entity of it. */
  private drop(i: number): void {
    const s = this.flying[i]!;
    this.flying.splice(i, 1);
    if (s.real < 0) this.unlist(s);
  }

  /** `s` is no entity of the replica any more (the server's own has taken its place, or nothing has): `entityEnd`. */
  private unlist(s: StandIn): void {
    if (this.unlisted(s)) this.host.world.rebuild();
    this.say("entityEnd", { entityId: s.e.id, kind: s.e.kind, reason: "stand-in" });
  }

  private unlisted(s: StandIn): boolean {
    if (!s.listed) return false;
    s.listed = false;
    const list = this.host.state.entities;
    const at = list.lastIndexOf(s.e);
    if (at >= 0) list.splice(at, 1);
    return at >= 0;
  }
}
