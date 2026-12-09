import { describe, expect, test } from "bun:test";
import { CUE_INFO, RICOCHET_CHANCE, cuesFor, type Cue, type CueName, type CueWorld } from "../src/audio/cues";
import { RECIPES } from "../src/audio/recipes";
import type { SimEvent, SimEventMap, SimEventType } from "../src/sim/events";
import { ruleOf, soundReach } from "../src/sim/interest";
import { distanceGain, type Reach } from "../src/audio/spatial";
import { PING_HEARD } from "../src/ui/ui-events";

const ME = 1;
const BOT = 2;

function world(random = 0): CueWorld {
  return {
    localId: ME,
    floorSurface: (x) => (x < 10 ? "sand" : "stone"),
    soldierAt: (id) => (id === ME ? { x: 5, y: 5 } : id === BOT ? { x: 15, y: 5 } : null),
    dummyAt: (id) => (id === 0 ? { x: 20, y: 8 } : null),
    random: () => random,
  };
}

/** One sample of every event (the Record type makes this list exhaustive). */
const SAMPLES: { readonly [K in SimEventType]: SimEventMap[K] } = {
  spawn: { soldierId: BOT, team: 1, x: 15, y: 5, angle: 0 },
  step: { soldierId: BOT, x: 15, y: 5, foot: 0, surface: "stone", speed: 4.7, loud: true },
  shot: { soldierId: BOT, weapon: "carbine", x: 15, y: 5, z: 1.2, angle: 0, burst: 0, mag: 29 },
  bullet: { soldierId: BOT, weapon: "carbine", x0: 15, y0: 5, x1: 30, y1: 5, z: 1.2, tracer: false, end: "wall" },
  impact: { soldierId: BOT, weapon: "carbine", x: 30, y: 5, z: 1.2, nx: -1, ny: 0, nz: 0, surface: "stone", ricochet: false },
  hit: { targetId: BOT, targetKind: "soldier", attackerId: ME, source: "carbine", damage: 34, armourDamage: 0, hpLeft: 66, x: 15, y: 5, z: 1.2, angle: 0, headshot: false },
  death: { victimId: BOT, victimKind: "soldier", killerId: ME, source: "carbine", x: 15, y: 5, angle: 0, headshot: false },
  dummyReset: { dummyId: 0 },
  whizz: { soldierId: ME, shooterId: BOT, x: 5.4, y: 5, distance: 0.4 },
  dryfire: { soldierId: BOT, weapon: "carbine" },
  reload: { soldierId: BOT, weapon: "carbine", stage: "magOut" },
  switch: { soldierId: BOT, slot: 1, from: "carbine", to: "sidearm", drawTime: 0.4 },
  melee: { soldierId: BOT, heavy: false, angle: 0 },
  scope: { soldierId: ME, level: 1 },
  flashlight: { soldierId: BOT, on: true },
  pin: { soldierId: BOT, kind: "he" },
  throw: { soldierId: BOT, grenadeId: 1, kind: "he", lob: false, x: 15, y: 5, z: 1.2, vx: 10, vy: 0, vz: 4 },
  bounce: { grenadeId: 1, kind: "he", x: 20, y: 5, z: 0, nx: 0, ny: 0, nz: 1, surface: "stone", speed: 6 },
  rest: { grenadeId: 1, kind: "he", x: 21, y: 5, z: 0 },
  explode: { grenadeId: 1, ownerId: BOT, x: 21, y: 5, z: 0.06, radius: 4.5 },
  flash: { grenadeId: 2, ownerId: BOT, x: 21, y: 5, z: 0.06 },
  blind: { soldierId: ME, amount: 0.9, fromX: 21, fromY: 5 },
  smoke: { grenadeId: 3, smokeId: 0, x: 21, y: 5, radius: 3.5, duration: 16.25 },
  smokeEnd: { smokeId: 0 },
  drop: { soldierId: BOT, dropId: 0, weapon: "carbine", x: 15, y: 5, vx: 1, vy: 0 },
  pickup: { soldierId: BOT, dropId: 0, weapon: "carbine" },
  leave: { soldierId: BOT },
  control: { soldierId: BOT, fromId: ME },
  presence: { soldierId: BOT, name: "Bo", team: 0, what: "away" },
  reset: { seed: 1 },
  smokeCarve: { smokeId: 0, source: "bullet", ax: 18, ay: 5, bx: 24, by: 5, radius: 0.45, refill: 1.75 },
  push: { grenadeId: 1, targetKind: "drop", targetId: 0, x: 15, y: 5, z: 0, vx: 4, vy: 0, vz: 1.8 },
  entity: { entityId: 3, kind: "projectile", x: 15, y: 5, z: 1, owner: 1 },
  entityEnd: { entityId: 3, kind: "projectile", reason: "went-off" },
  stance: { soldierId: BOT, crouch: true, x: 15, y: 5 },
  status: { targetId: BOT, status: "burning", amount: 1, hold: 3, source: "world", by: -1 },
  statusEnd: { targetId: BOT, status: "burning", reason: "faded" },
  heal: { targetId: BOT, targetKind: "soldier", amount: 10, hpLeft: 60, source: "world" },
  tile: { tx: 12, ty: 5, hp: 0, broke: true, solid: 0, height: 0, wall: 0, flags: 2 },
  sighting: { team: 0, soldierId: BOT, seen: true, by: ME, x: 15, y: 5 },
  give: { soldierId: BOT, item: "longshot" },
  charge: { soldierId: BOT, item: "carbine", stage: "start" },
  overheat: { soldierId: BOT, item: "carbine", locked: true },
  busy: { soldierId: BOT, what: "consume", item: "carbine", state: "start", time: 2 },
  toggle: { soldierId: BOT, item: "carbine", what: "mode", mode: 1, on: false },
  use: { soldierId: BOT, item: "carbine" },
  deploy: { soldierId: BOT, item: "carbine", entityId: 9, kind: "pickup", x: 15, y: 5, z: 0, angle: 0 },
  detonate: { soldierId: BOT, item: "carbine", kind: "pickup", count: 1 },
  launch: { soldierId: BOT, projectileId: 77, def: "test-rocket", item: "test-launcher", x: 5, y: 5, z: 1.2, vx: 60, vy: 0, vz: 0 },
  incoming: { projectileId: 77, def: "test-shell", item: "test-mortar", ownerId: BOT, x: 12, y: 4, z: 0, eta: 1.5 },
  area: { areaId: 78, def: "smoke", item: "smoke", sourceId: 77, owner: BOT, x: 12, y: 4, radius: 3.5, duration: 16.25 },
  areaEnd: { areaId: 78, def: "smoke", reason: "expired", x: 12, y: 4 },
  portal: { entityId: 40, owner: BOT, end: 0, x: 12, y: 3, nx: 0, ny: 1, half: 0.6, bottom: -0.05, top: 2.05, replaced: -1 },
  portalClose: { entityId: 40, owner: BOT, end: 0, x: 12, y: 3, nx: 0, ny: 1, reason: "moved" },
  portalFizzle: { owner: BOT, end: 1, item: "portal-gun", x: 12, y: 3, z: 1.2, nx: 0, ny: 0, nz: 1 },
  transit: { id: BOT, what: "soldier", from: 40, to: 41, x: 12, y: 3.3, z: 0, x2: 20, y2: 8.3, z2: 0, turn: 0 },
  mode: { mode: "tdm", what: "end", winner: 0, match: 1 },
  heist: { what: "phase", phase: "alarm", by: BOT, target: ME, entityId: -1, x: 15, y: 5, value: 1, note: "stealth" },
  strike: { what: "won", round: 3, team: 1, side: 1, by: -1, value: 2, note: "eliminated" },
  money: { soldierId: ME, amount: 300, money: 1100, why: "kill", item: "ak47" },
  bomb: { what: "planted", entityId: 9, by: BOT, team: 1, x: 15, y: 5, note: "A" },
  roundReset: { mode: "strike", cleared: 4, restored: 2 },
  round: { what: "won", round: 3, team: 0, by: -1, value: 2, note: "eliminated" },
  beacon: { what: "taken", match: 1, spot: 2, next: -1, team: 1, value: 2, x: 15, y: 5 },
  basewar: { what: "shield-down", team: 1, value: 0, id: 4, x: 15, y: 5 },
  nightfall: { what: "turned", soldierId: BOT, by: -1, value: 0, note: "wake" },
  rise: { soldierId: BOT, x: 15, y: 5, angle: 0, how: "risen" },
  backblast: { soldierId: BOT, item: "test-launcher", x: 14.6, y: 5, z: 1.2, angle: Math.PI, length: 6, arc: 0.38, wall: -1, reflected: 0 },
  seat: { soldierId: BOT, entityId: 50, seat: 0, taken: true, reason: "took", x: 12, y: 3.3 },
  supply: { entityId: 9, to: BOT, def: "ammo-box", stock: "rounds", left: 3, x: 15, y: 5 },
  drone: { droneId: 60, def: "quad", pilotId: BOT, what: "drop", by: BOT, x: 14, y: 6, z: 10, projectileId: 61 },
  block: { soldierId: BOT, attackerId: ME, item: "riot-shield", source: "carbine", damageType: "bullet", x: 15, y: 5, z: 1.2, nx: -1, ny: 0, angle: 0, damage: 34, hpLeft: 616, broke: false },
  deflect: { soldierId: BOT, attackerId: ME, source: "carbine", damageType: "bullet", x: 15, y: 5, z: 1.2, angle: 0 },
  mineArmed: { entityId: 50, def: "ap-mine", item: "ap-mine", owner: BOT, x: 12, y: 4, z: 0 },
  mineTrip: { entityId: 50, def: "ap-mine", item: "ap-mine", by: ME, x: 12, y: 4, z: 0, delay: 0.45, bound: 0.9 },
  mineHit: { entityId: 50, def: "ap-mine", attackerId: ME, source: "carbine", x: 12, y: 4, z: 0.03, damage: 34, hpLeft: 0 },
  mineSpotted: { entityId: 50, def: "ap-mine", team: 0, by: ME, x: 12, y: 4 },
  deployRefused: { soldierId: ME, item: "ap-mine", reason: "too-close", x: 5.5, y: 5 },
  beam: { soldierId: BOT, item: "laser-rifle", x0: 15.6, y0: 5, z0: 1.2, x1: 30, y1: 5, z1: 1.2, hop: 0, end: "wall", targetId: -1, nx: -1, ny: 0, nz: 0, surface: "stone", pulse: false, burning: false },
  vehicleHit: { entityId: 60, def: "humvee", attackerId: ME, source: "carbine", damage: 7, hpLeft: 993, x: 15, y: 5, z: 1.2, angle: 0, damageType: "bullet" },
  vehicleState: { entityId: 60, def: "humvee", state: 2, x: 15, y: 5 },
  vehicleSwitch: { soldierId: BOT, entityId: 60, def: "humvee", what: "engine", on: true, x: 15, y: 5 },
  shieldAbsorb: { droneId: 60, soldierId: ME, damage: 12, angle: 0, x: 15, y: 5, z: 1 },
  entityInteract: { entityId: 61, soldierId: ME, tag: "terminal", label: "Terminal", x: 15, y: 5 },
  cursorClick: { soldierId: ME, button: 0, x: 15, y: 5, entityId: -1 },
  vehicleCrash: { entityId: 60, def: "humvee", x: 15, y: 5, speed: 9, what: "wall", with: -1 },
  vehicleWrecked: { entityId: 60, def: "humvee", x: 15, y: 5, angle: 0, by: ME, source: "rpg7" },
  stream: { soldierId: BOT, item: "flamethrower", x: 15.5, y: 5, z: 1.2, angle: 0, land: 8, reach: 8, end: "ground", ex: 23.5, ey: 5, ez: 0, nx: 0, ny: 0, nz: 1, fuel: 120, patch: false },
  tase: { soldierId: ME, targetId: 2, item: "taser", x: 4, y: 5, z: 1.1, hold: 3, probes: true },
  ping: { pingId: 1, soldierId: BOT, team: 0, kind: "go", x: 12, y: 4, target: -1 },
  pingRefused: { soldierId: ME, kind: "spot", x: 6, y: 5 },
  burst: { grenadeId: 40, ownerId: ME, x: 12, y: 5, z: 0.06, radius: 2, status: "frozen", hold: 2, took: 1, item: "freeze-grenade", def: "freeze-grenade" },
  noise: { x: 12, y: 5, z: 0.06, reach: 14, by: BOT, source: "noise-maker", sourceId: 41, audible: 70 },
  lamp: { soldierId: BOT, entityId: 70, def: "light-switch", on: false, circuit: "yard", count: 2, x: 15, y: 4, z: 1.25 },
  door: { entityId: 71, def: "wooden-door", soldierId: BOT, what: "open", loud: false, x: 15.5, y: 4.5 },
  alert: { soldierId: BOT, level: 1, was: 0, x: 12, y: 5, why: "noise", target: -1 },
  warp: { soldierId: BOT, how: "teleport", item: "rift-dagger", x: 12, y: 5, x2: 18, y2: 7, sourceId: 80, otherId: -1 },
  warpFail: { soldierId: BOT, how: "teleport", item: "rift-dagger", reason: "no-room", x: 18, y: 7, z: 0, nx: 0, ny: 0, nz: 0 },
  field: { sourceId: 70, ownerId: BOT, item: "void-pearl", def: "void-pearl", kind: "pull", x: 14, y: 6, z: 0.06, radius: 6, time: 3 },
  fieldEnd: { sourceId: 70, ownerId: BOT, item: "void-pearl", x: 14, y: 6, z: 0.06 },
  arc: { soldierId: BOT, item: "stormcaller-staff", fromId: 3, targetId: 4, targetKind: "soldier", x0: 15, y0: 5, z0: 1.1, x1: 18, y1: 6, z1: 1.1, jump: 1, damage: 36, hold: 0.75, wet: 0, blocked: false },
  gust: { soldierId: BOT, item: "gale-fan", x: 15, y: 5, z: 1.2, angle: 0, arc: 0.6, length: 6, soldiers: 1, loose: 0, areas: 0 },
  building: { entityId: 80, def: "floodlight", what: "built", by: BOT, x: 14.5, y: 4.5, angle: 0, value: 1 },
  buildingHit: { entityId: 80, def: "floodlight", attackerId: BOT, source: "carbine", damage: 4, hpLeft: 200, x: 14.3, y: 4.5, z: 1.2, angle: 0, damageType: "bullet", head: false },
  buildingWrecked: { entityId: 80, def: "floodlight", x: 14.5, y: 4.5, angle: 0, by: BOT, source: "he", progress: 1 },
  buildRefused: { soldierId: ME, def: "floodlight", reason: "no-room", x: 6, y: 5 },
  callRefused: { soldierId: ME, item: "starfall-scroll", reason: "unseen", x: 9, y: 5 },
  leech: { soldierId: BOT, targetId: ME, targetKind: "soldier", item: "bloodthirst-blade", taken: 50, healed: 25, x: 5.3, y: 5, z: 1.1 },
  reflect: { soldierId: BOT, attackerId: ME, item: "mirror-ward", source: "carbine", what: "round", x: 14.55, y: 5, z: 1.2, nx: -1, ny: 0, angle: 0, out: Math.PI, bounce: 1, damage: 15, hpLeft: 385, broke: false },
  sear: { areaId: 4, def: "smoke", item: "world", owner: BOT, x: 21, y: 5, radius: 1.5 },
  veil: { soldierId: BOT, item: "world", on: true, why: "", x: 15, y: 5 },
  pulse: { sourceId: 90, soldierId: BOT, item: "echo-bell", x: 15, y: 5, z: 1.2, speed: 12, reach: 15 },
  echo: { sourceId: 90, soldierId: BOT, team: 1, item: "echo-bell", targetId: ME, x: 5, y: 5, hold: 2 },
  sound: { of: "shot", x: 15, y: 5, z: 1.2, by: BOT, item: "carbine", angle: 0 },
  decoy: { entityId: 91, ownerId: BOT, team: 1, item: "whisper-stone", what: "start", x: 15, y: 5, z: 0, time: 12 },
  scream: { soldierId: BOT, item: "banshee-horn", x: 15.5, y: 5, z: 1.2, angle: 0, arc: 0.52, length: 10, time: 0.4, soldiers: 1 },
  bat: { by: BOT, targetId: 44, def: "he", x: 18, y: 5, z: 1, vx: 9, vy: 0, vz: 1, taken: true },
  mark: { sourceId: 90, targetId: BOT, owner: ME, item: "world", def: "", x: 15, y: 5, z: 2.2, took: 2, hold: 10 },
  raise: { soldierId: ME, item: "bonecaller", summonId: 9, bodyId: BOT, life: 1, x: 14, y: 5, angle: 0, rise: 0.9 },
  intercepted: { projectileId: 31, def: "he", item: "he", ownerId: BOT, attackerId: ME, source: "interceptor-gun", x: 12, y: 5, z: 3.2, how: "detonate", mountId: 40 },
  clip: { soldierId: ME, weapon: "garand", rounds: 0 },
  flag: { what: "captured", entityId: 9, team: 1, by: ME, side: 0, x: 15, y: 5, note: "", value: 1 },
  armour: { soldierId: ME, item: "plate-carrier", on: true, x: 12, y: 5 },
  vest: { soldierId: ME, item: "blast-vest", what: "arming", why: "", time: 0.6, x: 12, y: 5 },
  thorns: { soldierId: ME, targetId: BOT, item: "thorns-vest", damage: 10, damageType: "melee", x: 13, y: 5 },
  scriptMedia: { script:"demo", kind:"sound", id:"pickup", x:4,y:4,z:0,volume:1,scale:1,to:-1,team:-1 },
  unitDown: { unitId: 50, def: "rifleman", team: 1, squad: 50, killerId: ME, byId: 51, killerTeam: 0, source: "ak47", x: 15, y: 5, angle: 0 },
  scriptSay: { script: "gun-game", kind: "chat", text: "Level 3", to: ME, team: -1 },
  sink: { x: 14, y: 5, item: "carbine" },
  vehicleSunk: { entityId: 9, def: "pickup", x: 14, y: 5, angle: 0 },
  // What a server's filter makes (sim/interest/): a grenade's pin pulled round a corner, by a soldier this world does not hold.
  heard: { of: "pin", x: 22, y: 6, z: 1, event: { soldierId: -1, kind: "he" } },
  kill: { victimId: BOT, victimKind: "soldier", killerId: ME, source: "carbine", headshot: false },
  remains: { soldierId: BOT, life: 1, x: 15, y: 5, angle: 0, ago: 6 },
};

