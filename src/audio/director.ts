/**
 * The audio director (after Sonic Sense's `AudioDirector`): sim events →
 * cues (`cues.ts`) → placed, budgeted, synthesized voices. Each frame it
 * moves the listener (the local soldier, or the camera while dead), follows
 * the settings' volumes, muffles everything and rings while a flashbang's
 * bang has the local player deafened, and keeps the ambience on the time of
 * day.
 *
 * Timing is by sim time (`timing.ts`): an event keeps its place among the
 * ticks of its frame, and repeats merge within their gap however the frame
 * loop batches ticks. A flashbang's muffle and ringing start when its bang
 * reaches the ear, so the bang itself is heard at full force.
 *
 * Nothing is allocated per frame: `update` only reads the state and moves
 * audio params when a value changes. Sounds allocate their Web Audio nodes
 * when an event fires; before the first user gesture unlocks the context,
 * events are ignored outright.
 *
 * While the game stands still (paused, or its tab hidden) the audio does too
 * (`hold`): the context is suspended, so the loops — engines, a minigun's
 * spin, fires, beams, the ambience, the ringing — stop with every tail, and
 * all of it goes on from where it was when the game does.
 *
 * Once a frame it has the engine's guard look at the master chain
 * (audio/guard.ts). A fault healed there cut the mix every loop was made
 * into: each is let go and starts again as the frame follows the world, and
 * `stats` says how often that happened and for what.
 *
 * A director is one match's. Its engine may be the page's, which goes on to
 * the next match (client/session): as the match ends (`dispose`) every loop
 * is stopped and the match's whole mix is cut from the engine's output, so
 * nothing of it — sounding, or scheduled to — is heard after; the engine
 * itself is closed only when it was this director's own.
 */
import type { ClientContext } from "../client/system";
import type { EventStamp } from "../core/events";
import { deafness } from "../sim/damage/status";
import { DUMMY } from "../sim/dummies";
import { TILES_ONLY } from "../sim/hitscan";
import { clearLine } from "../sim/los";
import { soundThrough } from "../sim/perception/hearing";
import type { SimEventMap, SimEventType } from "../sim/events";
import { EYE_HEIGHT } from "../sim/types";
import { windAt, type WindNow } from "../sim/weather";
import { Ambience } from "./ambience";
import { BuildLoops } from "./build-loops";
import { DeployableLoops } from "./deployables-loops";
import { FireLoops } from "./fire-loops";
import { ambienceMix, emptyMix, lampHum, weatherAmbience } from "./ambience-mix";
import { soundByName } from "./catalog";
import { CUE_EVENTS, CUE_INFO, cuesOf, makeCue, type Cue, type CueInfo, type CueWorld, type Point } from "./cues";
import { RoomCache } from "./echoes";
import { AudioCore, type Voice, type Volumes } from "./engine";
import type { Bus, FaultReport } from "./guard";
import { playCue } from "./recipes";
import { reloadSounds } from "./reload-sounds";
import { itemSounds } from "./item-sounds";
import { distanceDelay, emptyPlacement, place, placeDirect, WALL_MUFFLE, type Muffle } from "./spatial";
import { EARS_SHUT_AFTER, MUFFLE_PER_DEAF, Ringing } from "./synth-grenades";
import { Flybys } from "./flyby";
import { realDelay, RepeatGate, TickClock } from "./timing";
import { emptyWeatherMix, splashLevel, weatherSoundMix } from "./weather-mix";
import { WeatherSound } from "./weather-sound";
import { SpinLoops } from "./spin-loops";
import { heardThrough } from "./portal-hearing";
import { HeardShots, RoundLegs, type RoundLeg } from "../client/tracer";
import { pingSeenBy } from "../sim/pings";
import { links } from "../sim/portals/transit";
import { DroneLoops, droneSounds } from "./drone-loops";
import { VehicleLoops, type VehicleSound } from "./vehicle-loops";
import { VEHICLES } from "../sim/content";
import { forwardSpeed } from "../sim/vehicles/drive";
import type { VehicleEntity } from "../sim/vehicles/types";
import { VEHICLE } from "../sim/vehicles/vehicle";
import { VEHICLE_LOOKS } from "../client/looks/vehicle-looks";
import { StatusSounds } from "./status-sounds";
import { BreathSounds } from "./breath-sounds";
import { EngineLoops } from "./engine-loops";
import { BeamLoops } from "./beam-loops";
import { lookOf, strikesOnAndOn } from "../client/looks";
import { awningSpots, dripSources, nearest } from "../client/weather-roofs";
import { lampLit, lampOfProp, lampsOn, mapLamps } from "../sim/lamps/lamps";
import { eyeHeight } from "../sim/stance";
import type { LampSpot } from "./cue-table";
import { ModeLoops } from "./mode-loops";
import { BeaconLoops } from "./beacon-loops";
import { BUILDING } from "../sim/build/building";
import type { BuildingEntity } from "../sim/build/types";
import { WorkSounds } from "./work-sounds";
import { BuildSounds } from "./build-sounds";
import type { Known, KnownSoldier } from "../sim/known";
import { ownSoldier } from "../sim/view";
import { RoundAnnouncer } from "./round-announcer";
import { applyVolumes } from "./volumes";

