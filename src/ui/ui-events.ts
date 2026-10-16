/**
 * What the HUD remembers from the sim's events (pure, no DOM; tested): the
 * kill feed, the local player's hit markers and damage numbers, sound pings
 * (things heard but not seen) and the bullet rays of the debug view. The
 * views read these lists every frame; `update(dt, time)` ages them.
 *
 * A hit is shown when its tracer arrives (client/tracer.ts), as the target's
 * flinch and blood are: the hit marker, the damage number and the kill-feed
 * row wait for it (the counters count the sim's events at once), and so do
 * the health, armour and life the views print (`vitals`: the HUD's, a name
 * tag's bar, the radar's blips).
 *
 * Behind a server (docs/plan principle 6: a client is sent what its player may
 * know — sim/interest/) the same lists are kept from what arrives instead: a
 * `kill` is a death out of sight (its row, at once: no tracer was seen); a
 * `sound` whose maker is nobody (`by` −1) and a `heard` blast or noise ring as
 * the shot, the step, the blast or the noise would have — unseen by the
 * server's word, so the eye is not asked again; and who is who is read off the
 * state's roster (sim/interest/roster.ts), which holds everyone's name and
 * team whether or not their body is in the state.
 *
 * On a server elsewhere (docs/plan M8a) the roster also says who came and who
 * went: a player's row that is new, or gone, is a line of the feed — "Ada
 * joined", "Ada left" (`Listener.joins`; a match of the page's own has no such
 * line: its roster is the player's to change).
 */
import { silencedShot } from "../sim/bot-senses";
import { statusMod } from "../sim/damage/status";
import { DUMMY } from "../sim/dummies";
import type { SimEventMap, SimEventType } from "../sim/events";
import { rosterRow } from "../sim/interest/roster";
import { hearsAt, SOUNDS, type Sound, type SoundDef } from "../sim/perception/hearing";
import { pingSeenBy } from "../sim/pings";
import { soundKind, soundRow } from "../sim/sounds";
import { ownSoldier, type SimView } from "../sim/view";
import { eyeHeight } from "../sim/stance";
import { EYE_HEIGHT, type TeamId } from "../sim/types";
import { ShownVitals } from "../client/shown-vitals";
import { TracerClock } from "../client/tracer";

export interface FeedEntry {
  killer: string;
  /** The killer's and the victim's teams (−1: none — a dummy, gone): the row shows their looks' colours. */
  killerTeam: TeamId | -1;
  victim: string;
  victimTeam: TeamId | -1;
  /** Who helped the killer (sim/assists.ts; "": nobody), its team, and whether its flash did (a small flash icon). */
  assister: string;
  assisterTeam: TeamId | -1;
  flashAssist: boolean;
  /** What killed (an item, "world"): the row shows its look's icon. */
  source: string;
  /** The local player killed or died. */
  local: boolean;
  /** The killer is the victim (own grenade). */
  self: boolean;
  age: number;
  // appended (M8a: who came into a server's match, and who went)
  /** No kill: `victim` is a player who came into the match, or went from it. Absent: a kill. */
  note?: "joined" | "left";
  // appended (M9: the server's console — its `say`)
  /** No kill: the server spoke to everyone (`victim` is its name), and this is what it said. Absent: a kill. */
  said?: string;
}

export interface DamageNumber {
  targetId: number;
  x: number;
  y: number;
  amount: number;
  kill: boolean;
  age: number;
  /** A round of it struck the body's centre (the hit event's zone "centre": ×1.25): the number shows it. */
  solid: boolean;
}

/** (`noise`, appended: a noise something made — a door, a switch, a noise maker: sim/noise.ts.) */
export type PingKind = "shot" | "blast" | "step" | "noise";

