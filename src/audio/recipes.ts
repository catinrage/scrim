/**
 * Every cue's recipe, and `playCue`: place a cue's voice (distance, walls,
 * pan), claim it from the voice budget, synthesize it and add its wall
 * echoes. Shared by the live director and the offline WAV renderer.
 */
import { CUE_INFO, type Cue, type CueName } from "./cues";
import type { RoomEcho } from "./echoes";
import type { AudioCore, Voice } from "./engine";
import type { Placement } from "./spatial";
import { cycle, dryfire, draw, reload, shot } from "./synth-guns";
import { block, swing } from "./synth-melee";
import { charge, toggle } from "./synth-mechanics";
import { overheat as steam } from "./synth-heavy";
import { vent } from "./synth-laser";
import { lookOf } from "../client/looks";
import { portal } from "./synth-portal";
import { boom, flare, mine, minePop } from "./synth-deployables";
import { mortar, whistle } from "./synth-mortar";
import { breath, cough, crackle, equip, heartbeat } from "./synth-equipment";
import { flyby, launch } from "./synth-launchers";
import { drone } from "./synth-drone";
import { bounce, cloud, debris, explode, flashbang, pin, throwSound } from "./synth-grenades";
import { clang, crash, ignite, shutdown, starter, wreck } from "./synth-vehicles";
import { shatter, torch, vent as gasVent } from "./synth-fire";
import { taser } from "./synth-taser";
import { ping } from "./synth-ping";
import { frost } from "./synth-frost";
import { door, rattle, switchSound } from "./synth-fixtures";
import { cuffs, lamp, lock, loot, power, radio, safe } from "./synth-heist";
import { sting, suspicion } from "./synth-stings";
import { field } from "./synth-field";
import { warp } from "./synth-warp";
import { water } from "./synth-water";
import { thunder } from "./synth-thunder";
import { gust } from "./synth-gust";
import { build } from "./synth-build";
import { call, meteor } from "./synth-call";
import { leech } from "./synth-leech";
import { reflect } from "./synth-reflect";
import { dark } from "./synth-light";
import { sun } from "./synth-light";
import { veil } from "./synth-light";
import { bell } from "./synth-bell";
import { whisper } from "./synth-whisper";
import { scream } from "./synth-scream";
import { wisp } from "./synth-light";
import { raise } from "./synth-raise";
import { hedge } from "./synth-hedge";
import { bomb } from "./synth-strike";
import { armour } from "./synth-armour";
import { flag } from "./synth-ctf";
import { clip } from "./synth-clip";
import { beacon } from "./synth-beacon";
import { dread, hollow } from "./synth-nightfall";
import type { Recipe } from "./synth-kit";
import { reloadSounds } from "./reload-sounds";
import { itemSounds } from "./item-sounds";
import {
  bodyHit,
  casing,
  death,
  drop,
  dummyFall,
  dummyHit,
  dummyUp,
  flashlight,
  hitMarker,
  hurt,
  impact,
  pickup,
  ricochet,
  rustle,
  scope,
  step,
  whizz,
} from "./synth-world";

/** The ringing is not a one-shot: the director's `Ringing` plays it. */
export type OneShot = Exclude<CueName, "tinnitus">;

