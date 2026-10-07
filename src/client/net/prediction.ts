/**
 * The player's own soldier, now (docs/plan M8.6): on a link that takes time
 * the world is drawn a little in the past (client/net/playout.ts), but the
 * player's body and hands answer its keys at once. The soldier's own step
 * (sim/predict.ts `predictSoldier`: aim, stance, movement, and its hands —
 * their timers, switching, reloading, firing, throwing) is taken on the
 * client for every command as it is sampled, and put right against every
 * state of the server's as it is shown:
 *
 * - **the copy.** A working copy of the soldier is made from the state shown
 *   — the server's word for the tick it is of — and stepped through every
 *   command sampled for a later tick (`rebase`: the commands the server has
 *   not answered yet, replayed; a tick passed over is stepped as the sim
 *   steps one that brought no command). A new command steps it once more
 *   (`step`). Nothing of the replica is written by any of it: what its hands
 *   would do to the world — a round's blow, a grenade in the air — the
 *   prediction's context keeps to itself (sim/predict.ts).
 * - **what is shown.** The copy's body and hands are written into the
 *   replica's record of the soldier, in place of the server's (`show`:
 *   client/net/prediction-record.ts), so that the camera, the crosshair, the
 *   HUD's rounds and reload, the rig and every system read the predicted
 *   soldier with nothing changed; and taken out again before the next state
 *   is applied (`restore`). Its health, its statuses, its seat are the
 *   server's, as the state shown has them.
 * - **corrections.** When a replay ends elsewhere than the prediction had
 *   it, the difference is kept as an offset that falls away over a few
 *   frames (`ease`: the picture adds it), so a small correction is never
 *   seen; one of `SNAP` or more is no slip of a prediction but a move by
 *   fiat — a respawn, a jump, a seat — and is taken at once. The hands need
 *   no easing: each replay starts from the server's own count and timers, so
 *   a round the server never fired comes back into the magazine with the
 *   next state, and a reload goes on from where the server has it.
 * - **what it says.** The step's own events — a footstep, a shot's flash and
 *   sound, a reload's stages … (client/net/prediction-events.ts) — are kept
 *   the first time a tick is stepped (a replay says nothing twice) and handed
 *   to the replica's listeners at once; the server's own copies of them, a
 *   round trip later, are not heard again (`swallows`).
 * - **what it does not take.** A step that would carry the body through a
 *   portal (`LEAP`) or seat it is undone: those are the server's word.
 * - **in a seat** (a manned gun, a vehicle's crew, the drone's pilot), what it
 *   sits in is predicted with it, on a copy (client/net/prediction-seat.ts):
 *   the gun or the turret turns, its hands fire, the drone flies, at once.
 *   Its body is where its seat puts it — on a vehicle's hull, the hull the
 *   picture draws (`OwnPose.hull`) — and is not corrected.
 *
 * The picture draws the body between its last two predicted ticks, by the
 * command clock's own blend (`own`: client/interpolate.ts).
 */
import { sanitizeCommand, type Command } from "../../sim/command";
import type { SimWhole } from "../../sim/context";
import type { SimEventType } from "../../sim/events";
import { InertContext, predictSoldier } from "../../sim/predict";
import { clonePlain } from "../../sim/snapshot";
import type { Soldier } from "../../sim/state";
import { OwnEvents, type Said } from "./prediction-events";
import { ShownSoldier } from "./prediction-record";
import { SeatCopy } from "./prediction-seat";
import { StandIns, type AheadPose, type StandInHost } from "./prediction-stand-ins";
import type { CrewedEntity } from "../../sim/seats/types";
import { EASE, EASED, HISTORY, LEAP, SNAP } from "./tuning";

export { BODY_EVENTS, type Said } from "./prediction-events";
export { BODY } from "./prediction-record";

/** The most commands kept (`HISTORY` behind the state shown, and as many ahead of it as a clock may run). */
const KEPT = HISTORY * 3;

/** The player's own soldier as the picture draws it (client/interpolate.ts `Interpolator.own`). */
export interface OwnPose {
  /** The soldier. */
  id: number;
  /** It is predicted: the state's record holds its newest predicted tick, and `x`..`angle` the tick before. False: the state's own, drawn as any other body. */
  predicted: boolean;
  /** Where it was a predicted tick ago (`z`: how far down, as the interpolator's). */
  x: number;
  y: number;
  z: number;
  angle: number;
  /** How far the picture stands between that tick and the newest, 0..1. */
  alpha: number;
  /** What is left of the corrections being eased in (m): added to where it is drawn. */
  ox: number;
  oy: number;
  // appended (the player's seat, predicted: client/net/prediction-seat.ts)
  /** The hull its body rides (a vehicle's, an emplacement's: -1 none), and where its record stands: the body is drawn with the hull as the picture draws it. */
  hull: number;
  hullX: number;
  hullY: number;
}