export interface Ping {
  x: number;
  y: number;
  kind: PingKind;
  age: number;
  life: number;
  /** A noise's reach (m): its ring runs out to it, so it shows how far the noise carries. Absent for the rest. */
  reach?: number;
  // appended (sound: a decoy's sounds, sim/decoys/decoy.ts)
  /** It is a false sound of the local player's own side (its decoy's): drawn marked as false. Absent: a sound. */
  fake?: boolean;
  // appended (a sound nobody was put to, then put to its maker: one ring)
  /** It rang for a sound nobody was put to (a server's word that it came from out of sight). Absent: it had a maker. */
  anon?: boolean;
}

export interface Ray {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  end: SimEventMap["bullet"]["end"];
  local: boolean;
  age: number;
}

/** How long each list keeps an entry (s) and how many it keeps. */
export const FEED_LIFE = 7;
export const FEED_MAX = 6;
export const NUMBER_LIFE = 1.1;
/** Hits on one target within this window add up (pellets, bursts). */
export const NUMBER_MERGE = 0.18;
export const RAY_LIFE = 2.2;
export const RAY_MAX = 96;
export const PING_LIFE: Readonly<Record<PingKind, number>> = { shot: 1.3, blast: 1.8, step: 0.9, noise: 1.5 };
/**
 * Loudness (linear gain) below which the audio's sound is no longer made out: about −24 dB, where its shot is a
 * distant thud. The pings' reaches are where the audio falls to it in the open (a test holds them to it).
 */
export const PING_HEARD = 0.06;
/**
 * How far each kind of sound is made out by the local ear with nothing in the way (m): the hearing service's table
 * (sim/perception/hearing.ts SOUNDS `audible`: about 90 m for a shot, 132 m for a blast, 27 m for a running step —
 * where the audio still plays them; a step rings nowhere: PING_RINGS). The service cuts it by the walls and shut
 * doors between, the weather (a step) and the ear's deafness, as it does for every listener.
 */
export const PING_REACH: Readonly<Record<PingKind, number>> = {
  shot: SOUNDS.shot.audible,
  blast: SOUNDS.blast.audible,
  step: SOUNDS.step.audible,
  // A noise carries as far as it says (its event's reach): this is only how far beyond that the local ear still hears it.
  noise: 8,
};
/** A shot through a suppressor pings only as close as the bots hear it (SOUNDS.silenced). */
export const PING_REACH_SILENCED = SOUNDS.silenced.audible;
const ringsOf = (row: SoundDef): boolean => row.ring !== false;
/**
 * Which kinds ring where they are heard and not seen: the hearing table's word (SOUNDS `ring`). A running step's is
 * false — heard, played where it lands, never drawn (whoever made it; a decoy's false one too). A noise says for
 * itself (its event's `ring`).
 */
export const PING_RINGS: Readonly<Record<PingKind, boolean>> = {
  shot: ringsOf(SOUNDS.shot),
  blast: ringsOf(SOUNDS.blast),
  step: ringsOf(SOUNDS.step),
  noise: true,
};
/** One ping per source and kind at most this often (s): a carbine burst is one ring, not ten. */
export const PING_GAP = 0.3;
/** Sounds nobody is put to (a server's: `by` −1) that ring out this near each other (m) within a gap are one thing's: one ring. */
export const PING_NEAR = 3;
export const PING_MAX = 48;

/** What the pings need to know about the listener. */
export interface Listener {
  readonly localId: number;
  readonly soundPings: boolean;
  /** Where the local ear is (null: no local soldier, no pings). */
  ear(): { x: number; y: number } | null;
  /** The local eye can see the point (x, y), `z` above the floor (fog of war: Visibility.canSee). */
  canSee(x: number, y: number, z?: number): boolean;
  /** The local eye can see a soldier standing there, its eyes `eyeZ` up (eye to eye: Visibility.canSeeSoldier; `id`: which, for the dark's rule). */
  canSeeSoldier(x: number, y: number, eyeZ?: number, id?: number): boolean;
  /**
   * The local player's own noise is drawn at its true reach (appended; the mode's HUD asks for it:
   * client/looks/mode-huds.ts `ModeHud.ownNoise`): its loud steps too, and its `noise` events as rings the hearing
   * rule shapes (`newOwn`) instead of plain ones. Absent: no.
   */
  readonly ownNoise?: boolean;
  // appended (M8a: a match on a server elsewhere)
  /** The match is a server's elsewhere: a player who comes into it or leaves is a line of the feed. Absent: no such line. */
  readonly joins?: boolean;
}

