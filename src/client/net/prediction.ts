/**
 * The player's own soldier, now (docs/plan M8.6): on a link that takes time
 * the world is drawn a little in the past (client/net/playout.ts), but the
 * player's body answers its keys at once. The soldier's own step
 * (sim/predict.ts `predictSoldier`: aim, stance, movement) is taken on the
 * client for every command as it is sampled, and put right against every
 * state of the server's as it is shown:
 *
 * - **the copy.** A working copy of the soldier is made from the state shown
 *   — the server's word for the tick it is of — and stepped through every
 *   command sampled for a later tick (`rebase`: the commands the server has
 *   not answered yet, replayed; a tick passed over is stepped as the sim
 *   steps one that brought no command). A new command steps it once more
 *   (`step`). Nothing of the replica is written by any of it.
 * - **what is shown.** The copy's body — where it is, how it moves, where it
 *   aims, how low it is, its stride, its torch (`BODY`) — is written into the
 *   replica's record of the soldier, in place of the server's (`show`), so
 *   that the camera, the crosshair, the fog's eye, the rig and every system
 *   read the predicted body with nothing changed; and taken out again before
 *   the next state is applied (`restore`: a state is a patch against what
 *   the server sent). Everything else of the soldier — its health, its
 *   hands, what it carries — is the server's, as the state shown has it.
 * - **corrections.** When a replay ends elsewhere than the prediction had
 *   it, the difference is kept as an offset that falls away over a few
 *   frames (`ease`: the picture adds it), so a small correction is never
 *   seen; one of `SNAP` or more is no slip of a prediction but a move by
 *   fiat — a respawn, a jump, a seat — and is taken at once.
 *
 * - **what the body says.** The step's own events — a footstep, a change of
 *   stance, the torch's click (`BODY_EVENTS`) — are kept the first time a
 *   tick is stepped (`said`: a replay says nothing twice) and handed to the
 *   replica's listeners at once, so the feet are heard as they land; the
 *   server's own copies of them, a round trip later, are not heard again
 *   (`says`: client/replica-driver.ts). Every other event of the soldier is
 *   the server's.
 *
 * The picture draws the body between its last two predicted ticks, by the
 * command clock's own blend (`own`: client/interpolate.ts).
 */
import { sanitizeCommand, type Command } from "../../sim/command";
import type { SimWhole } from "../../sim/context";
import type { SimEventMap, SimEventType } from "../../sim/events";
import { InertContext, predictSoldier } from "../../sim/predict";
import { clonePlain } from "../../sim/snapshot";
import type { Soldier } from "../../sim/state";
import { EASE, EASED, HISTORY, LEAP, SNAP } from "./tuning";

/** The fields of a soldier its own step writes without its hands (tests/sim-predict.test.ts `BODY`), less the buttons: what is shown of a prediction. */
export const BODY = ["x", "y", "vx", "vy", "aim", "aimDist", "aimZ", "crouch", "walking", "stride", "foot", "flashlight"] as const;

/** The events a soldier's own step says of its body, without its hands (sim/soldier-step.ts, sim/stance.ts): what a prediction lets be heard at once. */
export const BODY_EVENTS: ReadonlySet<SimEventType> = new Set<SimEventType>(["step", "stance", "flashlight"]);

/** The most commands kept (`HISTORY` behind the state shown, and as many ahead of it as a clock may run). */
const KEPT = HISTORY * 3;

/** An event of a predicted step, as it is handed to the replica's listeners: its fields, and the sim's tick it is of. */
export interface Said {
  readonly type: SimEventType;
  readonly payload: SimEventMap[SimEventType];
  readonly tick: number;
}

type Body = { -readonly [K in (typeof BODY)[number]]: Soldier[K] };
type BodyRecord = Record<(typeof BODY)[number], unknown>;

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
}

export class Prediction {
  private readonly ctx: InertContext;
  /** The commands sampled of late, by the tick each is for (a tick with none was passed over). */
  private readonly history = new Map<number, Command>();
  /** The working copy: the server's soldier at `base`, stepped through the commands up to `at`. Null: nothing to predict (no soldier, down, seated). */
  private copy: Soldier | null = null;
  /** The record the copy's body is shown in (the replica's own), and the server's values of it while it is. */
  private record: Soldier | null = null;
  private readonly kept = {} as Body;
  private shown = false;
  /** The server tick and the sim tick of the state the copy was made from, and the tick it stands at. */
  private base = 0;
  private baseTick = 0;
  private at = 0;
  /** What the picture draws (see `OwnPose`); `id` −1: no soldier. */
  readonly own: OwnPose = { id: -1, predicted: false, x: 0, y: 0, z: 0, angle: 0, alpha: 1, ox: 0, oy: 0 };
  /** States the prediction was put right against, those that found it exact, and the size of the last correction (m). */
  rebased = 0;
  exact = 0;
  last = 0;
  /** Commands replayed at the last state. */
  replayed = 0;
  /** Told each correction's size as it is found (tests, a measuring tool). */
  onCorrection: ((metres: number) => void) | null = null;
  /** What the copy's newest steps said of its body, not handed out yet (`BODY_EVENTS`): whoever keeps the timeline hands them to the replica's listeners and empties this. */
  readonly said: Said[] = [];
  /** The ticks whose own events were, or will be, said here and not by the server: after `saidFrom`, up to `saidTo`. */
  private saidFrom = Number.POSITIVE_INFINITY;
  private saidTo = 0;