const event = <K extends SimEventType>(type: K, patch: Partial<SimEventMap[K]> = {}): SimEvent => ({ type, ...SAMPLES[type], ...patch }) as SimEvent;

function cues(e: SimEvent, w = world()): Cue[] {
  const out: Cue[] = [];
  cuesFor(e, w, out);
  return out;
}

const names = (e: SimEvent, w = world()): CueName[] => cues(e, w).map((c) => c.name);

/** What each event kind should sound like (PLAN §3 "What you hear"), for the samples above. */
const EXPECTED: { readonly [K in SimEventType]: readonly CueName[] } = {
  spawn: [],
  step: ["step"],
  shot: ["shot", "casing"],
  bullet: [],
  impact: ["impact"],
  hit: ["bodyHit", "hitMarker"],
  death: ["death"],
  dummyReset: ["dummyUp"],
  whizz: ["whizz"],
  dryfire: ["dryfire"],
  reload: ["reload"],
  switch: ["draw"],
  melee: ["melee"],
  scope: ["scope"],
  flashlight: ["flashlight"],
  pin: ["pin"],
  throw: ["throw"],
  bounce: ["bounce"],
  rest: [],
  explode: ["explode", "debris"],
  flash: ["flashbang"],
  blind: [],
  smoke: ["cloud"],
  smokeEnd: [],
  drop: ["drop"],
  pickup: ["pickup"],
  leave: [],
  control: [],
  presence: [],
  reset: [],
  smokeCarve: [],
  push: [],
  entity: [],
  entityEnd: [],
  stance: ["rustle"],
  status: [],
  statusEnd: [],
  heal: [],
  tile: [],
  sighting: [],
  give: [],
  charge: [],
  overheat: [],
  busy: [],
  toggle: [],
  use: [],
  deploy: [],
  detonate: ["mine"],
  launch: [],
  incoming: [],
  area: [],
  areaEnd: [],
  portal: ["portal"],
  portalClose: ["portal"],
  portalFizzle: ["portal"],
  transit: ["portal"],
  mode: [],
  // The alarm raised (the sample's): its sting, in the head (audio/cues-heist.ts; tests/audio-heist.test.ts has the rest).
  heist: ["sting"],
  // Strike's stings come with its HUD: silent for now.
  strike: [],
  money: [],
  bomb: [],
  roundReset: [],
  round: [],
  // Beacon's light taken by the other side: its sting in the head (audio/cues-beacon.ts).
  beacon: ["beacon"],
  basewar: [],
  nightfall: [],
  rise: ["hollow"],
  backblast: [],
  seat: [],
  supply: ["equip"],
  drone: ["drone"],
  block: ["block"],
  deflect: ["ricochet"],
  mineArmed: ["mine"],
  mineTrip: ["mine", "minePop"],
  mineHit: ["mine"],
  mineSpotted: [],
  deployRefused: ["mine"],
  beam: [],
  vehicleHit: ["clang", "hitMarker"],
  vehicleState: ["ignite"],
  vehicleSwitch: ["starter"],
  shieldAbsorb: [],
  entityInteract: [],
  cursorClick: [],
  vehicleCrash: ["crash"],
  vehicleWrecked: ["wreck"],
  // A flamethrower's pulse: its roar is a loop (audio/stream-loops.ts), its shot silent.
  stream: [],
  tase: ["taser"],
  // A ping's chime at its spot (its side's: the director asks `seesPing`); too many pings, a soft blip for the pinger.
  ping: ["ping"],
  pingRefused: ["ping"],
  burst: ["frost"],
  // A noise maker's rattle where it lies; a switch's click; a door's latch.
  noise: ["rattle"],
  lamp: ["switch"],
  door: ["door"],
  // A guard who has noticed something: his handset, where he stands (the sting is the local player's to earn: audio/cues-heist.ts).
  alert: ["radio"],
  // A jump, as its item sounds: where it left and where it came out; one that could not be, where it would have landed.
  warp: ["warp", "warp"],
  warpFail: ["warp"],
  field: ["field"],
  fieldEnd: ["field"],
  arc: ["thunder"],
  gust: ["gust"],
  // A building finished (the ratchet and a knock), a round off it, its break-up; a plan refused, in its builder's head.
  building: ["build"],
  buildingHit: ["build"],
  buildingWrecked: ["build"],
  buildRefused: ["build"],
  // A call refused, in its caller's ears alone.
  callRefused: ["call"],
  // A blade that drinks: the life torn out of the wound, and its wielder filled a moment later.
  leech: ["leech", "leech"],
  // A mirror's note as it throws a round back.
  reflect: ["reflect"],
  // Darkness burnt by a searing light hisses when its item's look says so (the sample's has none: tests/arcana-light-audio.test.ts).
  sear: [],
  veil: [],
  // A bell's toll where its wave leaves; the note of each echo, where the wave found someone.
  pulse: ["bell"],
  echo: ["bell"],
  // A sound with no body to it, as the event it sounds as (a carbine's shot and its casing); a decoy waking, a whisper.
  sound: ["shot", "casing"],
  decoy: ["whisper"],
  // A horn's scream at its mouth; the slap of what a push bats back.
  scream: ["scream"],
  bat: ["scream"],
  mark: [],
  raise: ["raise"],
  // What is shot out of the air: the round's crack on it, up there.
  intercepted: ["impact"],
  // An en-bloc clip thrown out of a rifle: its ping.
  clip: ["clip"],
  // A flag captured (Capture the Flag): a sting in the head.
  flag: ["flag"],
  // Body armour's (sim/armour/; audio/synth-armour.ts): the local player's piece put on, a vest's beeps; thorns bite in
  // the blow's own sound.
  armour: ["armour"],
  vest: ["armour"],
  thorns: [],
  scriptMedia: ["pickup"],
  scriptSay: [],
  // A unit down (the base-war mode): it falls as a body does.
  unitDown: ["death"],
  // The river (sim/water.ts): a dropped item sinking, a vehicle drowning.
  sink: ["water"],
  vehicleSunk: ["water"],
  // A thing heard and not seen is the cues of what made it; a kill is the kill feed's row and makes none.
  heard: ["pin"],
  kill: [],
  remains: [],
};