/** The local player's own loud steps ring once in this many (a ring a stride, not a ring a footfall). */
export const OWN_STEP_EVERY = 2;

export class UiEvents {
  readonly feed: FeedEntry[] = [];
  readonly numbers: DamageNumber[] = [];
  readonly pings: Ping[] = [];
  readonly rays: Ray[] = [];
  /** Hit marker waiting for the view: 0 none, 1 hit, 2 kill. */
  marker: 0 | 1 | 2 = 0;
  /** That marker includes a round through a body's centre (a solid hit: its own look). Read it before `takeMarker`. */
  solid = false;
  /** Counters (debug, scenarios). */
  readonly counts = { kills: 0, hits: 0, pings: 0, markers: 0, own: 0 };
  /** Pings the world should draw a ring for this frame (taken by the pings system). */
  readonly newPings: Ping[] = [];
  /**
   * The local player's own noises to draw at their true reach this frame (taken by the own-noise rings,
   * client/systems/own-noise.ts): each as the hearing rule takes a sound. Only with the listener's `ownNoise`.
   */
  readonly newOwn: Sound[] = [];
  /** The local player's loud steps so far (one in OWN_STEP_EVERY rings). */
  private ownSteps = 0;
  private readonly lastPing = new Map<string, number>();
  /** The last noise ring of each source, and when (one ring for what a thing does in one go). */
  private readonly lastNoise = new Map<string, { at: number; ping: Ping }>();
  private clock = 0;
  /** Health, armour and life as shown: a blow counts when its tracer lands. */
  readonly vitals: ShownVitals;
  /** Hits and kills wait for their tracer. */
  private readonly tracers: TracerClock;
  private readonly unsub: (() => void)[] = [];
  /** The players in the match as last looked at, by their soldier (`Listener.joins`): who came and who went is told off it. */
  private readonly present = new Map<number, { readonly name: string; readonly team: TeamId }>();
  private presentKnown = false;

  constructor(
    private readonly sim: SimView,
    private readonly listener: Listener,
  ) {
    const ev = sim.events;
    // (A restart deals the soldiers again: who is there is looked at afresh, and nobody is said to have come or gone.)
    this.unsub.push(ev.on("reset", () => void (this.presentKnown = false)));
    this.tracers = new TracerClock();
    this.vitals = new ShownVitals();
    this.unsub.push(
      this.tracers.follow(ev),
      this.vitals.follow(ev),
      ev.on("death", (e) => this.onDeath(e)),
      // A death out of sight (a server's word for it: sim/interest/): the kill feed's row, at once.
      ev.on("kill", (e) => this.onKill(e)),
      // A blast or a noise heard and not seen (a server's `heard`): its ring, by the handler the event itself has
      // here (`on`) — the eye not asked: the server's word is that it was not seen.
      ev.on("heard", (e) => this.rings.get(e.of)?.(e.event as never, true)),
      ev.on("hit", (e) => this.onHit(e)),
      // A drone shot down (Phase 7): a row in the kill feed, "Viper [carbine] Player's drone".
      ev.on("drone", (e) => {
        if (e.what === "down") this.onDroneDown(e);
      }),
      ev.on("bullet", (e) => this.onBullet(e)),
      ev.on("shot", (e) => this.hear(e.soldierId, e.x, e.y, "shot", 0, silencedShot(e) ? PING_REACH_SILENCED : PING_REACH.shot)),
      // The player's own grenades never ping (it knows where it threw them); others' do, once per blast.
      this.on("explode", (e, unseen) => this.hear(e.ownerId === listener.localId ? listener.localId : -1, e.x, e.y, "blast", e.z, PING_REACH.blast, false, unseen)),
      this.on("flash", (e, unseen) => this.hear(e.ownerId === listener.localId ? listener.localId : -1, e.x, e.y, "blast", e.z, PING_REACH.blast, false, unseen)),
      // A running step: the local player's own is its noise (a mode that draws it: `ownNoise`); anyone else's is heard
      // and drawn as nothing (PING_RINGS) — `hear` says so, by the hearing table's word.
      ev.on("step", (e) => {
        if (!e.loud) return;
        if (e.soldierId === listener.localId) this.ownStep(e.x, e.y);
        else this.hear(e.soldierId, e.x, e.y, "step");
      }),
      // A noise something made (a door, a switch, a noise maker: sim/noise.ts): its ring, out to its reach.
      this.on("noise", (e) => this.hearNoise(e)),
      // A sound with no body to it (sim/sounds.ts: a decoy's) rings as the event it sounds as does — through the same
      // `hear`, by the same reaches. Its owner's side was told just before that it is false (`decoy`): theirs is marked.
      ev.on("decoy", (e) => this.onDecoy(e)),
      ev.on("sound", (e) => this.hearSound(e)),
      ev.on("reset", () => this.clear()),
    );
  }

