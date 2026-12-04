/**
 * The cue table (audio/cues.ts turns sim events into these): every cue's
 * name, what a cue carries, and how each is heard — its voice kind, its
 * reach, how long it rings, its reverb (`CUE_INFO`) —, what the mapping asks
 * of the world (`CueWorld`), and the one way a cue is made (`makeCue`).
 * Apart from the handlers, so a track's handlers (audio/cues-heist.ts) and
 * the handler table can both use it.
 *
 * APPEND ONLY: names and their entries.
 */
import type { RoundLeg } from "../client/tracer";
import type { SimEventMap } from "../sim/events";
import type { Surface } from "../sim/map-types";
import type { ItemId } from "../sim/items/types";
import type { Reach } from "./spatial";
import type { VoiceKind } from "./voices";

export type CueName =
  | "shot"
  | "cycle"
  | "casing"
  | "melee"
  | "impact"
  | "ricochet"
  | "bodyHit"
  | "dummyHit"
  | "hitMarker"
  | "hurt"
  | "whizz"
  | "reload"
  | "draw"
  | "dryfire"
  | "pickup"
  | "drop"
  | "scope"
  | "flashlight"
  | "pin"
  | "throw"
  | "bounce"
  | "explode"
  | "debris"
  | "flashbang"
  | "tinnitus"
  | "cloud"
  | "death"
  | "dummyFall"
  | "dummyUp"
  | "step"
  | "rustle"
  | "charge"
  | "toggle"
  // appended (Phase 4: a blow on a riot shield, audio/synth-melee.ts)
  | "block"
  | "overheat"
  | "portal"
  // appended (the emplacements: the mortar's thoomp, a shell's falling whistle)
  | "mortar"
  | "whistle"
  // appended (Phase 6 and P7d: equipment in use, and the statuses on bodies — audio/synth-equipment.ts)
  | "equip"
  | "breath"
  | "crackle"
  | "cough"
  | "heartbeat"
  // appended (Phase 5: the deployables — audio/synth-deployables.ts)
  | "mine"
  | "minePop"
  | "flare"
  | "boom"
  // appended (Phase 5: the launchers)
  | "launch"
  | "flyby"
  // appended (the drone: its launch, its clamp, its crash, its link dropping — audio/synth-drone.ts)
  | "drone"
  // appended (Phase 8: the vehicles — audio/synth-vehicles.ts): a round off a hull, a crash, fire catching, one going up
  | "clang"
  | "crash"
  | "ignite"
  | "wreck"
  // appended (Phases 4–5: fire and gas, audio/synth-fire.ts)
  | "torch"
  | "shatter"
  | "vent"
  // appended (Phase 4: the taser — audio/synth-taser.ts): its cartridge's pop, the current's clacks
  | "taser"
  // appended (team pings — audio/synth-ping.ts): a ping's chime at its spot, "too many pings" in the head
  | "ping"
  // appended (Phase 5: the freeze grenade — audio/synth-frost.ts): its burst, ice creaking on a body, the thaw's shatter
  | "frost"
  // appended (Heist's world pieces — audio/synth-fixtures.ts): a door's latch, creak and slam; a switch's click or a
  // breaker's clack; the noise maker's rattle
  | "door"
  | "switch"
  | "rattle"
  // appended (Heist's sound — audio/synth-heist.ts): a lock worked, a safe's bolts and its door, the loot bag, the
  // cuffs, a lamp going dark or catching, a building's power cut or back, a guard's handset
  | "lock"
  | "safe"
  | "loot"
  | "cuffs"
  | "lamp"
  | "power"
  | "radio"
  // appended (Heist's stings — audio/synth-stings.ts): a guard has noticed something; the alarm, its end, the win, the loss
  | "suspicion"
  | "sting"
  // appended (jumps — audio/synth-warp.ts): a soldier gone from one place and come out at another
  | "warp"
  // appended (forces — audio/synth-field.ts): a field that holds (a void pearl's pull), and its end
  | "field"
  // appended (surfaces — audio/synth-water.ts): an orb of water bursting; a fire hissing out
  | "water"
  // appended (the elements — audio/synth-thunder.ts): a bolt of lightning and its thunder, where it lands, its arcs
  | "thunder"
  // appended (the elements — audio/synth-gust.ts): a fan's beat and the rush of air it drives off
  | "gust"
  // appended (Buildings — audio/synth-build.ts): a builder's blows, a site laid, a building finished, struck, wrecked
  | "build"
  // appended (what is called down out of the sky — audio/synth-call.ts): the call itself, and what comes down
  | "call"
  | "meteor"
  // appended (a blade that drinks — audio/synth-leech.ts): the life torn out of a wound, and its wielder filled
  | "leech"
  // appended (plates that reflect — audio/synth-reflect.ts): a mirror's note as it throws something back; it breaking
  | "reflect"
  // appended (light and shadow — audio/synth-light.ts): a darkness breaking out, burnt through, burnt away
  | "dark"
  // appended (light and shadow): a column of sunlight coming down, and letting go
  | "sun"
  // appended (light and shadow): a veil settling over its wearer, and breaking
  | "veil"
  // appended (sound made visible — audio/synth-bell.ts): a bell's toll as its wave leaves, the note of each echo it leaves
  | "bell"
  // appended (sound: a decoy that speaks — audio/synth-whisper.ts): a stone's whisper as it wakes and as it falls silent
  | "whisper"
  // appended (sound: a horn's scream — audio/synth-scream.ts): the scream itself, and the slap of a thing it bats back
  | "scream"
  // appended (light and shadow): a spirit's orb let go, and settling over a head
  | "wisp"
  // appended (what is raised — audio/synth-raise.ts): the call over a body, it standing up, it falling apart
  | "raise"
  // appended (what an area raises — audio/synth-hedge.ts): a hedge growing, withering, burning away
  | "hedge"
  // appended (Strike's bomb — audio/synth-strike.ts): a beep of its fuse; the plant's tape, the defuse's cutters
  | "bomb"
  // appended (an en-bloc clip thrown out of a rifle — audio/synth-clip.ts): an M1 Garand's ping
  | "clip"
  // appended (Beacon — audio/synth-beacon.ts): the lantern catching and dying; the light's stings and its last ticks
  | "beacon"
  // appended (Nightfall — audio/synth-nightfall.ts): a Hollow's shriek as it rises, its breath close by; the night's stings
  | "hollow"
  | "dread"
  // appended (Capture the Flag's stings — audio/synth-ctf.ts): a flag taken, dropped, returned, captured
  | "flag"
  // appended (body armour — audio/synth-armour.ts): a piece put on or off, a blast vest's beeps
  | "armour"
  // appended (the quad — audio/synth-vehicles.ts): a starter cranking as someone takes the wheel
  | "starter"
  // appended (a vehicle's engine switched off — audio/synth-vehicles.ts): its note sagging away, a last shudder
  | "shutdown";