/** A spinning gun's loops are judged for walls from its height at the hip (m). */
const SPIN_Z = 1.0;

/** An item's spin voice (its look's), if it spins. */
const spinVoiceOf = (item: string) => lookOf(item)?.sound.spin;
/** An item's engine voice (its look's: a chainsaw's), if it has one. */
const engineVoiceOf = (item: string) => lookOf(item)?.sound.engine;
/** An item's beam voice (its look's: a laser rifle's), if it has one. */
const beamVoiceOf = (item: string) => lookOf(item)?.sound.beam;

/** A new shot ducks the same soldier's previous tail to this, so auto fire stays clean. */
const TAIL_DUCK = 0.35;
/** Sounds below this height are lifted a little for the wall test (a step behind a crate is not muffled). */
const MIN_SOURCE_Z = 0.5;

export interface AudioStats {
  state: string;
  events: number;
  cues: number;
  culled: number;
  played: Record<string, number>;
  voices: number;
  admitted: number;
  stolen: number;
  dropped: number;
  muffle: number;
  ringing: boolean;
  ambience: boolean;
  rooms: number;
  /** Oscillators and noise sources started so far. */
  sources: number;
  /** Context time (s). */
  time: number;
  // appended (Heist: audio/mode-loops.ts)
  /** The mode's alarm siren sounds, and how far back it stands under other sounds (0: forward .. 1). */
  siren: boolean;
  duck: number;
  // appended (the guard on the master chain: audio/guard.ts)
  /** How often the world's sound was restarted for a fault, and the fault it was first restarted for (null: never). */
  restarts: number;
  fault: FaultReport | null;
  /** The last restart's fault (named a moment after the restart). */
  lastFault: FaultReport | null;
  /** The buses left out of the mix in play: each kept failing. */
  silenced: readonly Bus[];
}