export class Prediction {
  private readonly ctx: InertContext;
  /** The commands sampled of late, by the tick each is for (a tick with none was passed over). */
  private readonly history = new Map<number, Command>();
  /** The working copy: the server's soldier at `base`, stepped through the commands up to `at`. Null: nothing to predict (no soldier, down, seated). */
  private copy: Soldier | null = null;
  /** The replica's own record of the soldier (as of the last state shown), and what of the copy it shows. */
  private record: Soldier | null = null;
  private readonly shown = new ShownSoldier();
  /** The server tick and the sim tick of the state the copy was made from, and the tick it stands at. */
  private base = 0;
  private baseTick = 0;
  private at = 0;
  /** What the picture draws (see `OwnPose`); `id` −1: no soldier. */
  readonly own: OwnPose = { id: -1, predicted: false, x: 0, y: 0, z: 0, angle: 0, alpha: 1, ox: 0, oy: 0, hull: -1, hullX: 0, hullY: 0 };
  /** States the prediction was put right against, those that found it exact, and the size of the last correction (m). */
  rebased = 0;
  exact = 0;
  last = 0;
  /** Commands replayed at the last state. */
  replayed = 0;
  /** Told each correction's size as it is found (tests, a measuring tool). */
  onCorrection: ((metres: number) => void) | null = null;
  /** What the copy says of itself, and what of the server's it answers (client/net/prediction-events.ts). */
  private readonly events = new OwnEvents();
  /** What its hands threw, flying ahead of the world until the server's own is shown (client/net/prediction-stand-ins.ts). */
  private readonly standIns: StandIns;
  /** The sim's tick of the step being taken (what a stand-in says of itself is of that tick). */
  private simNow = 0;
  /** What it sits in, predicted with it (client/net/prediction-seat.ts), and what the picture draws ahead of the world with it. */
  private readonly seat = new SeatCopy();
  private readonly aheadAll = new Map<number, AheadPose>();

  /**
   * `replica`: the client's never-stepped sim (the driver's own: client/replica-driver.ts), read — and written in two
   * places: the record of the player's soldier, and what its hands threw (`show`). Taken whole, as the sim's own step
   * takes it: what a server cut out of it for its player is there at rest.
   */
  constructor(private readonly replica: SimWhole & StandInHost) {
    this.ctx = new InertContext(replica);
    this.standIns = new StandIns(replica, (type, payload) => this.events.tell(type, payload, this.simNow));
    this.events.onThrown = (thing, real) => this.standIns.link(thing, real);
  }

  /** The working copy (tests: the predicted soldier at tick `tick`); null: nothing is predicted. */
  get body(): Readonly<Soldier> | null {
    return this.copy;
  }

  /** The tick the prediction stands at. */
  get tick(): number {
    return this.at;
  }

  /** Commands kept for replays (tests: it stays small, whatever becomes of the soldier). */
  get remembered(): number {
    return this.history.size;
  }

  /** What the copy's newest steps said of itself, not handed out yet: whoever keeps the timeline hands them to the replica's listeners and empties this. */
  get said(): Said[] {
    return this.events.said;
  }

  /** How the picture draws what is ahead of the world — what the player's hands threw, and what of its seat it drives — by the interpolator's key (client/interpolate.ts `Interpolator.ahead`). */
  get ahead(): ReadonlyMap<number, AheadPose> {
    if (!this.seat.drawing) return this.standIns.ahead;
    const all = this.aheadAll;
    all.clear();
    for (const [key, pose] of this.standIns.ahead) all.set(key, pose);
    this.seat.poses(all);
    return all;
  }


  /** What stands in for the entity with this id, if anything does (tests: where its flight is). */
  standIn(id: number): ReturnType<StandIns["at"]> {
    return this.standIns.at(id);
  }