  /** A soldier's eye height (m: lower crouched, sim/stance.ts), EYE_HEIGHT for anyone else. */
  private eyeOf(id: number): number {
    const s = this.sim.soldier(id);
    return s ? eyeHeight(s) : EYE_HEIGHT;
  }

  /**
   * A body's display name: soldiers by name — the roster's, whether or not its body is in the state; one with no row
   * (something summoned) by its body's —, dummies as "Dummy N".
   */
  nameOf(id: number): string | null {
    const s = rosterRow(this.sim.state, id) ?? this.sim.soldier(id);
    if (s) return s.name;
    const i = this.sim.world.all(DUMMY).findIndex((d) => d.id === id);
    return i >= 0 ? `Dummy ${i + 1}` : null;
  }

  /**
   * Age the lists by `dt` (real seconds); move the tracers on by `gameDt`
   * (the frame's game seconds: slow motion included) and show the hits whose
   * tracers have arrived.
   */
  update(dt: number, gameDt = dt): void {
    if (this.listener.joins) this.roll();
    this.tracers.advance(gameDt);
    this.vitals.update(gameDt, this.sim.state.soldiers);
    this.clock += dt;
    age(this.feed, dt, FEED_LIFE);
    age(this.numbers, dt, NUMBER_LIFE);
    age(this.rays, dt, RAY_LIFE);
    for (let i = this.pings.length - 1; i >= 0; i--) {
      const p = this.pings[i]!;
      p.age += dt;
      if (p.age >= p.life) this.pings.splice(i, 1);
    }
  }

  /** Take the hit marker raised since the last call. */
  takeMarker(): 0 | 1 | 2 {
    const m = this.marker;
    this.marker = 0;
    this.solid = false;
    return m;
  }

  clear(): void {
    this.feed.length = 0;
    this.clearRound();
  }

  /** A new round (client/round-clean.ts): what was heard, struck and shown of the round before goes; the kill feed stays, to age out. */
  clearRound(): void {
    this.droneHits.clear();
    this.numbers.length = 0;
    this.pings.length = 0;
    this.newPings.length = 0;
    this.newOwn.length = 0;
    this.ownSteps = 0;
    this.rays.length = 0;
    this.lastPing.clear();
    this.lastNoise.clear();
    this.falseAt = null;
    this.marker = 0;
    this.solid = false;
  }

  dispose(): void {
    for (const u of this.unsub) u();
    this.unsub.length = 0;
  }

  /** A soldier's team, off the roster (−1: no such soldier — a dummy, one who left). */
  teamOf(id: number): TeamId | -1 {
    return (rosterRow(this.sim.state, id) ?? this.sim.soldier(id))?.team ?? -1;
  }