export class AudioDirector implements CueWorld {
  readonly announcer: RoundAnnouncer;
  readonly core: AudioCore;
  readonly ambience: Ambience;
  readonly ringing: Ringing;
  /** Rain, drips, splashes and thunder (weather round). */
  readonly weather: WeatherSound;
  /** A tripwire's hum and a flare's sputter (Phase 5: audio/deployables-loops.ts). */
  readonly deployables: DeployableLoops;
  /** A working coil's hum (Buildings: audio/build-loops.ts). */
  readonly buildLoops: BuildLoops;
  /** A fire's roar and crackle, a flamethrower's pilot and roar (Phases 4–5: audio/fire-loops.ts). */
  readonly fires: FireLoops;
  /** Spinning guns' loops (the minigun's whine and roar: audio/spin-loops.ts). */
  readonly spins: SpinLoops;
  /** The drones' rotors (audio/drone-loops.ts). */
  readonly drones: DroneLoops;
  /** A status's sounds on the bodies (fire's crackle, a cough, the local heart) and a mask's breathing (P7d). */
  readonly statusSounds = new StatusSounds();
  /** What breathes close by (Nightfall: the Hollow). */
  readonly breaths = new BreathSounds();
  /** Vehicles' engines, skids and horns (Phase 8: audio/vehicle-loops.ts). */
  readonly vehicles: VehicleLoops;
  private readonly vehicleSounds: VehicleSound[] = [];
  private readonly vehicleSoundPool: VehicleSound[] = [];
  private readonly vehicleDefs = new Map<number, string>();
  private readonly playCue = (cue: Cue): void => void this.play(cue);
  /** Running saws' engines (Phase 4's chainsaw: audio/engine-loops.ts). */
  readonly engines: EngineLoops;
  /** Beams on: their hum, crackle and sizzle (Phase 4's laser rifle: audio/beam-loops.ts). */
  readonly beams: BeamLoops;
  /** The hands heard at work on a lock (Heist: audio/work-sounds.ts). */
  readonly work = new WorkSounds();
  /** Builders' blows on what they build (Buildings: audio/build-sounds.ts). */
  readonly builds = new BuildSounds();
  /** What the mode in play keeps sounding: its night's bed, its alarm's siren (Heist: audio/mode-loops.ts). */
  readonly modeLoops: ModeLoops;
  /** Beacon's light: its hum near it, the last seconds' ticks before it moves (audio/beacon-loops.ts). */
  readonly beaconLoops: BeaconLoops;
  /** The engine is this director's own (made here, closed with it), not the page's. */
  private readonly ownCore: boolean;
  /** Context time of the last frame (the loops' quiet timers). */
  private lastFrame = 0;
  /** Rockets tearing past the listener (Phase 5). */
  private readonly flybys = new Flybys();
  localId = -1;
  private readonly weatherMix = emptyWeatherMix();
  private awnings: Point[] = [];
  private edges: Point[] = [];
  /** The last lightning strike whose thunder is on its way. */
  private lastStrike = 0;
  private game: ClientContext | null = null;
  private rooms: RoomCache | null = null;
  /** The lamps that hum (lanterns and floodlights): where each stands, and which of the map's lamps it is (sim/lamps/lamps.ts). */
  private lamps: (Point & { readonly lamp: number })[] = [];
  /** Does lamp `i` of `lamps` burn now: one switched off or cut hums no more. */
  private readonly burns = (i: number): boolean => {
    const game = this.game;
    return !game || lampLit(game.sim.state, this.lamps[i]!.lamp);
  };
  private readonly cues: Cue[] = [];
  private readonly placement = emptyPlacement();
  /** The muffle of a cue that has its own through walls (CUE_INFO `through`), reused. */
  private readonly muffle: Muffle = { ...WALL_MUFFLE };
  /** Where the cue being placed is heard through a portal (reused). */
  private readonly portalPoint = { x: 0, y: 0 };
  private readonly mix = emptyMix();
  private readonly wind: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };
  private readonly volumes: Volumes = { master: -1, sfx: -1, ambience: -1, ui: -1 };
  private readonly lastShot = new Map<number, Voice>();
  /** Each soldier's last muzzle (sim `shot`): impacts sound when the tracer from it arrives. */
  private readonly muzzles = new Map<number, Point>();
  /** Rounds on a leg out of a portal (the portal gun, client/tracer.ts): what they strike is heard as their tracer gets there. */
  private readonly legs = new RoundLegs();
  /** Shots heard and not seen this frame (a server's `sound`, client/tracer.ts): what their rounds strike is heard as a tracer from there would get there. */
  private readonly heard = new HeardShots();
  private readonly counts: Record<string, number> = {};
  private readonly clock = new TickClock();
  private readonly gate = new RepeatGate();
  private events = 0;
  private cueCount = 0;
  private culled = 0;
  private lx = 0;
  private ly = 0;
  private viewWidth = 26;
  private off: (() => void)[] = [];

  /** `core`: the engine to play through — the page's, which outlives the match; absent: one of its own. */
  constructor(core?: AudioCore) {
    this.ownCore = core === undefined;
    this.core = core ?? new AudioCore();
    this.announcer = new RoundAnnouncer(this.core);
    this.ambience = new Ambience(this.core);
    this.ringing = new Ringing(this.core);
    this.weather = new WeatherSound(this.core);
    this.deployables = new DeployableLoops(this.core);
    this.buildLoops = new BuildLoops(this.core);
    this.fires = new FireLoops(this.core);
    this.spins = new SpinLoops(this.core);
    this.drones = new DroneLoops(this.core);
    this.vehicles = new VehicleLoops(this.core);
    this.engines = new EngineLoops(this.core);
    this.beams = new BeamLoops(this.core);
    this.modeLoops = new ModeLoops(this.core);
    this.beaconLoops = new BeaconLoops(this.core);
  }

  attach(game: ClientContext): void {
    this.detach();
    this.game = game;
    this.localId = game.localId;
    this.rooms = new RoomCache(game.sim.map);
    this.clock.reset();
    this.gate.reset();
    const map = game.sim.map;
    // The lamps heard humming up close: a lantern, a floodlight, a wall's caged bulkhead (a street lamp hangs too high).
    this.lamps = map.data.props.filter((p) => p.kind === "lantern" || p.kind === "floodlight" || p.kind === "bulkhead").map((p) => ({ x: p.x, y: p.y, lamp: lampOfProp(map, p.id) }));
    this.awnings = awningSpots(game.sim.map);
    this.edges = dripSources(game.sim.map);
    // Every event the sim emits (the cue handlers list them all): a hand-kept list fell behind once, and the
    // bang's ringing (it comes with the `deafened` status) and the crouch's rustle (`stance`) were never heard.
    const events = game.sim.events;
    for (const type of CUE_EVENTS) this.off.push(events.on(type, (payload, at) => this.onEvent(type, payload, at)));
  }

  detach(): void {
    this.announcer.reset();
    for (const off of this.off) off();
    this.off = [];
    this.game = null;
  }

  /** Create / resume the context (first user gesture, or the debug API). */
  unlock(): void {
    this.core.unlock();
  }

  /**
   * The game stands still (paused, its tab hidden), or goes on: the world's clock stops and starts with it. `away`:
   * the page itself is out of sight — the interface's sound rests too (under a pause it goes on: audio/ui-bus.ts).
   */
  hold(held: boolean, away = false): void {
    this.core.hold(held, away);
  }

  /**
   * The match ends: it hears no more of the sim, every loop it kept is stopped, and its mix is cut from the engine's
   * output — no voice, loop, tail or sound scheduled ahead (a far bang yet to arrive, thunder on its way) is heard
   * again. The engine goes on for the next match, unless it was this director's own: then it is closed.
   */
  dispose(): void {
    this.detach();
    this.spins.stopAll();
    this.engines.stopAll();
    this.beams.stopAll();
    this.drones.stopAll();
    this.vehicles.stopAll();
    this.fires.stopAll();
    this.modeLoops.stopAll();
    this.beaconLoops.dispose();
    this.deployables.dispose();
    this.buildLoops.dispose();
    this.statusSounds.clear();
    this.breaths.clear();
    this.work.clear();
    this.builds.clear();
    this.flybys.reset();
    this.ambience.stop();
    this.ringing.stop();
    this.weather.stop();
    this.lastShot.clear();
    this.muzzles.clear();
    this.legs.clear();
    this.core.cut();
    if (this.ownCore) this.core.close();
  }

  // ------------------------------------------------------------------ CueWorld
  floorSurface(x: number, y: number) {
    const map = this.game?.sim.map;
    return map ? map.floorSurface(Math.floor(x), Math.floor(y)) : "sand";
  }

  soldierAt(id: number): Point | null {
    return this.game?.sim.soldier(id) ?? null;
  }

  dummyAt(id: number): Point | null {
    const d = this.game?.sim.world.get(id);
    return d?.kind === DUMMY.id ? d : null;
  }

  random(): number {
    return Math.random();
  }

  muzzleOf(id: number): Point | null {
    return this.heard.from(id) ?? this.muzzles.get(id) ?? null;
  }

  legOf(id: number): RoundLeg | undefined {
    return this.heard.from(id) ? undefined : this.legs.of(id);
  }

  /** The local player sees this ping: it is theirs, or their side's (sim/pings.ts `pingSeenBy`). */
  seesPing(e: SimEventMap["ping"]): boolean {
    const st = this.game?.sim.state;
    const me = st ? ownSoldier(this.game!.sim, this.localId) : undefined;
    return !!st && !!me && pingSeenBy(st, me, { by: e.soldierId, team: e.team });
  }

  /** The local player is soldier `id`, or of its side (`team`, its team then): what is its side's to hear (the pings' rule). */
  onSide(id: number, team: number): boolean {
    const st = this.game?.sim.state;
    const me = st ? ownSoldier(this.game!.sim, this.localId) : undefined;
    return !!st && !!me && pingSeenBy(st, me, { by: id, team });
  }

  /** The local eye sees soldier `id` now: the fog of war's rule (client/visibility.ts). */
  seesSoldier(id: number): boolean {
    const game = this.game;
    const s = game?.sim.soldier(id);
    return !!game && !!s && game.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id);
  }

  teamOf(id: number): number | null {
    return this.game?.sim.soldier(id)?.team ?? null;
  }

  /** The definition entity `id` is of (a bag's, a safe's), or null. */
  defOf(id: number): string | null {
    const def = (this.game?.sim.world.get(id) as { def?: unknown } | undefined)?.def;
    return typeof def === "string" ? def : null;
  }

  /** The seconds of fuse left of bomb entity `id` (what the client knows of it), or null. */
  fuseLeft(id: number): number | null {
    const e = this.game?.sim.world.get(id) as { until?: unknown } | undefined;
    return typeof e?.until === "number" && e.until >= 0 ? Math.max(0, e.until - (this.game?.sim.state.time ?? 0)) : null;
  }

  /** The lamps on `circuits`: where each hangs, and whether it burns now. */
  lampsOn(circuits: string): LampSpot[] {
    const sim = this.game?.sim;
    if (!sim) return [];
    const lamps = mapLamps(sim.map);
    return lampsOn(sim.map, circuits).map((i) => ({ x: lamps[i]!.x, y: lamps[i]!.y, z: lamps[i]!.z, lit: lampLit(sim.state, i) }));
  }

  // -------------------------------------------------------------------- events
  private onEvent<K extends SimEventType>(type: K, payload: SimEventMap[K], at?: EventStamp): void {
    this.events++;
    if (type === "reset") return this.reset();
    if (type === "mode" && this.game && this.announcer.handle(payload as SimEventMap["mode"], this.game)) this.counts.announcer = (this.counts.announcer ?? 0) + 1;
    if (type === "leave") {
      this.lastShot.delete((payload as SimEventMap["leave"]).soldierId);
      this.muzzles.delete((payload as SimEventMap["leave"]).soldierId);
      this.legs.forget((payload as SimEventMap["leave"]).soldierId);
      return;
    }
    // Heard and not seen (a server's filter: sim/interest/): the event it is the sound of is followed like any other —
    // a beam's hum, a saw's bite —; its cues come from where it was heard (audio/cues.ts).
    if (type === "heard") {
      const heard = payload as SimEventMap["heard"];
      if (heard.of !== "heard") this.follow(heard.of as SimEventType, heard.event as SimEventMap[SimEventType]);
    } else this.follow(type, payload, at);
    if (!this.core.ready || !this.game) return;
    this.localId = this.game.localId;
    this.cues.length = 0;
    cuesOf(type, payload, this, this.cues);
    for (const cue of this.cues) this.play(cue);
  }

  /**
   * What the director keeps of an event besides its cues: where a muzzle was, a round's leg, a loop's beat. `at`: the
   * event's stamp, where it has one of its own (the event a `heard` is the sound of has none).
   */
  private follow<K extends SimEventType>(type: K, payload: SimEventMap[K], at?: EventStamp): void {
    if (type === "bullet") this.legs.onBullet(payload as SimEventMap["bullet"]);
    // Through a portal (the portal gun): a rocket flies a new way, and may pass the listener after all.
    if (type === "transit") this.flybys.forget((payload as SimEventMap["transit"]).id);
    if (type === "shot") {
      const e = payload as SimEventMap["shot"];
      // (A shot seen by its place alone names nobody — a server's word, sim/interest/ —: nobody's muzzle is kept.)
      if (e.soldierId >= 0) {
        this.muzzles.set(e.soldierId, { x: e.x, y: e.y });
        this.legs.forget(e.soldierId);
        // (Its stamp says when the client's own prediction said it: what the round struck comes later — client/tracer.ts.)
        this.heard.onShot(e.soldierId, at);
      }
      // Only a spinning gun's own rounds drive its roar: a rifle fired with a minigun slung must not sound like one.
      if (spinVoiceOf(e.weapon)) this.spins.onShot(e.soldierId, this.game?.sim.state.time ?? 0);
    }
    // A shot heard and not seen (a `sound`: sim/sounds.ts), put to a body the ear knows: a spinning gun's rounds drive
    // that body's roar as the shot itself would — its loop is the only voice such a gun's fire has.
    if (type === "sound") {
      const e = payload as SimEventMap["sound"];
      this.heard.onSound(e);
      if (e.of === "shot" && e.by >= 0 && e.item !== undefined && spinVoiceOf(e.item)) this.spins.onShot(e.by, this.game?.sim.state.time ?? 0);
    }
    // A running saw's teeth in a body or a wall: its engine bogs and chatters.
    if (type === "hit" || type === "impact") this.bite(type, payload as SimEventMap["hit"] | SimEventMap["impact"]);
    // A beam on (Phase 4): its loops hear where it starts and ends, and what it burns.
    if (type === "beam") {
      const e = payload as SimEventMap["beam"];
      this.beams.onBeam(e.soldierId, this.game?.sim.state.time ?? 0, e.item, e.hop, e.x0, e.y0, e.x1, e.y1, e.end);
    }
    if (type === "stream") {
      const e = payload as SimEventMap["stream"];
      this.fires.onStream(e.soldierId, this.game?.sim.state.time ?? 0, e.mountId === undefined ? undefined : { id: e.mountId, item: e.item, x: e.x, y: e.y });
    }
  }

  /** Place and play one cue (events, and the debug `play`). */
  play(cue: Cue): Voice | null {
    this.cueCount++;
    const simTime = this.game?.sim.state.time ?? 0;
    const at = this.core.start + this.clock.offset(simTime);
    if (cue.name === "tinnitus") {
      this.deafen(cue, at);
      return null;
    }
    if (!this.gate.pass(cue, simTime)) return null;
    const p = this.placement;
    // Slow motion slows what a cue waits for (the tracer, the fall): its delay is game time.
    const delay = realDelay(cue.delay, this.game?.settings.slowMotion ?? 1);
    if (!cue.positional) placeDirect(p, delay, cue.pan);
    else {
      // Heard through a portal (the portal gun): from behind the near end's face, when that way is open and shorter.
      // A signal placed in the world (a ping) is never muffled by walls.
      const info = CUE_INFO[cue.name];
      const blocked = !info.open && this.blocked(cue);
      const through = this.throughPortal(cue, blocked);
      const x = through ? through.x : cue.x;
      const y = through ? through.y : cue.y;
      if (!place(p, x, y, this.lx, this.ly, this.viewWidth, info.reach, through ? false : blocked, delay, this.muffleOf(cue, info, blocked))) {
        this.culled++;
        return null;
      }
    }
    const room = cue.echo && this.rooms ? this.rooms.at(cue.x, cue.y) : null;
    const v = playCue(this.core, cue, p, room, at);
    if (!v) return null;
    // A running step on wet, open ground splashes; in lying snow it crunches (weather round).
    const ground = this.game?.weather.ground;
    if (cue.name === "step" && ground && !this.game!.sim.map.isCovered(Math.floor(cue.x), Math.floor(cue.y))) {
      if (ground.snowCover > 0.3) this.weather.crunch(v, ground.snowCover);
      else if (ground.wet > 0.1) this.weather.splash(v, splashLevel(ground.wet, ground.puddles), ground.puddles);
    }
    this.count(cue);
    if (cue.name === "shot" && cue.source >= 0) this.duckTail(cue.source, v);
    // An alarm's siren steps back under whatever sounds (audio/mode-loops.ts).
    this.modeLoops.heard(p.gain * cue.gain);
    return v;
  }

  /**
   * Where a cue is heard through a linked pair of portals (audio/portal-hearing.ts): the way through when it is open
   * and the direct way is walled off (`blocked`) or longer; else null.
   */
  private throughPortal(cue: Cue, blocked: boolean): Point | null {
    const sim = this.game?.sim;
    if (!sim) return null;
    const pairs = links(sim.world);
    if (pairs.length === 0) return null;
    const at = this.portalPoint;
    if (!heardThrough(sim.map, pairs, this.lx, this.ly, cue.x, cue.y, Math.max(MIN_SOURCE_Z, cue.z), at)) return null;
    if (!blocked && Math.hypot(at.x - this.lx, at.y - this.ly) >= Math.hypot(cue.x - this.lx, cue.y - this.ly)) return null;
    return at;
  }

  /**
   * How the walls between muffle `cue` (`blocked`: some stand there): the one muffle of any wall, or — a narrow, high
   * tone (CUE_INFO `through`: the bomb's beep) — its own low-pass, at the share the hearing rule leaves through them.
   */
  private muffleOf(cue: Cue, info: CueInfo, blocked: boolean): Readonly<Muffle> {
    const own = info.through;
    const map = this.game?.sim.map;
    if (!blocked || !own || !map || (own.variant !== undefined && own.variant !== cue.variant)) return WALL_MUFFLE;
    this.muffle.cutoff = own.cutoff;
    this.muffle.gain = soundThrough(map, cue.x, cue.y, this.lx, this.ly);
    return this.muffle;
  }

  /** A wall stands between the sound and the listener's ears (the sim's 3D line through the height field). */
  private blocked(cue: Cue): boolean {
    const map = this.game?.sim.map;
    if (!map) return false;
    // Tiles only: sound bends round a palm's trunk or a pole.
    return !clearLine(map, cue.x, cue.y, Math.max(MIN_SOURCE_Z, cue.z), this.lx, this.ly, EYE_HEIGHT, TILES_ONLY);
  }

  /**
   * Deafened by a bang: the ears shut and ring once it (at the cue's point,
   * the flash) has reached them — the bang itself is heard whole. Every
   * frame after, `update` follows the deafness as it holds and fades.
   */
  private deafen(cue: Cue, at: number): void {
    const arrive = at + distanceDelay(Math.hypot(cue.x - this.lx, cue.y - this.ly)) + EARS_SHUT_AFTER;
    // A weaker second bang does not lift a stronger first one (the sim keeps the larger deafness).
    const me = this.game ? this.local(this.game) : null;
    const amount = Math.max(cue.amount, me ? deafness(me) : 0);
    this.ringing.start(amount, arrive);
    this.core.setMuffle(Math.min(1, amount * MUFFLE_PER_DEAF), arrive, EARS_SHUT_AFTER);
    this.count(cue);
  }

  private duckTail(soldierId: number, v: Voice): void {
    const prev = this.lastShot.get(soldierId);
    // A stolen tail is already fading to nothing: ducking it would bring it back.
    if (prev && !prev.stolen) {
      const g = prev.out.gain;
      g.setTargetAtTime(g.value * TAIL_DUCK, v.t, 0.03);
    }
    this.lastShot.set(soldierId, v);
  }

  /** Played sounds by name, and by name:weapon and name@surface (the audio scenario checks them). */
  private count(cue: Cue): void {
    const c = this.counts;
    c[cue.name] = (c[cue.name] ?? 0) + 1;
    if (cue.weapon) c[`${cue.name}:${cue.weapon}`] = (c[`${cue.name}:${cue.weapon}`] ?? 0) + 1;
    if (cue.surface) c[`${cue.name}@${cue.surface}`] = (c[`${cue.name}@${cue.surface}`] ?? 0) + 1;
  }

  private reset(): void {
    this.announcer.reset();
    this.statusSounds.clear();
    this.breaths.clear();
    this.work.clear();
    this.builds.clear();
    this.modeLoops.quiet();
    this.beaconLoops.stopAll();
    this.flybys.reset();
    this.core.stopAll();
    this.deployables.stop();
    this.buildLoops.stop();
    this.spins.stopAll();
    this.engines.stopAll();
    this.beams.stopAll();
    this.vehicles.stopAll();
    this.fires.stopAll();
    this.ringing.stop();
    this.core.setMuffle(0);
    this.lastShot.clear();
    this.muzzles.clear();
    this.legs.clear();
    this.heard.turn();
    this.gate.reset();
    this.clock.reset();
  }

  /**
   * The mix the beds and the loops were made into is gone (the engine's guard cut it: audio/guard.ts): each is let go
   * — stopped where it was, in a mix nobody hears — and starts again in the fresh one as the frame follows the world.
   */
  private letGo(): void {
    this.spins.stopAll();
    this.engines.stopAll();
    this.beams.stopAll();
    this.drones.stopAll();
    this.vehicles.stopAll();
    this.fires.stopAll();
    this.modeLoops.stopAll();
    this.beaconLoops.dispose();
    this.deployables.dispose();
    this.buildLoops.dispose();
    this.ambience.stop();
    this.ringing.stop();
    this.weather.stop();
    this.lastShot.clear();
  }

  // --------------------------------------------------------------------- frame
  /** Once per rendered frame: listener, volumes, flash muffle, ambience. No allocation. */
  update(): void {
    const game = this.game;
    this.heard.turn();
    if (!game) return;
    this.clock.mark(game.sim.state.time);
    const me = this.local(game);
    const alive = me !== null && me.alive;
    this.lx = alive ? me.x : game.camera.x;
    this.ly = alive ? me.y : game.camera.y;
    this.viewWidth = game.camera.viewHeight * game.aspect();
    if (!this.core.ctx) return;
    // The guard's look at the master chain: a fault healed cut the mix every loop here was made into.
    const healed = this.core.watch();
    if (healed) this.letGo();
    applyVolumes(this.core, this.volumes, game.settings);
    this.announcer.follow(game.settings.volumeSfx);
    const deaf = me ? deafness(me) : 0;
    // (Still deaf after a restart: the ringing starts again with the beds.)
    if (healed) this.ringing.start(deaf);
    this.ringing.follow(deaf);
    this.core.setMuffle(Math.min(1, deaf * MUFFLE_PER_DEAF));
    if (!this.core.ready) return;
    reloadSounds.follow(this.core.ctx, game.settings.slowMotion); // (the reloads' clips: loaded once, slowed with the game)
    itemSounds.follow(this.core.ctx);
    if (!this.ambience.active) this.ambience.start();
    const map = game.sim.map;
    const sheltered = map.isCovered(Math.floor(this.lx), Math.floor(this.ly));
    ambienceMix(game.settings.timeOfDay, sheltered, lampHum(this.lx, this.ly, this.lamps, this.burns), this.mix);
    // The weather: the wind bed follows the one wind (sim/weather.ts), birds and crickets hush in rain and snow.
    const weather = game.weather.mix;
    windAt(game.sim.rules, game.sim.state.time, this.wind);
    weatherAmbience(this.mix, this.wind.speed, Math.max(weather.rain, weather.snow));
    this.ambience.update(this.mix);
    this.ambience.gusts(this.wind.speed, this.wind.gust);
    this.deployables.update(game, this.lx, this.ly, (cue) => this.play(cue));
    this.buildLoops.update(game, this.lx, this.ly);
    // The rain where the listener stands (under a roof: drumming on it, the rain outside muffled), drips off the
    // roofs nearby, and snow's hush on everything.
    const w = game.weather;
    weatherSoundMix(weather.rain, weather.snow, w.drain, sheltered ? 1 : 0, nearest(this.awnings, this.lx, this.ly), nearest(this.edges, this.lx, this.ly), w.ground.snowCover, this.weatherMix);
    this.weather.update(this.weatherMix);
    this.core.setHush(this.weatherMix.hush);
    this.thunder(game);
    // The spinning guns: each loop follows its gun's spin and fire, and its gunner.
    const now = this.core.now;
    const dt = Math.min(0.1, Math.max(0, now - this.lastFrame));
    this.lastFrame = now;
    this.spins.follow(game.sim.state.soldiers, game.sim.state.time, this.lx, this.ly, this.viewWidth, this.wallBetween, dt, spinVoiceOf);
    // The drones' rotors, the nearest few (and its own pilot's, faintly, over the feed).
    this.drones.follow(droneSounds(game.sim, game.localId), this.lx, this.ly, this.viewWidth, sheltered);
    this.followVehicles(game, dt);
    // What statuses sound like on the bodies, and the local player's mask (P7d, Phase 6).
    if (!game.paused) this.statusSounds.follow(game.sim.state.soldiers, me, this.lx, this.ly, dt, this.playCue);
    if (!game.paused) this.breaths.follow(game.sim.state.soldiers, me, this.lx, this.ly, dt, this.playCue);
    // Hands at work on a lock (Heist); the mode's own loops: its night's bed, its alarm's siren.
    if (!game.paused) this.work.follow(game.sim.state.soldiers, game.localId, this.lx, this.ly, dt, this.playCue);
    // Builders at work: a blow of the wrench on its beat (Buildings).
    if (!game.paused) this.builds.follow(game.sim.state.soldiers, this.buildingDef, game.localId, this.lx, this.ly, dt, this.playCue);
    this.modeLoops.follow(game, this.lx, this.ly, this.viewWidth, this.wallBetween, dt, sheltered);
    if (!game.paused) this.beaconLoops.follow(game, this.lx, this.ly, this.viewWidth, this.wallBetween, this.playCue);
    // What burns: the fires' roar and crackle, the flamethrowers' pilots and roar (Phases 4–5).
    if (!game.paused) this.fires.follow(game, this.lx, this.ly, this.viewWidth, this.wallBetween, dt, this.playCue);
    this.flybys.update(game.sim.world, this.lx, this.ly, alive ? game.localId : -1, this.playCue);
    this.engines.follow(game.sim.state.soldiers, game.sim.state.time, this.lx, this.ly, this.viewWidth, this.wallBetween, engineVoiceOf);
    this.beams.follow(game.sim.state.time, this.lx, this.ly, this.viewWidth, this.wallBetween, beamVoiceOf);
  }

  /** A blow from a running saw (its fire style's `continuous`): its engine hears what the teeth are in. */
  private bite(type: "hit" | "impact", e: SimEventMap["hit"] | SimEventMap["impact"]): void {
    const source = "source" in e ? e.source : e.weapon;
    if (!strikesOnAndOn(source)) return;
    const by = "attackerId" in e ? e.attackerId : e.soldierId;
    this.engines.onBite(by, type === "hit" ? "flesh" : "wall", this.game?.sim.state.time ?? 0);
  }

  /** Each vehicle's engine, skid and horn (audio/vehicle-loops.ts), from the sim; nothing allocated once warm. */
  private followVehicles(game: ClientContext, dt: number): void {
    const list = game.sim.world.all(VEHICLE);
    const sounds = this.vehicleSounds;
    sounds.length = 0;
    this.vehicleDefs.clear();
    for (let i = 0; i < list.length; i++) {
      const e = list[i] as Known<VehicleEntity>;
      const pool = this.vehicleSoundPool;
      const s = pool[i] ?? (pool[i] = { id: 0, x: 0, y: 0, speed: 0, throttle: 0, slip: 0, horn: false, running: false, top: 1 });
      s.id = e.id;
      s.x = e.x;
      s.y = e.y;
      s.speed = forwardSpeed(e);
      s.throttle = e.throttle;
      s.slip = e.slip;
      s.horn = e.horn;
      s.running = e.engine; // (as switched: sim/vehicles/switches.ts — off, it is silent)
      s.top = VEHICLES.get(e.def).drive.top;
      s.surface = this.floorSurface(e.x, e.y);
      sounds.push(s);
      this.vehicleDefs.set(e.id, e.def);
    }
    if (game.paused) for (const s of sounds) s.running = s.horn = false;
    this.vehicles.follow(sounds, (id) => VEHICLE_LOOKS.find(this.vehicleDefs.get(id) ?? ""), this.lx, this.ly, this.viewWidth, this.wallBetween, dt);
  }

  /** The definition of the building entity `id` (null: gone, or no building). */
  private readonly buildingDef = (id: number): string | null => {
    const e = this.game?.sim.world.get(id);
    return e && e.kind === BUILDING.id ? (e as Known<BuildingEntity>).def : null;
  };

  /** A wall between (x, y) (a gunner, its gun at the hip) and the listener's ears. */
  private readonly wallBetween = (x: number, y: number): boolean => {
    const map = this.game?.sim.map;
    return map ? !clearLine(map, x, y, SPIN_Z, this.lx, this.ly, EYE_HEIGHT, TILES_ONLY) : false;
  };

  /** Each new lightning strike's thunder, delayed by its distance (343 m/s; slow motion stretches the wait). */
  private thunder(game: ClientContext): void {
    const strikes = game.weather.lightning.strikes;
    for (let i = 0; i < strikes.length; i++) {
      const s = strikes[i]!;
      if (s.id <= this.lastStrike) continue;
      this.lastStrike = s.id;
      const since = game.weather.lightning.time - s.at;
      const wait = realDelay(Math.max(0, distanceDelay(s.distance) - since), game.settings.slowMotion);
      this.weather.thunder(this.core.start + wait, s.distance, s.strength, Math.cos(s.angle) * 0.7);
    }
  }

  /** The local soldier, found without allocating (sim.soldier() takes a closure). */
  private local(game: ClientContext): KnownSoldier | null {
    for (const s of game.sim.state.soldiers) if (s.id === game.localId) return s;
    return null;
  }

  // --------------------------------------------------------------------- debug
  /** Play a catalogued sound (all its cues) `distance` m to the right of the listener, or at (x, y). */
  playNamed(name: string, x?: number, y?: number): boolean {
    const spec = soundByName(name);
    if (!spec || !this.core.ready) return false;
    const sx = x ?? this.lx + (spec.distance ?? 3);
    const sy = y ?? this.ly;
    let ok = false;
    for (const { at, cue } of spec.cues) {
      // Debug plays are always heard: a priority voice, like the local player's own sounds.
      const full = makeCue(cue.name, sx, sy, { local: true, ...cue, x: sx, y: sy, delay: (cue.delay ?? 0) + at });
      ok = this.play(full) !== null || cue.name === "tinnitus" || ok;
    }
    return ok;
  }

  stats(): AudioStats {
    const b = this.core.budget;
    const guard = this.core.guarded;
    return {
      state: this.core.state,
      events: this.events,
      cues: this.cueCount,
      culled: this.culled,
      played: { ...this.counts },
      voices: b.active(this.core.now),
      admitted: b.stats.admitted,
      stolen: b.stats.stolen,
      dropped: b.stats.dropped,
      muffle: this.core.muffled,
      ringing: this.ringing.active,
      ambience: this.ambience.active,
      rooms: this.rooms?.size ?? 0,
      sources: this.core.sources,
      time: this.core.now,
      siren: this.modeLoops.sounding,
      duck: this.modeLoops.duck,
      restarts: guard.restarts,
      fault: guard.first,
      lastFault: guard.last,
      silenced: guard.silenced,
    };
  }

  /** The echo pattern heard at (x, y) (debug). */
  room(x: number, y: number) {
    return this.rooms?.at(x, y) ?? null;
  }
}