describe("sim events → sound cues", () => {
  test("every event kind is mapped as the plan's effects table says", () => {
    for (const type of Object.keys(SAMPLES) as SimEventType[]) expect({ type, cues: names(event(type)) }).toEqual({ type, cues: [...EXPECTED[type]] });
  });

  test("a thing heard and not seen plays from where it was heard: its maker is not in this world", () => {
    const w = world();
    expect(w.soldierAt(-1)).toBeNull();
    const [cue] = cues(event("heard"), w);
    expect(cue).toMatchObject({ name: "pin", x: 22, y: 6 });
    // Its maker in this world after all (a friend's, a seen one's): from the body, as the event itself would.
    const known = cues({ type: "heard", of: "pin", x: 22, y: 6, z: 1, event: { soldierId: BOT, kind: "he" } }, w);
    expect(known[0]).toMatchObject({ name: "pin", x: w.soldierAt(BOT)!.x, y: w.soldierAt(BOT)!.y });
    // A hearing of a hearing is nothing; nor is one of a type nobody knows.
    expect(cues({ type: "heard", of: "heard", x: 1, y: 1, z: 1, event: {} }, w)).toEqual([]);
    expect(cues({ type: "heard", of: "no-such-event", x: 1, y: 1, z: 1, event: {} }, w)).toEqual([]);
  });

  test("a shot heard with nobody to put it to (a server's `sound`, its `by` nobody) sounds as the shot does, where it rang out", () => {
    const w = world();
    const [shot] = cues(event("sound", { by: -1 }), w);
    expect(shot).toMatchObject({ name: "shot", x: 15, y: 5, weapon: "carbine" });
    expect(shot!.local).not.toBe(true);
  });

  test("an area that only left the player's sight ends without a sound", () => {
    // (A column of light lets go when it ends; one the player merely lost sight of has not ended.)
    const ended = { areaId: 4, def: "sunbeam", x: 10, y: 5 };
    expect(names({ type: "areaEnd", ...ended, reason: "spent" } as SimEvent)).toEqual(["sun"]);
    expect(names({ type: "areaEnd", ...ended, reason: "unseen" } as SimEvent)).toEqual([]);
    expect(names({ type: "areaEnd", ...ended, reason: "gone" } as SimEvent)).toEqual([]);
  });

  test("every cue that can sound has a recipe and a voice budget entry", () => {
    const all = new Set<CueName>();
    for (const type of Object.keys(SAMPLES) as SimEventType[]) for (const n of EXPECTED[type]) all.add(n);
    for (const n of ["cycle", "ricochet", "dummyHit", "hurt", "dummyFall"] as const) all.add(n);
    for (const n of all) {
      expect(CUE_INFO[n]).toBeDefined();
      if (n !== "tinnitus") expect(typeof RECIPES[n]).toBe("function");
    }
    expect(Object.keys(RECIPES).sort()).toEqual((Object.keys(CUE_INFO) as CueName[]).filter((n) => n !== "tinnitus").sort());
  });

  test("walking is silent: only a loud (running) step makes a sound", () => {
    expect(names(event("step", { loud: false }))).toEqual([]);
    const [c] = cues(event("step"));
    expect(c).toMatchObject({ name: "step", surface: "stone", positional: true });
  });

  test("shots echo, carry the weapon, and eject a casing to the shooter's right that lands on the floor below it", () => {
    const [shot, casing] = cues(event("shot", { angle: 0 }));
    expect(shot).toMatchObject({ name: "shot", weapon: "carbine", echo: true, source: BOT, local: false });
    expect(casing!.name).toBe("casing");
    expect(casing!.y).toBeGreaterThan(5); // aim east → right is +y (south)
    expect(casing!.delay).toBeGreaterThan(0.2);
    expect(casing!.surface).toBe("stone");
    const mine = cues(event("shot", { soldierId: ME, x: 5 }));
    expect(mine[0]!.local).toBe(true);
    expect(mine[1]!.surface).toBe("sand");
  });

  test("every gun has its own shot; pump and bolt guns cycle after the shot; the knife only swings", () => {
    for (const weapon of ["carbine", "scattergun", "longshot", "sidearm"] as const) {
      const cs = cues(event("shot", { weapon }));
      expect(cs[0]).toMatchObject({ name: "shot", weapon });
      expect(cs.some((c) => c.name === "casing")).toBe(true);
      expect(cs.some((c) => c.name === "cycle")).toBe(weapon === "scattergun" || weapon === "longshot");
    }
    expect(cues(event("melee", { heavy: true }))[0]).toMatchObject({ name: "melee", variant: "stab" });
    expect(cues(event("melee", { heavy: false }))[0]).toMatchObject({ name: "melee", variant: "slash" });
  });

  test("impacts: a wall crack or a floor thud by surface; glancing hits whine off sometimes", () => {
    expect(cues(event("impact"))[0]).toMatchObject({ variant: "wall", surface: "stone" });
    expect(cues(event("impact", { nx: 0, nz: 1, surface: "sand" }))[0]).toMatchObject({ variant: "floor", surface: "sand" });
    expect(names(event("impact", { ricochet: true }), world(RICOCHET_CHANCE - 0.01))).toEqual(["impact", "ricochet"]);
    expect(names(event("impact", { ricochet: true }), world(RICOCHET_CHANCE + 0.01))).toEqual(["impact"]);
    expect(names(event("impact", { ricochet: true, nx: 0, nz: 1 }), world(0))).toEqual(["impact"]);
  });

  test("hits: a wet hit on bodies, a thwack on dummies, the hit marker only for the local player's own hits", () => {
    expect(names(event("hit", { attackerId: BOT, targetId: 3 }))).toEqual(["bodyHit"]);
    expect(names(event("hit", { targetKind: "dummy", targetId: 0 }))).toEqual(["dummyHit", "hitMarker"]);
    expect(cues(event("hit", { hpLeft: 0 }))[1]).toMatchObject({ name: "hitMarker", variant: "kill", positional: false });
    expect(names(event("hit", { targetId: ME, attackerId: BOT }))).toEqual(["bodyHit", "hurt"]);
    // A blast has its own boom: no bullet slap, but the marker and the hurt still sound.
    expect(names(event("hit", { source: "he" }))).toEqual(["hitMarker"]);
    expect(names(event("hit", { source: "he", targetId: ME, attackerId: BOT }))).toEqual(["hurt"]);
    // Only a round or a blade slaps a body: a grenade striking someone, or the world, does not.
    for (const source of ["flash", "smoke", "world"] as const) expect(names(event("hit", { source }))).toEqual(["hitMarker"]);
    expect(cues(event("hit", { source: "knife" }))[0]).toMatchObject({ name: "bodyHit", weapon: "knife" });
  });

  test("deaths thud after the fall; a dummy topples", () => {
    const [d] = cues(event("death"));
    expect(d).toMatchObject({ name: "death", surface: "stone" });
    expect(d!.delay).toBeGreaterThan(0.2);
    expect(names(event("death", { victimKind: "dummy", victimId: 0 }))).toEqual(["dummyFall"]);
  });

  test("whizz-bys are for the local player only, panned to the side the round passed", () => {
    expect(names(event("whizz", { soldierId: BOT }))).toEqual([]);
    const right = cues(event("whizz", { x: 5.4 }))[0]!;
    const left = cues(event("whizz", { x: 4.6 }))[0]!;
    expect(right.pan).toBeGreaterThan(0);
    expect(left.pan).toBeLessThan(0);
    expect(right.positional).toBe(false);
  });

  test("reload keyframes sound; the end and a cancel do not", () => {
    for (const stage of ["start", "magOut", "magIn", "shell", "bolt"] as const) expect(cues(event("reload", { stage }))[0]).toMatchObject({ name: "reload", variant: stage });
    expect(names(event("reload", { stage: "done" }))).toEqual([]);
    expect(names(event("reload", { stage: "cancel" }))).toEqual([]);
  });

  test("events about a soldier who is gone are dropped quietly", () => {
    for (const type of ["dryfire", "reload", "switch", "melee", "flashlight", "pin", "pickup"] as const) {
      expect(names(event(type, { soldierId: 99 } as never))).toEqual([]);
    }
  });

  test("the scope click and the flashbang ringing are the local player's alone; the ringing comes with the bang's deafness, not the light", () => {
    expect(names(event("scope", { soldierId: BOT }))).toEqual([]);
    expect(names(event("blind"))).toEqual([]);
    const deaf = { status: "deafened", amount: 0.7, fromX: 9, fromY: 5 } as const;
    expect(names(event("status", { ...deaf, targetId: BOT }))).toEqual([]);
    expect(cues(event("status", { ...deaf, targetId: ME }))[0]).toMatchObject({ name: "tinnitus", amount: 0.7, local: true, x: 9, y: 5 });
    // A dose that says nothing of where it came from (not a bang) rings nothing.
    expect(names(event("status", { targetId: ME, status: "deafened", amount: 0.7 }))).toEqual([]);
  });

  test("grenades: pin, a softer lob, bounces louder when faster, the boom with echoes and debris after it", () => {
    expect(cues(event("throw", { lob: true }))[0]!.gain).toBeLessThan(cues(event("throw"))[0]!.gain);
    expect(cues(event("bounce", { speed: 1 }))[0]!.gain).toBeLessThan(cues(event("bounce", { speed: 8 }))[0]!.gain);
    const [boom, debris] = cues(event("explode"));
    expect(boom).toMatchObject({ name: "explode", echo: true });
    expect(debris!.delay).toBeGreaterThan(boom!.delay);
    expect(cues(event("flash"))[0]).toMatchObject({ name: "flashbang", echo: true });
  });

  test("a dropped weapon clatters where it lands, on that floor", () => {
    const [d] = cues(event("drop", { x: 9.9, vx: 1 }));
    expect(d!.x).toBeGreaterThan(9.9);
    expect(d!.surface).toBe("stone");
    expect(d!.delay).toBeGreaterThan(0);
  });

  test("scattergun pellets are quieter one by one (twelve land at once)", () => {
    expect(cues(event("impact", { weapon: "scattergun" }))[0]!.gain).toBeLessThan(1);
    expect(cues(event("hit", { source: "scattergun" }))[0]!.gain).toBeLessThan(1);
  });
});

