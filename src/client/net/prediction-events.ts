/**
 * What a predicted soldier says of itself, at once (client/net/prediction.ts): the events of its own step that are
 * about its own body and hands are handed to the replica's listeners as its picture makes them — the footstep as
 * the foot lands, the muzzle's flash, the gun's sound, the casing and the kick on the frame of the click — and the
 * server's own copies of them, a round trip later, are not heard again.
 *
 * Which events (`OWN`): what the step says of the soldier's body (`BODY_EVENTS`: a footstep, its stance, its
 * torch) and of its hands — a shot and its rounds' lines (a tracer for show: the spread's dice are the server's,
 * so where a round really went is the server's word — its `impact`, its `hit`), a dry click, a reload's stages, a
 * switch, a pin and a throw, a swing, the scope, a charge, a channel, a toggle, a use. Never what its step does to
 * the world or to another body — an impact, a hit, a whizz, a blast, what it deployed or dropped: those are the
 * server's, late, as they always were.
 *
 * Telling the server's copy from an event the prediction never said (`OwnEvents.swallows`):
 * - **the body's**: every one of a tick the prediction stepped is the prediction's to say, whatever the server's
 *   soldier did then — what the player hears of its own feet is what its picture shows;
 * - **the hands'**: one of the server's is swallowed when the prediction said one of the same kind (`key`: a
 *   reload's stage, a switch's item …) within a few ticks of it — the oldest not yet answered; so a shot the server
 *   never made simply passes (nothing answers it), and one the client never predicted — the server fired a held
 *   command — is shown from the server's word;
 * - **a round's line** goes with its shot: swallowed when the shot of its tick was.
 */
import type { SimEvent, SimEventMap, SimEventType } from "../../sim/events";

/**
 * The number within its tick (`EventStamp.seq`) of an event the client's own prediction said. No event of a server's
 * has it: a server counts its own from 0, and what its filter adds ahead of them — a thing come into the client's
 * share — from −1 down (sim/interest/events-for.ts).
 */
export const PREDICTED = -0x80000000;

/** An event of a predicted step, as it is handed to the replica's listeners: its fields, and the sim's tick it is of. */
export interface Said {
  readonly type: SimEventType;
  readonly payload: SimEventMap[SimEventType];
  readonly tick: number;
}

/** The events a soldier's own step says of its body, without its hands (sim/soldier-step.ts, sim/stance.ts). */
export const BODY_EVENTS: ReadonlySet<SimEventType> = new Set<SimEventType>(["step", "stance", "flashlight"]);

type Fields = Readonly<Record<string, unknown>>;

/** How one of the hands' events is told from the server's copy of it: within how many ticks, and what must be the same. */
interface Pairing {
  /** The server's may be this many ticks after the prediction's, or this many before. */
  readonly after: number;
  readonly before: number;
  /** What tells two of the kind apart (a reload's stage, a switch's item): the same in both. */
  readonly key?: (e: Fields) => string;
}

/** A rapid event: a round every few ticks. */
const QUICK = { after: 6, before: 2 } as const;
/** One that comes once in a while: a quarter of a second either way. */
const SLOW = { after: 16, before: 16 } as const;
const text = (v: unknown): string => String(v);

/** The events a soldier's own step says of its hands, and how the server's copy of each is known (see the header). */
export const HANDS_EVENTS: ReadonlyMap<SimEventType, Pairing> = new Map<SimEventType, Pairing>([
  ["shot", { ...QUICK, key: (e) => text(e.weapon) }],
  ["dryfire", { ...QUICK, key: (e) => text(e.weapon) }],
  ["melee", { ...QUICK, key: (e) => `${text(e.item)}:${text(e.heavy)}:${text(e.pulse)}` }],
  ["reload", { ...SLOW, key: (e) => `${text(e.weapon)}:${text(e.stage)}` }],
  ["switch", { ...SLOW, key: (e) => text(e.to) }],
  ["pin", { ...SLOW, key: (e) => text(e.kind) }],
  ["throw", { ...SLOW, key: (e) => text(e.kind) }],
  ["scope", { ...SLOW, key: (e) => text(e.level) }],
  ["charge", { ...SLOW, key: (e) => `${text(e.item)}:${text(e.stage)}` }],
  ["busy", { ...SLOW, key: (e) => `${text(e.what)}:${text(e.item)}:${text(e.state)}` }],
  ["toggle", { ...SLOW, key: (e) => `${text(e.item)}:${text(e.what)}:${text(e.mode)}:${text(e.on)}` }],
  ["use", { ...SLOW, key: (e) => text(e.item) }],
  ["overheat", { ...SLOW, key: (e) => `${text(e.item)}:${text(e.locked)}` }],
  // (appended) An en-bloc clip thrown out: its ping on the frame of the last shot, or of the reload's start.
  ["clip", { ...SLOW, key: (e) => `${text(e.weapon)}:${text(e.rounds)}` }],
]);

/**
 * What a soldier's own step may say that is never a prediction's to say: what its hands do to the world or to
 * another body, and what only the server can know came of it. Heard from the server's word, late, as ever. (With
 * the lists above this is every event a predicted step emits: tests/sim-predict.test.ts holds a new one to a
 * decision.)
 */