export interface Cue {
  name: CueName;
  x: number;
  y: number;
  z: number;
  /** False: heard in the head (hit marker, whizz, ringing), centred or panned by `pan`. */
  positional: boolean;
  /** Seconds after the event before it sounds (a casing falling, a body landing); distance delay comes on top. */
  delay: number;
  /** Level (1 = the recipe's nominal loudness). */
  gain: number;
  /** Made by the local player: a priority voice nobody else's sound may steal. */
  local: boolean;
  /** The item it is about (its look says how it sounds), null: none. */
  weapon: ItemId | null;
  surface: Surface | null;
  /** Recipe variant: reload stage, "slash" / "stab", "wall" / "floor", "kill", "rack"… */
  variant: string;
  /** Recipe parameter: impact speed, blind amount, smoke duration, damage. */
  amount: number;
  /** Pan of a non-positional cue (-1..1). */
  pan: number;
  /** Echo off the walls around it (shots and blasts). */
  echo: boolean;
  /** Soldier who made it (-1: none): a new shot ducks the same soldier's previous shot tail. */
  source: number;
  // appended (Phase 3: guns with modes)
  /** The mode its item was in (`ItemDef.modes`' index, as its shot says): its look's voice in that mode. */
  mode?: number;
}

export interface CueInfo {
  readonly kind: VoiceKind;
  readonly reach: Reach;
  /** Seconds it rings (voice budget). */
  readonly dur: number;
  /** Reverb send. */
  readonly reverb: number;
  /**
   * Seconds within which a second cue of this name is merged into the first
   * (twelve pellets on one body make one slap and one hit-marker tick).
   */
  readonly gap?: number;
  /** Heard over walls, never muffled by them (appended, team pings: a signal placed in the world, not a sound in it). */
  readonly open?: boolean;
  /**
   * Its gap merges only repeats of the same variant (appended, Buildings: one name, many sounds). A shell's pellets
   * on a building still make one knock — but that knock never swallows the break-up it brings on, nor one pad's
   * send-off the other's arrival.
   */
  readonly byVariant?: boolean;
  /**
   * A narrow, high tone that the one muffle of any wall (audio/spatial.ts WALL_CUTOFF: a 750 Hz low-pass) would erase
   * whole — a bomb's beeper (appended: its owner heard nothing one tile behind a wall). Through what stands between it
   * keeps its top up to `cutoff` (Hz), and loses what the hearing rule says the walls take of a sound
   * (sim/perception/hearing.ts `soundThrough`: a metre of sandstone a half, two walls a quarter, never under a fifth)
   * instead of the one wall's gain: muffled and quieter, fading with each wall, never lost (CS's C4). `variant`: only
   * that variant of the cue is such a tone (absent: every one).
   */
  readonly through?: { readonly cutoff: number; readonly variant?: string };
  /**
   * Placed all round the head, not only left and right (appended: footsteps are told by ear alone — the owner,
   * 2026-10-06): somebody else's is played through an HRTF panner from where it lies, the listener facing the
   * screen's top (audio/around.ts) — ahead and behind as well as either side. The local player's own stays centred.
   */
  readonly around?: boolean;
}