export const RECIPES: Readonly<Record<OneShot, Recipe>> = {
  shot,
  cycle,
  casing,
  melee: swing,
  impact,
  ricochet,
  bodyHit,
  dummyHit,
  hitMarker,
  hurt,
  whizz,
  reload,
  draw,
  dryfire,
  pickup: (c, out, t, cue) => { if (!itemSounds.schedule(c, out, t, cue)) pickup(c, out, t, cue); },
  drop: (c, out, t, cue) => { if (!itemSounds.schedule(c, out, t, cue)) drop(c, out, t, cue); },
  scope,
  flashlight,
  pin,
  throw: throwSound,
  bounce,
  explode,
  debris,
  flashbang,
  cloud,
  death,
  dummyFall,
  dummyUp,
  step,
  rustle,
  charge,
  toggle,
  block,
  // An overheat, as its look says: the minigun's steam, a laser's vent (Phase 4).
  overheat: (c, out, t, cue) => (lookOf(cue.weapon)?.sound.overheat === "vent" ? vent : steam)(c, out, t, cue),
  portal,
  // appended (the emplacements)
  mortar,
  whistle,
  equip,
  breath,
  crackle,
  cough,
  heartbeat,
  mine: (c, out, t, cue) => { if (!itemSounds.schedule(c, out, t, cue)) mine(c, out, t, cue); },
  minePop,
  flare,
  boom,
  launch,
  flyby,
  // appended (the drone)
  drone,
  clang,
  crash,
  ignite,
  wreck,
  // appended (Phases 4–5: fire and gas)
  torch,
  shatter,
  vent: gasVent,
  // appended (Phase 4: the taser)
  taser,
  // appended (team pings)
  ping,
  // appended (Phase 5: the freeze grenade)
  frost,
  // appended (Heist's world pieces: doors, switches, the noise maker)
  door,
  switch: switchSound,
  rattle: (c, out, t, cue) => { if (!itemSounds.schedule(c, out, t, cue)) rattle(c, out, t, cue); },
  // appended (Heist's sound and stings)
  lock,
  safe,
  loot,
  cuffs: (c, out, t, cue) => { if (!itemSounds.schedule(c, out, t, cue)) cuffs(c, out, t, cue); },
  lamp,
  power,
  radio,
  suspicion,
  sting,
  // appended (jumps)
  warp,
  field,
  // appended (surfaces: an orb of water, a fire hissing out)
  water,
  // appended (the elements: a bolt of lightning, where it lands, its arcs; a fan's beat)
  thunder,
  gust,
  build,
  // appended (what is called down out of the sky)
  call,
  meteor,
  // appended (a blade that drinks)
  leech,
  // appended (plates that reflect)
  reflect,
  // appended (light and shadow: a darkness)
  dark,
  // appended (light and shadow: a column of sunlight)
  sun,
  // appended (light and shadow: a veil)
  veil,
  // appended (sound made visible: a bell's toll and its echoes)
  bell,
  // appended (sound: a decoy's whisper)
  whisper,
  // appended (sound: a horn's scream, a thing batted back)
  scream,
  // appended (light and shadow: a spirit's orb)
  wisp,
  // appended (what is raised)
  raise,
  // appended (what an area raises)
  hedge,
  // appended (Strike's bomb)
  bomb,
  // appended (body armour)
  armour,
  // appended (an en-bloc clip thrown out: a Garand's ping)
  clip,
  // appended (Beacon: the lantern, the light's stings and ticks)
  beacon,
  // appended (Nightfall: a Hollow's shriek and breath, the night's stings)
  hollow,
  dread,
  // appended (Capture the Flag's stings)
  flag,
  // appended (the quad: a starter as someone takes the wheel)
  starter,
  // appended (a vehicle's engine switched off)
  shutdown,
};

/** Echo level of the loud cues (a shot's echoes a little under the shot). */
const ECHO_LEVEL = 0.9;
/** Beyond this distance (m) a sound brings fewer echo taps, and beyond ECHO_FAR none (cost; it is dark and far anyway). */
const ECHO_MID = 20;
const ECHO_FAR = 45;

/** The latest an echo tap can come back (s): the probe's radius out and back. */
const ECHO_TAIL = 0.2;

/**
 * Play one cue placed at `p`, with the echoes of `room` for cues that echo,
 * for an event happening at context time `at` (default: now). Returns the
 * voice, or null when the budget dropped it (or no context).
 */
export function playCue(core: AudioCore, cue: Cue, p: Placement, room: RoomEcho | null, at = core.start): Voice | null {
  if (cue.name === "tinnitus") return null;
  const info = CUE_INFO[cue.name];
  const enclosure = room?.enclosure ?? 0;
  // (All round the head where its info says so — somebody else's footstep —; the local player's own stays centred.)
  const around = info.around === true && cue.positional && !cue.local;
  // (A reload's recorded clips ring as long as its stage's last one: audio/reload-sounds.ts.)
  const dur = cue.name === "reload" ? Math.max(info.dur, reloadSounds.span(cue.weapon, cue.variant)) : info.dur;
  const v = core.channel(info.kind, p, { reverb: info.reverb, dur: dur + (room ? ECHO_TAIL : 0), priority: cue.local, around }, enclosure, at);
  if (!v) return null;
  RECIPES[cue.name](core, v.input, v.t, cue);
  if (cue.echo && room && room.taps.length > 0 && p.distance < ECHO_FAR) {
    core.echoes(v, room.taps, p, ECHO_LEVEL, p.distance > ECHO_MID ? 3 : room.taps.length);
  }
  return v;
}