export const SERVERS_WORD: ReadonlySet<SimEventType> = new Set<SimEventType>([
  "impact",
  "hit",
  "whizz",
  "area",
  "backblast",
  "beam",
  "stream",
  "pulse",
  "gust",
  "scream",
  "push",
  "block",
  "reflect",
  "leech",
  "raise",
  "detonate",
  "deploy",
  "deployRefused",
  "callRefused",
  "drone",
  "drop",
  "field",
  "launch",
  "noise",
  "seat",
  "arc",
  "heist",
  // (appended) A status that ended on the soldier — faded, or gone with its death: what was dosed on it is the server's.
  "statusEnd",
]);

/** What goes with a shot of its tick: its rounds' lines. */
const WITH_SHOT: ReadonlySet<SimEventType> = new Set<SimEventType>(["bullet"]);

/** Every event a prediction says at once. */
export const saidAtOnce = (type: SimEventType): boolean => BODY_EVENTS.has(type) || HANDS_EVENTS.has(type) || WITH_SHOT.has(type);

/** Events of the hands that are remembered until the server answers them (or never does). */
const REMEMBERED = 64;

interface Told {
  type: SimEventType;
  key: string;
  tick: number;
  answered: boolean;
  /** What a throw put into the world, as the prediction names it (its stand-in's id: client/net/prediction-stand-ins.ts; -1: nothing). */
  thing: number;
}

export class OwnEvents {
  /** What the newest steps said, not handed out yet: whoever keeps the timeline hands them on and empties this. */
  readonly said: Said[] = [];
  /** The ticks whose own events were, or will be, said here: after `from`, up to `to` (the server's ticks). */
  private from = Number.POSITIVE_INFINITY;
  private to = 0;
  /** The hands' events said, oldest first, until the server's copies have answered them. */
  private readonly told: Told[] = [];
  /** The last shot of the server's that was asked about: its tick, and whether it was swallowed (its rounds' lines follow it). */
  private shotAt = -1;
  private shotSwallowed = false;
  /** Rounds the prediction has fired: the server's own counter is not a client's to know, and a tracer's turn comes by this one. */
  shots = 0;
  /** Told when the server's `throw` answers one of the prediction's: the thing the prediction named, and the server's own (its entity's id). */
  onThrown: ((thing: number, real: number) => void) | null = null;
  /** What the soldier sits in, predicted with it (-1: nothing): the hands' events of its mounts are its own too (a manned gun's shot). */
  seat = -1;

  /** Are an event's fields soldier `id`'s own hands' or body's — not a gun's that fires by itself, nor one of a mount it does not sit at? */
  private own(id: number, fields: Fields): boolean {
    return fields.soldierId === id && (fields.mountId === undefined || (this.seat >= 0 && fields.mountId === this.seat));
  }

  /** The prediction begins (or begins again, for another soldier) at the server's tick `tick`: what was said before is the server's. */
  begin(tick: number): void {
    this.from = this.to = tick;
    this.told.length = 0;
    this.shotAt = -1;
  }

  /** Is the server's tick `tick` one whose events have not been said yet (a step taken for the first time, not a replay)? */
  fresh(tick: number): boolean {
    return tick > this.to;
  }

  /**
   * Soldier `id`'s step of the server's tick `tick` (the sim's `simTick`) said `events`: its own are kept to be heard
   * at once. Called for a tick stepped the first time only (`fresh`).
   */
  say(id: number, tick: number, simTick: number, events: readonly SimEvent[]): void {
    this.to = tick;
    for (const e of events) {
      const fields = e as unknown as Fields;
      if (!saidAtOnce(e.type) || !this.own(id, fields)) continue;
      const { type, ...payload } = e;
      this.said.push({ type, payload: payload as SimEventMap[SimEventType], tick: simTick });
      const pairing = HANDS_EVENTS.get(type);
      if (!pairing) continue;
      this.told.push({ type, key: pairing.key?.(fields) ?? "", tick, answered: false, thing: type === "throw" ? (fields.grenadeId as number) : -1 });
      if (this.told.length > REMEMBERED) this.told.shift();
    }
  }

  /**
   * Is the server's event `type` of its tick `tick` — soldier `id`'s own, with these fields — one the prediction has
   * said already, and so not to be heard again? (`id`: the soldier predicted.)
   */
  swallows(id: number, type: SimEventType, fields: Fields, tick: number): boolean {
    if (!this.own(id, fields)) return false;
    if (BODY_EVENTS.has(type)) return tick > this.from && tick <= this.to;
    if (WITH_SHOT.has(type)) return this.shotAt === tick && this.shotSwallowed;
    const pairing = HANDS_EVENTS.get(type);
    if (!pairing) return false;
    const answered = this.answer(type, pairing, pairing.key?.(fields) ?? "", tick);
    if (type === "shot") {
      this.shotAt = tick;
      this.shotSwallowed = answered !== null;
    }
    if (answered && answered.thing >= 0 && typeof fields.grenadeId === "number") this.onThrown?.(answered.thing, fields.grenadeId);
    return answered !== null;
  }

  /** The oldest event of this kind the prediction said within reach of the server's tick `tick`, not answered yet: answered now. */
  private answer(type: SimEventType, pairing: Pairing, key: string, tick: number): Told | null {
    for (const t of this.told) {
      if (t.answered || t.type !== type || t.key !== key) continue;
      // (The server's came `tick − t.tick` ticks after the prediction's.)
      if (tick - t.tick > pairing.after || t.tick - tick > pairing.before) continue;
      t.answered = true;
      return t;
    }
    return null;
  }

  /** Something the prediction itself has to say to the replica's listeners (a stand-in come or gone): of the sim's tick `simTick`. */
  tell(type: SimEventType, payload: SimEventMap[SimEventType], simTick: number): void {
    this.said.push({ type, payload, tick: simTick });
  }
}