  /** The kill feed's row for a death (`death`, or the `kill` a server sends of one out of sight: the same names). */
  private rowOf(e: SimEventMap["kill"]): FeedEntry {
    const local = this.listener.localId;
    // Names and teams as they are now (a bot may leave before the row shows).
    return {
      killer: e.killerId === e.victimId ? "" : (this.nameOf(e.killerId) ?? ""),
      killerTeam: this.teamOf(e.killerId),
      victim: this.nameOf(e.victimId) ?? "?",
      victimTeam: e.victimKind === "dummy" ? -1 : this.teamOf(e.victimId),
      assister: e.assisterId === undefined ? "" : (this.nameOf(e.assisterId) ?? ""),
      assisterTeam: e.assisterId === undefined ? -1 : this.teamOf(e.assisterId),
      flashAssist: e.flashAssist ?? false,
      source: e.source,
      local: e.killerId === local || e.victimId === local,
      self: e.killerId === e.victimId,
      age: 0,
    };
  }

  private push(entry: FeedEntry): void {
    this.feed.push(entry);
    while (this.feed.length > FEED_MAX) this.feed.shift();
  }

  /**
   * Call the roll (a server's match): a player's row that was not there before came into the match, one that is
   * gone left it — each a line of the feed. The local player's own coming is not said (it knows), nor is anyone's
   * the first time the roll is called (they were there already).
   */
  private roll(): void {
    const state = this.sim.state;
    const present = this.present;
    const first = !this.presentKnown;
    this.presentKnown = true;
    if (first) present.clear();
    // (The roster a server sent, else the state's own soldiers: both have what a row needs.)
    const rows = state.roster ?? state.soldiers;
    let players = 0;
    for (const r of rows) {
      if (r.isBot || (r as { summon?: unknown }).summon) continue;
      players++;
      if (present.has(r.id)) continue;
      present.set(r.id, { name: r.name, team: r.team });
      if (!first && r.id !== this.listener.localId) this.note("joined", r.name, r.team);
    }
    if (present.size === players) return;
    for (const [id, who] of present) {
      let here = false;
      for (const r of rows) if (r.id === id && !r.isBot) here = true;
      if (here) continue;
      present.delete(id);
      this.note("left", who.name, who.team);
    }
  }

  /** The server spoke to everyone (its console's `say`, what it did to the match): a line of the feed, its words as they came. */
  say(text: string): void {
    this.push({ killer: "", killerTeam: -1, victim: "Server", victimTeam: -1, assister: "", assisterTeam: -1, flashAssist: false, source: "", local: false, self: false, age: 0, said: text });
  }

  private note(note: "joined" | "left", name: string, team: TeamId): void {
    this.push({ killer: "", killerTeam: -1, victim: name, victimTeam: team, assister: "", assisterTeam: -1, flashAssist: false, source: "", local: false, self: false, age: 0, note });
  }

  private onDeath(e: SimEventMap["death"]): void {
    // Something summoned falling is no player's death: no row for it (what it killed is its master's row, as said).
    // (Nor a side changed: its player's leaving and coming are the feed's own lines.)
    if (e.summon !== undefined || e.switched === true) return;
    const local = this.listener.localId;
    const entry = this.rowOf(e);
    if (e.victimKind === "soldier") this.counts.kills++;
    const marker = e.killerId === local && e.victimId !== local;
    this.tracers.when(`k${e.victimId}`, e.killerId, e.source, e.x, e.y, () => {
      this.push(entry);
      if (marker) this.raise(2);
    });
  }

  /** A death the local player did not see: its row, now (there is no tracer to wait for). */
  private onKill(e: SimEventMap["kill"]): void {
    if (e.summon !== undefined) return;
    if (e.victimKind === "soldier") this.counts.kills++;
    this.push(this.rowOf(e));
  }

  /** The events that ring when they are heard and not seen (a server's `heard` of them), each by its own handler. */
  private readonly rings = new Map<string, (e: never, unseen: boolean) => void>();