/** How far a cue of `reach` played at `gain` is still made out (m): where the audio's level falls to PING_HEARD in the open. */
function madeOut(reach: Reach, gain: number): number {
  if (distanceGain(0, reach.half, reach.max) * gain < PING_HEARD) return 0;
  let lo = 0;
  let hi = reach.max;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (distanceGain(mid, reach.half, reach.max) * gain >= PING_HEARD) lo = mid;
    else hi = mid;
  }
  return lo;
}

describe("what a server's filter sends to be heard (sim/interest/event-classes.ts)", () => {
  test("reaches as far as the audio makes each event out: no sound a player hears today is lost to the filter", () => {
    const short: string[] = [];
    for (const type of Object.keys(SAMPLES) as SimEventType[]) {
      const rule = ruleOf(type);
      const payload = SAMPLES[type] as never;
      const to = typeof rule.to === "function" ? rule.to(payload) : rule.to;
      // Everyone's, a side's, an owner's and the filter's own come whole or not at all: nothing of them is lost by ear.
      if (to !== "heard" && to !== "seen") continue;
      const rec = rule.as?.(payload, { x: 0, y: 0, z: 0 });
      const own = rule.as ? (rec ? soundReach(rec) : 0) : typeof rule.sound === "function" ? rule.sound(null as never, payload) : (rule.sound ?? 0);
      const reach = to === "heard" ? own : 0;
      // Somebody else's, as a player who does not see it would have heard it.
      for (const cue of cues(event(type))) {
        if (!cue.positional || cue.local) continue;
        const far = madeOut(CUE_INFO[cue.name].reach, cue.gain);
        if (far > reach + 0.5) short.push(`${type}: its "${cue.name}" is made out ${far.toFixed(1)} m off; the filter counts it heard ${reach} m off`);
      }
    }
    expect(short).toEqual([]);
  });

  test("what it sends in an event's place sounds as the event did: the same cues, from the same place", () => {
    const lost: string[] = [];
    for (const type of Object.keys(SAMPLES) as SimEventType[]) {
      const rule = ruleOf(type);
      const payload = SAMPLES[type] as never;
      const to = typeof rule.to === "function" ? rule.to(payload) : rule.to;
      if (to !== "heard" || type === "sound") continue;
      const whole = cues(event(type)).filter((c) => c.positional);
      const at = { x: 0, y: 0, z: 0 };
      rule.at?.(payload, at);
      let stood: SimEvent;
      if (rule.as) {
        const rec = rule.as(payload, at);
        if (!rec) continue;
        stood = { type: "sound", ...rec, by: -1 };
      } else {
        const hush = typeof rule.hush === "function" ? rule.hush(payload) : rule.hush;
        stood = { type: "heard", of: type, x: at.x, y: at.y, z: at.z, event: { ...(payload as object), ...(hush as object | undefined) } };
      }
      // (Somebody's body in this world stands where the samples' soldier does: an event that names no place sounds from there.)
      const heard = cues(stood, { ...world(), soldierAt: () => null, dummyAt: () => null }).filter((c) => c.positional);
      // Each cue by what makes it sound as it does: its recipe, its variant, its level and what it is about.
      // (Unseen switch/pin/throw intentionally strip weapon/grenade id to "" to prevent FoW loadout leaks while keeping generic foley.)
      const hushWeapon = type === "switch" || type === "pin" || type === "throw";
      const names = (list: readonly Cue[], maskWeapon = false): string => list.map((c) => `${c.name}/${c.variant}/${maskWeapon ? "" : c.weapon}/${c.surface}/${c.amount}/${c.gain}/${c.mode}`).sort().join(",");
      if (names(heard) !== names(whole, hushWeapon)) lost.push(`${type}: whole it makes [${names(whole)}], heard [${names(heard)}]`);
    }
    expect(lost).toEqual([]);
  });
});