  /**
   * The replica shows a new state — of the server's tick `step` — with the soldier's record as the server has it
   * (`restore` first): the copy is made afresh from it and stepped through every command sampled for a later tick, up
   * to `upTo` (the last tick sampled). `ack`: the last tick whose commands the server took; `pending`: of the ticks up
   * to `step`, how many the server has not run the soldier's commands for yet (they came late, and it waits for
   * them: server/command-buffer.ts) — the state's soldier is as of the tick before them, and they are replayed too.
   */
  rebase(id: number, step: number, ack: number, upTo: number, pending = 0): void {
    const s = this.replica.state.soldiers.find((o) => o.id === id) ?? null;
    const own = this.own;
    // (Another soldier than the one predicted until now — a body taken over — starts afresh: nothing of the old one's is carried over.)
    const was = this.copy !== null && this.copy.id === id ? this.copy : null;
    const wasX = was ? was.x : 0;
    const wasY = was ? was.y : 0;
    if (this.copy !== null && !was) own.ox = own.oy = 0;
    own.id = s ? id : -1;
    this.record = s;
    // Seated: what it sits in is predicted with it, when the replica has it (client/net/prediction-seat.ts).
    const seat = s && s.alive && s.seat >= 0 ? this.seat.take(this.replica.world, s) : null;
    if (!seat) this.seat.drop();
    own.hull = seat && this.seat.rides ? seat.id : -1;
    if (seat) {
      own.hullX = seat.x;
      own.hullY = seat.y;
    }
    if (!s || !s.alive || (s.seat >= 0 && !seat)) {
      // Nothing to predict: the body is the state's own. What the picture had is eased toward it, if it was near.
      if (was && s) this.correct(wasX - s.x, wasY - s.y, false);
      this.copy = null;
      this.events.seat = -1;
      own.predicted = false;
      this.at = Math.max(step, upTo);
      return;
    }
    // From here on its own events are said here: those of the ticks sampled from now (the ones before are the server's).
    if (!was) this.events.begin(Math.max(step, upTo));
    const copy = clonePlain(s);
    // The last of the soldier's ticks the server has run (its commands or none): the copy is of it.
    const ran = step - Math.max(0, Math.min(pending, HISTORY));
    // A state a server cut for its player holds no last command (it is the server's own): the one it took last is here.
    if (copy.lastCommand == null && ack > 0 && ran - ack <= this.ctx.state.rules.commandHold) {
      const taken = this.history.get(ack);
      if (taken) {
        copy.lastCommand = sanitizeCommand(taken);
        copy.missed = ran - ack;
      }
    }
    this.copy = copy;
    this.base = step;
    this.baseTick = this.replica.state.tick;
    this.ctx.refresh(copy, seat ?? undefined);
    this.events.seat = seat ? seat.id : -1;
    this.at = ran;
    this.before(copy);
    this.steps(copy, upTo);
    this.replayed = Math.max(0, upTo - ran);
    own.predicted = true;
    // Seated, its body is where its seat puts it: nothing to put right.
    if (seat) own.ox = own.oy = 0;
    else if (was) this.correct(wasX - copy.x, wasY - copy.y, true);
    // It was not predicted until now (it joined, stood up, left a seat): from where the state has it, eased.
    else this.correct(s.x - copy.x, s.y - copy.y, false);
    // (Kept in the order they were sampled: the oldest first.)
    for (const tick of this.history.keys()) {
      if (tick >= step - HISTORY) break;
      this.history.delete(tick);
    }
  }

  /** The command sampled for tick `tick` (null: none for this soldier): kept for replays, and the copy takes its step — after one for each tick passed over since the last. */
  step(tick: number, command: Command | null): void {
    if (command) this.history.set(tick, command);
    // (No more are kept than a replay could ask for — also while nothing is predicted: down, or in a seat.)
    for (const old of this.history.keys()) {
      if (this.history.size <= KEPT) break;
      this.history.delete(old);
    }
    const copy = this.copy;
    if (!copy) {
      this.at = tick;
      return;
    }
    this.steps(copy, tick);
  }

  /** The copy's ticks up to `upTo`. (Nothing else moves between them: the world's index is brought up to date once, not at every question a step asks of it.) */
  private steps(copy: Soldier, upTo: number): void {
    if (upTo <= this.at) return;
    const world = this.ctx.world;
    world.beginStep();
    try {
      for (let tick = this.at + 1; tick <= upTo; tick++) this.one(copy, tick);
    } finally {
      world.endStep();
    }
  }