  /**
   * Take event `type` for its ring: `ring(e, unseen)` runs when it comes whole (`unseen` false: the eye is asked
   * whether it saw it) and when a server sends a `heard` of it in its place (`unseen` true). The unsubscribe.
   */
  private on<K extends SimEventType>(type: K, ring: (e: SimEventMap[K], unseen: boolean) => void): () => void {
    this.rings.set(type, ring as (e: never, unseen: boolean) => void);
    return this.sim.events.on(type, (e) => ring(e, false));
  }

  /** The weapon that last struck each drone (the kill feed's icon when it is brought down). */
  private readonly droneHits = new Map<number, string>();

  private onDroneDown(e: SimEventMap["drone"]): void {
    const pilot = this.nameOf(e.pilotId);
    const local = this.listener.localId;
    const entry: FeedEntry = {
      killer: this.nameOf(e.by) ?? "",
      killerTeam: this.teamOf(e.by),
      victim: pilot ? `${pilot}'s drone` : "Drone",
      victimTeam: this.teamOf(e.pilotId),
      assister: "",
      assisterTeam: -1,
      flashAssist: false,
      source: this.droneHits.get(e.droneId) ?? "drone",
      local: e.by === local || e.pilotId === local,
      self: false,
      age: 0,
    };
    this.droneHits.delete(e.droneId);
    this.push(entry);
  }

  private onHit(e: SimEventMap["hit"]): void {
    if (e.targetKind === "drone") this.droneHits.set(e.targetId, e.source);
    const local = this.listener.localId;
    if (e.attackerId !== local || e.targetId === local) return;
    this.counts.hits++;
    this.tracers.when(`h${e.targetId}`, e.attackerId, e.source, e.x, e.y, () => this.showHit(e));
  }

  private showHit(e: SimEventMap["hit"]): void {
    const kill = e.hpLeft <= 0;
    // A round through the body's centre (sim/damage/profiles.ts BODY_ZONES): a solid hit.
    const solid = e.zone === "centre";
    this.raise(kill ? 2 : 1);
    this.solid ||= solid;
    const merge = this.numbers.find((n) => n.targetId === e.targetId && n.age < NUMBER_MERGE);
    if (merge) {
      merge.amount += e.damage;
      merge.kill ||= kill;
      merge.solid ||= solid;
      return;
    }
    this.numbers.push({ targetId: e.targetId, x: e.x, y: e.y, amount: e.damage, kill, age: 0, solid });
  }

  private raise(level: 1 | 2): void {
    if (level > this.marker) this.marker = level;
    this.counts.markers++;
  }

  private onBullet(e: SimEventMap["bullet"]): void {
    this.rays.push({ x0: e.x0, y0: e.y0, x1: e.x1, y1: e.y1, end: e.end, local: e.soldierId === this.listener.localId, age: 0 });
    if (this.rays.length > RAY_MAX) this.rays.splice(0, this.rays.length - RAY_MAX);
  }