const r = (half: number, max: number): Reach => ({ half, max });

export const CUE_INFO: Readonly<Record<CueName, CueInfo>> = {
  shot: { kind: "shot", reach: r(9, 110), dur: 1.5, reverb: 0.3 },
  cycle: { kind: "foley", reach: r(2.5, 18), dur: 0.45, reverb: 0.15 },
  casing: { kind: "casing", reach: r(2, 14), dur: 0.5, reverb: 0.1 },
  melee: { kind: "foley", reach: r(3, 20), dur: 0.35, reverb: 0.1 },
  impact: { kind: "impact", reach: r(4, 40), dur: 0.45, reverb: 0.25 },
  ricochet: { kind: "impact", reach: r(6, 50), dur: 0.6, reverb: 0.3 },
  bodyHit: { kind: "body", reach: r(3.5, 30), dur: 0.3, reverb: 0.1, gap: 0.045 },
  dummyHit: { kind: "body", reach: r(3.5, 30), dur: 0.3, reverb: 0.15, gap: 0.015 },
  hitMarker: { kind: "ui", reach: r(1, 1), dur: 0.32, reverb: 0, gap: 0.04 },
  hurt: { kind: "ui", reach: r(1, 1), dur: 0.45, reverb: 0.05, gap: 0.06 },
  whizz: { kind: "whizz", reach: r(1, 1), dur: 0.3, reverb: 0.05, gap: 0.03 },
  reload: { kind: "foley", reach: r(2.5, 16), dur: 0.35, reverb: 0.1 },
  draw: { kind: "foley", reach: r(2.5, 16), dur: 0.5, reverb: 0.1 },
  dryfire: { kind: "foley", reach: r(2, 12), dur: 0.12, reverb: 0.05 },
  pickup: { kind: "foley", reach: r(2.5, 16), dur: 0.75, reverb: 0.1 },
  drop: { kind: "foley", reach: r(3, 20), dur: 0.75, reverb: 0.15 },
  scope: { kind: "ui", reach: r(1, 1), dur: 0.2, reverb: 0 },
  flashlight: { kind: "foley", reach: r(2, 10), dur: 0.12, reverb: 0.05 },
  pin: { kind: "grenade", reach: r(2.5, 16), dur: 0.4, reverb: 0.1 },
  throw: { kind: "grenade", reach: r(3, 18), dur: 0.35, reverb: 0.1 },
  bounce: { kind: "grenade", reach: r(4, 35), dur: 0.4, reverb: 0.2 },
  explode: { kind: "blast", reach: r(14, 160), dur: 3.2, reverb: 0.55 },
  debris: { kind: "grenade", reach: r(5, 45), dur: 2.4, reverb: 0.2 },
  flashbang: { kind: "blast", reach: r(12, 140), dur: 1.8, reverb: 0.5 },
  tinnitus: { kind: "ui", reach: r(1, 1), dur: 0, reverb: 0 },
  // A smoke cloud starting (the canister's pop and hiss): a big, long event of its own (blast voices), never crowded
  // out by the canister's bounces.
  cloud: { kind: "blast", reach: r(5, 40), dur: 4.6, reverb: 0.2 },
  death: { kind: "body", reach: r(4, 30), dur: 0.7, reverb: 0.15 },
  dummyFall: { kind: "body", reach: r(4, 30), dur: 0.7, reverb: 0.15 },
  dummyUp: { kind: "foley", reach: r(3, 20), dur: 0.5, reverb: 0.1 },
  // A running step, as CS's: clear to about 22 m, fading past 25, gone at 32 (where it is made out: SOUNDS.step
  // `audible`, sim/perception/hearing.ts — what a server sends) — and from all round the head.
  step: { kind: "step", reach: r(3, 32), dur: 0.25, reverb: 0.08, around: true },
  // The crouch round: cloth and kit shifting as a soldier goes down or stands up — soft, heard close by only.
  rustle: { kind: "foley", reach: r(1.5, 9), dur: 0.4, reverb: 0.05 },
  // The item mechanics (Phase 3): a revolver's hammer drawn back; a selector's click, a suppressor's thread and seat.
  charge: { kind: "foley", reach: r(2.5, 16), dur: 0.45, reverb: 0.08 },
  toggle: { kind: "foley", reach: r(2, 12), dur: 1.4, reverb: 0.05 },
  // (Phase 4) A round, a blade or a fist on a riot shield: a thunk and a ping (a shell's pellets make one); it breaking.
  block: { kind: "impact", reach: r(4, 40), dur: 0.9, reverb: 0.2, gap: 0.012 },
  // (the Phase 3 heavies) An overheat: the steam's hiss as the minigun locks, the relay's click as it frees.
  overheat: { kind: "foley", reach: r(4, 30), dur: 2.6, reverb: 0.1 },
  // The portal gun (audio/synth-portal.ts): a bolt fired, a portal opening, closing, fizzling, something passing through.
  portal: { kind: "grenade", reach: r(5, 42), dur: 1.1, reverb: 0.3 },
  // The mortar (audio/synth-mortar.ts): its thoomp carries across the valley; a shell's whistle is heard near where it lands.
  mortar: { kind: "blast", reach: r(12, 150), dur: 2.2, reverb: 0.5 },
  whistle: { kind: "grenade", reach: r(9, 48), dur: 2.4, reverb: 0.2 },
  // (Phase 6) An item in use (a bandage's rip, a medkit's zip, a crate's latch and rattle, a mask's rubber, night
  // vision's whine), close by only; a breath through the local player's mask and its heart, in the head; fire's
  // crackle on a body and a gassed soldier's cough (P7d's status sounds, audio/status-sounds.ts).
  equip: { kind: "foley", reach: r(2.5, 16), dur: 4.2, reverb: 0.06 },
  breath: { kind: "ui", reach: r(1, 1), dur: 1.4, reverb: 0 },
  crackle: { kind: "impact", reach: r(3, 24), dur: 0.35, reverb: 0.1 },
  cough: { kind: "body", reach: r(3, 22), dur: 0.7, reverb: 0.1 },
  heartbeat: { kind: "ui", reach: r(1, 1), dur: 0.45, reverb: 0 },
  // (Phase 5) A mine planted, armed, set off, struck; a detonator; a satchel's switch: small sounds, heard close by.
  // A bounding charge's pop carries; a flare's hiss and sputter; the weight under a big charge's blast carries far.
  mine: { kind: "foley", reach: r(3, 22), dur: 1.8, reverb: 0.1 },
  minePop: { kind: "grenade", reach: r(7, 55), dur: 0.7, reverb: 0.25 },
  flare: { kind: "foley", reach: r(4, 30), dur: 1.3, reverb: 0.12 },
  boom: { kind: "blast", reach: r(22, 220), dur: 3.6, reverb: 0.6 },
  // The launchers (Phase 5, audio/synth-launchers.ts): a rocket's whoosh-bang or a 40 mm's thunk, heard far as a shot is;
  // a rocket tearing past the listener (audio/flyby.ts).
  launch: { kind: "shot", reach: r(12, 140), dur: 2.4, reverb: 0.45 },
  flyby: { kind: "whizz", reach: r(6, 45), dur: 1.0, reverb: 0.15 },
  // The drone (audio/synth-drone.ts): its motors arming and spinning up, its clamp, its crash; small sounds, heard near.
  drone: { kind: "foley", reach: r(4, 36), dur: 1.3, reverb: 0.15 },
  // (Phase 8) A round ringing off a hull; a crash, heard far; fire catching in an engine; a vehicle going up.
  clang: { kind: "impact", reach: r(5, 45), dur: 0.45, reverb: 0.2, gap: 0.02 },
  crash: { kind: "impact", reach: r(8, 70), dur: 0.9, reverb: 0.3, gap: 0.12 },
  ignite: { kind: "blast", reach: r(6, 50), dur: 1.5, reverb: 0.2 },
  wreck: { kind: "blast", reach: r(16, 180), dur: 4, reverb: 0.6 },
  // (Phases 4–5: fire and gas) A Molotov's rag lit, a flamethrower's burst catching and let go; a bottle bursting into
  // flame (heard as a small blast); a gas canister's long hiss.
  torch: { kind: "foley", reach: r(4, 34), dur: 0.8, reverb: 0.12 },
  shatter: { kind: "blast", reach: r(8, 70), dur: 1.4, reverb: 0.35 },
  vent: { kind: "blast", reach: r(5, 40), dur: 6, reverb: 0.2 },
  // (Phase 4) The taser: its cartridge's pop, the current going in, a stunned body's clacks; heard close by.
  taser: { kind: "impact", reach: r(3.5, 32), dur: 0.8, reverb: 0.12 },
  // (team pings) A ping's chime, at its spot: quieter far off, heard across the map, never muffled by walls.
  ping: { kind: "ui", reach: r(30, 360), dur: 0.6, reverb: 0.05, gap: 0.05, open: true },
  // (Phase 5) The freeze grenade: its crack and hiss carry as a small blast's; ice creaking and breaking, heard nearer.
  frost: { kind: "blast", reach: r(7, 60), dur: 1.8, reverb: 0.3 },
  // (Heist's world pieces) A door: heard about as far as it is by the bots at a walk, much further slammed (its cue's
  // gain); a switch's click, close by; the noise maker's rattle, made to carry.
  door: { kind: "foley", reach: r(4, 34), dur: 0.9, reverb: 0.22 },
  switch: { kind: "foley", reach: r(2.5, 18), dur: 0.8, reverb: 0.1 },
  rattle: { kind: "grenade", reach: r(9, 70), dur: 1.9, reverb: 0.25 },
  // (Heist's sound) A lock worked: heard at arm's length, and by a guard who stands at the door. A safe's bolts and
  // its door carry through a room; a bag, the cuffs and a lamp's tick are small; a building's power dying is heard
  // across the yard; a guard's handset about as far as his step.
  lock: { kind: "foley", reach: r(1.8, 12), dur: 0.3, reverb: 0.06 },
  safe: { kind: "impact", reach: r(4, 34), dur: 1.2, reverb: 0.3 },
  loot: { kind: "foley", reach: r(3, 22), dur: 0.7, reverb: 0.1 },
  cuffs: { kind: "foley", reach: r(2.5, 18), dur: 0.8, reverb: 0.08 },
  lamp: { kind: "foley", reach: r(3, 22), dur: 0.75, reverb: 0.06 },
  power: { kind: "grenade", reach: r(10, 80), dur: 1.9, reverb: 0.35 },
  radio: { kind: "foley", reach: r(4, 30), dur: 1.2, reverb: 0.08, gap: 0.25 },
  // (Heist's stings) In the head. Two guards who notice the same noise make one sting.
  suspicion: { kind: "ui", reach: r(1, 1), dur: 0.8, reverb: 0.12, gap: 0.8 },
  sting: { kind: "ui", reach: r(1, 1), dur: 1.7, reverb: 0.14 },
  // (jumps) A seam torn open and shut, two places changing hands, time run back: heard as far as a portal's.
  warp: { kind: "grenade", reach: r(6, 50), dur: 1.4, reverb: 0.35 },
  // (forces) The air drawn out of a place for as long as a field holds, and let go: heard as far as a grenade's bounce carries and more.
  field: { kind: "grenade", reach: r(7, 55), dur: 3.6, reverb: 0.4 },
  // (surfaces) Water bursting where an orb of it lands: a small blast's slap and wash; a fire's steam as it goes out
  // (a dozen patches of flame put out in the same moment hiss once).
  water: { kind: "blast", reach: r(6, 50), dur: 1.7, reverb: 0.25, gap: 0.1 },
  // (the elements) A bolt's crack and its thunder carry as a heavy shot's; where it lands and its arcs, as a blow's.
  thunder: { kind: "shot", reach: r(14, 150), dur: 2.4, reverb: 0.5 },
  // (the elements) A fan's beat: a rush of air heard close by, about as far as a blade's swing and a little more.
  gust: { kind: "foley", reach: r(4, 30), dur: 0.7, reverb: 0.12 },
  // (Buildings) Hammering carries across a yard — a builder is heard at work —, as a round off a building and its
  // break-up do; a ratchet's clicks and a refusal's knock ride the same voice, quieter by their own levels. What a
  // building does (a gate's slide and clang, wire catching, a pad's hum and its jump) rides it too: each of its
  // variants merges by itself.
  build: { kind: "impact", reach: r(5, 46), dur: 1.4, reverb: 0.22, gap: 0.02, byVariant: true },
  // (calls) A scroll read and cast: heard about as far as a reload, its bell a little further. What comes down is
  // heard by everyone it could reach and more, for as long as it falls.
  call: { kind: "foley", reach: r(4, 34), dur: 1.7, reverb: 0.3 },
  meteor: { kind: "blast", reach: r(16, 120), dur: 3.4, reverb: 0.35 },
  // (a blade that drinks) A wet draw at the wound, a heartbeat at the wielder: heard about as far as a blow on a body.
  leech: { kind: "body", reach: r(3.5, 28), dur: 0.6, reverb: 0.14 },
  // (plates that reflect) A mirror's bright note: it carries as a blow on a shield does; a shell's pellets make one.
  reflect: { kind: "impact", reach: r(4.5, 44), dur: 1.3, reverb: 0.3, gap: 0.012 },
  // (light and shadow) A darkness breaking out of its lantern carries as a small blast does; its hiss as a light
  // burns it and the rush as it goes up, with it.
  dark: { kind: "blast", reach: r(7, 60), dur: 2.2, reverb: 0.4 },
  // (light and shadow) A column of sunlight coming down: heard across the yard, as a small blast is.
  sun: { kind: "blast", reach: r(9, 80), dur: 1.7, reverb: 0.4 },
  // (light and shadow) A veil breaking: cloth, heard only close by — nearer than a walking step carries.
  veil: { kind: "foley", reach: r(1.5, 8), dur: 1.1, reverb: 0.06 },
  // (sound made visible) A bell's toll: made to carry — it is heard as far as the noise it makes is (30 m) and well
  // beyond — and never muffled by a wall, as that noise is cut by none. Its echoes ride the same voice, quieter.
  bell: { kind: "grenade", reach: r(13, 90), dur: 4.4, reverb: 0.45, open: true },
  // (sound) A decoy's whisper as it wakes and fades: its owner's side's, small, heard about as far as a grenade's bounce.
  whisper: { kind: "foley", reach: r(4, 32), dur: 1.3, reverb: 0.2 },
  // (sound) A horn's scream carries as a blast's does, and echoes; what it bats back slaps on the same voice, quieter.
  scream: { kind: "blast", reach: r(14, 130), dur: 1.7, reverb: 0.5 },
  // (light and shadow) A spirit's orb: a small glassy voice, heard about as far as a grenade's pin and a little more.
  wisp: { kind: "foley", reach: r(4, 32), dur: 1.6, reverb: 0.3 },
  // (what is raised) A call over a body and the bones that answer it: heard about as far as a blow on a body, the
  // clatter of them falling a little further.
  raise: { kind: "foley", reach: r(4.5, 38), dur: 1.6, reverb: 0.3 },
  // (what an area raises) A hedge forcing its way up, or going: wood and leaves, heard across a yard.
  hedge: { kind: "foley", reach: r(5, 40), dur: 1.9, reverb: 0.18 },
  // (Strike's bomb) A beep made to carry — the fuse's: made out across a site and a street, and through the walls it
  // keeps its pitch (`through`: a 2.7 kHz tone the one wall muffle would erase) —; the keypad and the cutters, at arm's length.
  bomb: { kind: "grenade", reach: r(12, 70), dur: 0.3, reverb: 0.2, gap: 0.04, through: { cutoff: 3200, variant: "beep" } },
  // (body armour) A piece put on or off, at arm's length; a blast vest's beeps made to be heard across a room (they
  // are the warning).
  armour: { kind: "foley", reach: r(6, 44), dur: 0.9, reverb: 0.2 },
  // (an en-bloc clip) The spring steel's bright ring as the empty clip flies out, and its clatter where it lands: made
  // to carry further than a reload's foley — across a yard, the tell that a Garand is empty.
  clip: { kind: "foley", reach: r(5, 34), dur: 1.1, reverb: 0.2 },
  // (Beacon) The lantern catching and dying, heard across a yard; its stings and ticks are in the head (not placed).
  // Each variant merges by itself.
  beacon: { kind: "foley", reach: r(6, 46), dur: 1.4, reverb: 0.25, byVariant: true },
  // (Nightfall) A Hollow's shriek as it rises: heard as far as the sim says it is (sim/interest/event-classes.ts
  // RISE_SOUND, 44 m) and from all round the head — ahead and behind —, as a step is; its breath rides the same voice,
  // quieter, and is heard only close by (audio/breath-sounds.ts). The night's stings, in the head.
  hollow: { kind: "body", reach: r(7, 44), dur: 1.8, reverb: 0.35, around: true },
  dread: { kind: "ui", reach: r(1, 1), dur: 2.6, reverb: 0.2 },
  // (Capture the Flag's stings) In the head, as Heist's are: a capture's longest.
  flag: { kind: "ui", reach: r(1, 1), dur: 1.9, reverb: 0.14 },
  // (the quad) A starter cranking and the engine catching: a small sound, heard across a yard.
  starter: { kind: "foley", reach: r(5, 40), dur: 1.6, reverb: 0.18 },
  // An engine switched off: as far as its starter.
  shutdown: { kind: "foley", reach: r(5, 40), dur: 0.9, reverb: 0.18 },
};

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** What the mapping needs to know beyond the event itself. */
export interface CueWorld {
  readonly localId: number;
  floorSurface(x: number, y: number): Surface;
  soldierAt(id: number): Point | null;
  dummyAt(id: number): Point | null;
  /** 0..1 (ricochets are occasional); tests pass a fixed sequence. */
  random(): number;
  /**
   * Where `soldierId`'s last shot left the gun (null: unknown). What a bullet
   * strikes sounds when its tracer arrives there (client/tracer.ts), as the
   * effects show it — not at the instant sim bullet.
   */
  muzzleOf?(soldierId: number): Point | null;
  /** The leg out of a portal `soldierId`'s last round is on (the portal gun, client/tracer.ts); none: from the muzzle. */
  legOf?(soldierId: number): RoundLeg | undefined;
  /** The local player sees this ping (its side's: sim/pings.ts `pingSeenBy`); absent: every ping is heard. */
  seesPing?(e: SimEventMap["ping"]): boolean;
  // appended (Heist's sound: audio/cues-heist.ts)
  /** The local eye sees soldier `id` now (the fog of war's rule: client/visibility.ts); absent: it sees nobody. */
  seesSoldier?(id: number): boolean;
  /** The team soldier `id` is on (null: gone); absent: unknown. */
  teamOf?(id: number): number | null;
  // appended (sound made visible: audio/cues-sonic.ts)
  /** The local player is soldier `id`, or of its side (`team`: its team then) — the pings' rule (sim/pings.ts `pingSeenBy`); absent: everyone is. */
  onSide?(id: number, team: number): boolean;
  /** The definition entity `id` is of (a bag's, a safe's; null: gone, or it has none); absent: unknown. */
  defOf?(id: number): string | null;
  /** The lamps on the circuits a `lamp` event names: where each hangs, and whether it burns now; absent: none. */
  lampsOn?(circuits: string): readonly LampSpot[];
  // appended (Strike's bomb: audio/cues-strike.ts)
  /** The seconds of fuse left of bomb entity `id` (null: unknown, or it is gone); absent: unknown. */
  fuseLeft?(id: number): number | null;
  // appended (base war's units heard as the fight they are: audio/cues.ts `shooterOf`)
  /**
   * Entity `id` is a base-war unit (sim/units/), or a round one fired: a gun with no hands. Its blows are credited to
   * the player whose building sent it, but they are the fight's, never that player's own fire. Absent: none is.
   */
  byUnit?(id: number): boolean;
  /** Where base-war unit `id` stands (null: none — not a unit, or gone); absent: unknown. */
  unitAt?(id: number): Point | null;
}

/** A lamp, as the cues hear it: where its light hangs (m), and whether it burns. */
export interface LampSpot extends Point {
  readonly z: number;
  readonly lit: boolean;
}

/** A cue with defaults. */
export function makeCue(name: CueName, x: number, y: number, fields: Partial<Cue> = {}): Cue {
  return {
    name,
    x,
    y,
    z: 0,
    positional: true,
    delay: 0,
    gain: 1,
    local: false,
    weapon: null,
    surface: null,
    variant: "",
    amount: 0,
    pan: 0,
    echo: false,
    source: -1,
    ...fields,
  };
}