  /** One tick of the copy: its pose before it is what the picture blends from. */
  private one(copy: Soldier, tick: number): void {
    this.before(copy);
    const { x, y, vx, vy, aim, seat, seatIndex, putAway, hand } = copy;
    const simTick = this.baseTick + (tick - this.base);
    const events = this.events;
    const fresh = events.fresh(tick);
    // (The server's count of its rounds is not a client's to know: a tracer's turn and a round's scatter come by this one.)
    if (fresh) copy.shotCount = events.shots;
    // (Seated: less what would take it out of its seat — the server's word, as taking one is.)
    const command = this.history.get(tick) ?? null;
    predictSoldier(this.ctx, copy.id, seat >= 0 ? this.seat.kept(command, copy) : command, simTick, true);
    // What it said of itself, and what it threw, the first time this tick is stepped (a replay says nothing twice).
    const heard = this.ctx.events;
    const made = this.ctx.spawned;
    if (fresh) {
      events.shots = copy.shotCount;
      this.simNow = simTick;
      for (const e of made) {
        // A thrown thing flies as a stand-in from now, and the throw names it.
        const id = this.standIns.add(e);
        if (id < 0) continue;
        for (const said of heard) if (said.type === "throw" && said.grenadeId === e.id) said.grenadeId = id;
      }
      events.say(copy.id, tick, simTick, heard);
    }
    heard.length = 0;
    made.length = 0;
    // Carried further than a step goes (a portal took it): not the prediction's to show — it waits where it stood for the server's word.
    const dx = copy.x - x;
    const dy = copy.y - y;
    if (dx * dx + dy * dy > LEAP * LEAP) Object.assign(copy, { x, y, vx, vy, aim });
    // Seated by what its hands did (E on a gun): the server's word too — its hands stay its own until then.
    if (copy.seat !== seat) Object.assign(copy, { seat, seatIndex, putAway, hand });
    this.at = tick;
  }

  private before(copy: Soldier): void {
    const own = this.own;
    own.x = copy.x;
    own.y = copy.y;
    own.z = copy.crouch;
    own.angle = copy.aim;
    this.seat.before();
  }

  /** The body is now (dx, dy) from where the picture had it: eased in, or — `SNAP` or more — taken at once. `counted`: it is a prediction put right. */
  private correct(dx: number, dy: number, counted: boolean): void {
    const own = this.own;
    const size = Math.hypot(dx, dy);
    if (counted) {
      this.rebased++;
      this.last = size;
      if (size === 0) this.exact++;
      this.onCorrection?.(size);
    }
    if (size === 0) return;
    own.ox += dx;
    own.oy += dy;
    if (size >= SNAP || Math.hypot(own.ox, own.oy) >= SNAP) {
      own.ox = own.oy = 0;
      // (No glide either: it is there, as after any jump.)
      if (this.copy) this.before(this.copy);
    }
  }

  /**
   * Is the server's event `type` of its tick `step`, with these fields, one the prediction has said already — the
   * predicted soldier's own, heard as its picture made it — and so not to be heard again (client/net/prediction-events.ts)?
   */
  swallows(type: SimEventType, fields: Readonly<Record<string, unknown>>, step: number): boolean {
    return this.own.id >= 0 && this.events.swallows(this.own.id, type, fields, step);
  }

  /** The copy's body and hands into the replica's record, in place of the server's (which are kept for `restore`) — and what its hands threw into the replica's world. */
  show(): void {
    if (this.copy && this.record) {
      this.shown.show(this.copy, this.record);
      const seat = this.seat.copy;
      if (seat) this.seat.show(this.replica.world.get(seat.id) as CrewedEntity | undefined);
    }
    this.standIns.show();
  }

  /** The replica as the server sent it again: before a state is applied to it. */
  restore(): void {
    this.shown.restore();
    this.seat.restore();
    this.standIns.restore();
  }

  /** `seconds` of the match pass (`realSeconds` of the clock): what its hands threw flies on; `alpha`: how far the picture stands between the last two states. */
  fly(seconds: number, realSeconds: number, alpha: number): void {
    this.standIns.advance(seconds, realSeconds, alpha);
  }

  /** `dt` real seconds pass: what is left of the corrections falls away; `alpha`: the command clock's blend. */
  ease(dt: number, alpha: number): void {
    const own = this.own;
    own.alpha = alpha;
    this.seat.alpha = alpha;
    if (own.ox === 0 && own.oy === 0) return;
    const k = Math.exp(-dt / EASE);
    own.ox *= k;
    own.oy *= k;
    if (Math.abs(own.ox) < EASED && Math.abs(own.oy) < EASED) own.ox = own.oy = 0;
  }
}