  /**
   * A sound the local player hears but cannot see becomes a ping: a shot
   * when its soldier is out of sight (eye to eye), a blast when the eye
   * cannot see its point (`z` above the floor) — when the local ear hears
   * it (`heard`: its kind's reach, or `reach`: a shot through a suppressor
   * carries less far). A kind that draws no ring (PING_RINGS: a running
   * step) is only heard: the audio plays it, nothing is drawn.
   */
  private hear(sourceId: number, x: number, y: number, kind: PingKind, z = 0, reach = PING_REACH[kind], fake = false, unseen = false): void {
    const l = this.listener;
    // (`fake`: a false sound of the local player's side — its own decoy's too —, shown whether or not the spot is
    // in sight: there is nobody there to see. `unseen`: a server's word that the local player did not see it — it
    // sent the sound in the event's place —, so the eye is not asked again.)
    if (!l.soundPings || !PING_RINGS[kind] || (sourceId === l.localId && !fake)) return;
    const ear = l.ear();
    if (!ear || !(this.heard(ear, x, y, reach, kind === "step") || (fake && sourceId === l.localId))) return;
    if (!fake && !unseen && (kind === "blast" ? l.canSee(x, y, z) : l.canSeeSoldier(x, y, this.eyeOf(sourceId), sourceId >= 0 ? sourceId : undefined))) return;
    const key = fake ? `${sourceId}:${kind}:fake` : `${sourceId}:${kind}`;
    if (sourceId >= 0 && this.clock - (this.lastPing.get(key) ?? -Infinity) < PING_GAP) return;
    // A shot or a step nobody is put to: what rings out of one place within a gap is one thing's, and one ring — and
    // so is the same sound a moment later put to its maker (the server names it as the body comes into sight).
    const anon = sourceId < 0 && unseen;
    if (kind !== "blast" && (anon || sourceId >= 0) && this.rangNear(kind, x, y, !anon)) return;
    this.lastPing.set(key, this.clock);
    const ping: Ping = fake ? { x, y, kind, age: 0, life: PING_LIFE[kind], fake: true } : { x, y, kind, age: 0, life: PING_LIFE[kind], ...(anon ? { anon: true } : {}) };
    this.pings.push(ping);
    this.newPings.push(ping);
    if (this.pings.length > PING_MAX) this.pings.shift();
    this.counts.pings++;
  }

  /** Where the local player's side was last told a sound to come is false (`decoy` "sound": the `sound` that follows it). */
  private falseAt: { x: number; y: number } | null = null;

  /** A decoy of the local player's side says the next sound, there, is its own (sim/decoys/decoy.ts; a side's event, as a ping is). */
  private onDecoy(e: SimEventMap["decoy"]): void {
    if (e.what !== "sound") return;
    const me = ownSoldier(this.sim, this.listener.localId);
    this.falseAt = me && pingSeenBy(this.sim.state, me, { by: e.ownerId, team: e.team }) ? { x: e.x, y: e.y } : null;
  }

  /**
   * A sound with no body to it: heard — and rung — as the event it sounds as (a shot by its gun's reach; a running
   * step, which rings nowhere). One whose maker is nobody (`by` −1: a server's word that the local player sees nobody
   * make it — a shot out of sight, a decoy's) rings whether or not the spot is in sight.
   */
  private hearSound(e: SimEventMap["sound"]): void {
    const fake = this.falseAt !== null && this.falseAt.x === e.x && this.falseAt.y === e.y;
    this.falseAt = null;
    const row = soundRow(e);
    const kind = soundKind(e);
    if (!row || (kind !== "shot" && kind !== "step")) return;
    this.hear(e.by, e.x, e.y, kind, 0, row.audible, fake, e.by < 0);
  }

  /** Did a sound of `kind` ring within PING_NEAR m of (x, y) less than a gap ago — `anonOnly`: one nobody was put to? */
  private rangNear(kind: PingKind, x: number, y: number, anonOnly = false): boolean {
    for (const p of this.pings) {
      if (p.kind !== kind || p.fake || p.age >= PING_GAP || (anonOnly && !p.anon)) continue;
      const dx = p.x - x;
      const dy = p.y - y;
      if (dx * dx + dy * dy <= PING_NEAR * PING_NEAR) return true;
    }
    return false;
  }

  /**
   * Does the local ear hear a sound at (x, y) that carries `reach` m in the open? The hearing service's rule, as for
   * every listener (sim/perception/hearing.ts): cut by the walls and shut doors between, by the local soldier's
   * deafness, and — `masked`: a footstep — by rain and wind; `loud`: the share of the walls' cut it defies (a noise's own).
   */
  private heard(ear: { x: number; y: number }, x: number, y: number, reach: number, masked = false, loud?: number): boolean {
    const me = ownSoldier(this.sim, this.listener.localId);
    return hearsAt(this.sim, ear.x, ear.y, { x, y, reach, masked, ...(loud !== undefined ? { loud } : {}) }, me ? statusMod(me, "hearing") : 1) > 0;
  }