  /**
   * `replica`: the client's never-stepped sim (the driver's own: client/replica-driver.ts), read — and written in one
   * place, the body of the player's soldier (`show`). Taken whole, as the sim's own step takes it: what a server cut
   * out of it for its player is there at rest.
   */
  constructor(private readonly replica: SimWhole) {
    this.ctx = new InertContext(replica);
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

  /**
   * The replica shows a new state — of the server's tick `step` — with the soldier's record as the server has it
   * (`restore` first): the copy is made afresh from it and stepped through every command sampled for a later tick, up
   * to `upTo` (the last tick sampled). `ack`: the last tick whose commands the server took.
   */
  rebase(id: number, step: number, ack: number, upTo: number): void {
    const s = this.replica.state.soldiers.find((o) => o.id === id) ?? null;
    const own = this.own;
    // (Another soldier than the one predicted until now — a body taken over — starts afresh: nothing of the old one's is carried over.)
    const was = this.copy !== null && this.copy.id === id ? this.copy : null;
    const wasX = was ? was.x : 0;
    const wasY = was ? was.y : 0;
    if (this.copy !== null && !was) own.ox = own.oy = 0;
    own.id = s ? id : -1;
    this.record = s;
    if (!s || !s.alive || s.seat >= 0) {
      // Nothing to predict: the body is the state's own. What the picture had is eased toward it, if it was near.
      if (was && s) this.correct(wasX - s.x, wasY - s.y, false);
      this.copy = null;
      own.predicted = false;
      this.at = Math.max(step, upTo);
      return;
    }
    // From here on its body's events are said here: those of the ticks sampled from now (the ones before are the server's).
    if (!was) this.saidFrom = this.saidTo = Math.max(step, upTo);
    const copy = clonePlain(s);
    // A state a server cut for its player holds no last command (it is the server's own): the one it took last is here.
    if (copy.lastCommand == null && ack > 0 && step - ack <= this.ctx.state.rules.commandHold) {
      const taken = this.history.get(ack);
      if (taken) {
        copy.lastCommand = sanitizeCommand(taken);
        copy.missed = step - ack;
      }
    }
    this.copy = copy;
    this.base = step;
    this.baseTick = this.replica.state.tick;
    this.ctx.refresh(copy);
    this.at = step;
    this.before(copy);
    this.steps(copy, upTo);
    this.replayed = Math.max(0, upTo - step);
    own.predicted = true;
    if (was) this.correct(wasX - copy.x, wasY - copy.y, true);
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
    const { x, y, vx, vy, aim } = copy;
    const simTick = this.baseTick + (tick - this.base);
    predictSoldier(this.ctx, copy.id, this.history.get(tick) ?? null, simTick);
    // What it said of its body, the first time this tick is stepped (a replay says nothing twice).
    const events = this.ctx.events;
    if (tick > this.saidTo) {
      this.saidTo = tick;
      for (const e of events) {
        if (!BODY_EVENTS.has(e.type)) continue;
        const { type, ...payload } = e;
        this.said.push({ type, payload: payload as SimEventMap[SimEventType], tick: simTick });
      }
    }
    events.length = 0;
    // Carried further than a step goes (a portal took it): not the prediction's to show — it waits where it stood for the server's word.
    const dx = copy.x - x;
    const dy = copy.y - y;
    if (dx * dx + dy * dy > LEAP * LEAP) Object.assign(copy, { x, y, vx, vy, aim });
    this.at = tick;
  }

  private before(copy: Soldier): void {
    const own = this.own;
    own.x = copy.x;
    own.y = copy.y;
    own.z = copy.crouch;
    own.angle = copy.aim;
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
   * Are soldier `id`'s own events of the server's tick `step` said here (`BODY_EVENTS`: the server's copies of them are
   * then not heard again)? Those of the ticks stepped since the prediction began — whether or not the server's soldier
   * did the same then: what the player hears of its own feet is what its picture shows.
   */
  says(id: number, step: number): boolean {
    return id === this.own.id && step > this.saidFrom && step <= this.saidTo;
  }

  /** The copy's body into the replica's record, in place of the server's (which is kept for `restore`). */
  show(): void {
    const copy = this.copy;
    const record = this.record as BodyRecord | null;
    if (!copy || !record) return;
    if (!this.shown) for (const k of BODY) (this.kept as BodyRecord)[k] = record[k];
    for (const k of BODY) record[k] = copy[k];
    this.shown = true;
  }

  /** The record as the server sent it again: before a state is applied to the replica. */
  restore(): void {
    if (!this.shown) return;
    this.shown = false;
    const record = this.record as BodyRecord | null;
    if (record) for (const k of BODY) record[k] = this.kept[k];
  }

  /** `dt` real seconds pass: what is left of the corrections falls away; `alpha`: the command clock's blend. */
  ease(dt: number, alpha: number): void {
    const own = this.own;
    own.alpha = alpha;
    if (own.ox === 0 && own.oy === 0) return;
    const k = Math.exp(-dt / EASE);
    own.ox *= k;
    own.oy *= k;
    if (Math.abs(own.ox) < EASED && Math.abs(own.oy) < EASED) own.ox = own.oy = 0;
  }
}