  /**
   * A noise (sim/noise.ts) becomes a ring that runs out to its reach — how far it carries, for whoever must not be
   * heard: always the local player's own (seen or not: it is its noise to judge), anyone else's while the local ear
   * hears it within its reach and a little more (PING_REACH.noise; `heard`). One ring per source and place at a time
   * (a door's unlock and its opening are one ring: the widest).
   */
  private hearNoise(e: SimEventMap["noise"]): void {
    const l = this.listener;
    // (A noise that is only a sound — a bomb's beep: its `ring` false — is heard and drawn as nothing.)
    if (!l.soundPings || e.ring === false) return;
    // The local player's own, where its noise is drawn at its true reach: a ring the hearing rule shapes.
    if (e.by === l.localId && l.ownNoise) return this.ownNoise(e);
    const ear = l.ear();
    if (!ear) return;
    if (e.by !== l.localId && !this.heard(ear, e.x, e.y, e.reach + PING_REACH.noise, false, e.loud)) return;
    const key = `${e.sourceId}:${e.source}:noise`;
    const last = this.lastNoise.get(key);
    if (last && this.clock - last.at < PING_GAP) {
      // The same thing again at once (a lock giving, then the door): its ring is the wider of the two.
      if (e.reach > (last.ping.reach ?? 0)) last.ping.reach = e.reach;
      return;
    }
    const ping: Ping = { x: e.x, y: e.y, kind: "noise", age: 0, life: PING_LIFE.noise, reach: e.reach };
    this.lastNoise.set(key, { at: this.clock, ping });
    if (this.lastNoise.size > PING_MAX) this.lastNoise.delete(this.lastNoise.keys().next().value!);
    this.pings.push(ping);
    this.newPings.push(ping);
    if (this.pings.length > PING_MAX) this.pings.shift();
    this.counts.pings++;
  }

  /**
   * The local player's own loud step (a mode whose HUD draws its noise: `ownNoise`): one in OWN_STEP_EVERY becomes a
   * ring out to a running step's reach — the hearing rule's (SOUNDS.step: less in rain and wind, cut by walls). A
   * quiet step makes no event: walking and creeping draw nothing.
   */
  private ownStep(x: number, y: number): void {
    const l = this.listener;
    if (!l.soundPings || !l.ownNoise) return;
    if (this.ownSteps++ % OWN_STEP_EVERY !== 0) return;
    this.newOwn.push({ x, y, reach: SOUNDS.step.reach, masked: true });
    this.counts.own++;
  }

  /** The local player's own `noise` (a door, a lock, a thrown thing): one ring per source and place at a time, as the plain rings. */
  private ownNoise(e: SimEventMap["noise"]): void {
    const key = `${e.sourceId}:${e.source}:own`;
    const last = this.lastNoise.get(key);
    // The same thing again at once (a lock giving, then the door): only a wider one rings again.
    if (last && this.clock - last.at < PING_GAP && e.reach <= (last.ping.reach ?? 0)) return;
    this.lastNoise.set(key, { at: this.clock, ping: { x: e.x, y: e.y, kind: "noise", age: 0, life: 0, reach: e.reach } });
    if (this.lastNoise.size > PING_MAX) this.lastNoise.delete(this.lastNoise.keys().next().value!);
    // (A noise that defies walls — its `loud` — is drawn as far as it is heard: the hearing rule shapes its ring too.)
    this.newOwn.push({ x: e.x, y: e.y, reach: e.reach, ...(e.loud !== undefined ? { loud: e.loud } : {}) });
    this.counts.own++;
  }
}

function age<T extends { age: number }>(list: T[], dt: number, life: number): void {
  for (const e of list) e.age += dt;
  let drop = 0;
  while (drop < list.length && list[drop]!.age >= life) drop++;
  if (drop > 0) list.splice(0, drop);
}
