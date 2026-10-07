/**
 * Nightfall's content (docs/plan: the owner's creative modes, 2026-10-06; sim/nightfall/, sim/teams/mode-nightfall.ts):
 * the two sides, the Hollow's body and their claws, what light does to them and what the dark gives back, the
 * survivors' kit and the night's numbers — definitions only.
 *
 * - **The survivors**: ordinary soldiers with a sidearm, one long gun from a short list (dealt in turn), a knife, one
 *   flare and their flashlights; no armour, the ammunition they carry and what lies on the map.
 * - **The Hollow**: a body of their own (`hollow`): 150 hit points of flesh that does not bleed, gas half felt, fire
 *   felt more; a third faster on their feet than a soldier with a knife; claws and nothing else (they take nothing up);
 *   no flashlight; eyes that make a body out in the dark at 13 m, where a soldier's do at 5 to 10.
 * - **Light hurts them**: in a beam, a lamp's pool or a fire's light they are glared (slowed); in a flare's they sear
 *   (slowed more, and burned). In the dark they are shrouded — rounds find little of them —, and unhurt a while, they
 *   mend: light them up to hurt them.
 * - **The rise**: a Hollow that turns or rises is held a moment as it staggers up (`rising`, a hold like a stun's),
 *   most of what hits it then shrugged off.
 *
 * APPEND-ONLY, like every content list.
 */
import type { ResistanceProfile, StatusDef } from "../damage/types";
import type { LoadoutEntry } from "../items/inventory";
import type { ItemDef, ItemId } from "../items/types";
import type { ActorDef, TeamDef } from "../teams/types";
import { SOLDIER_RADIUS } from "../types";
import { ACTOR_DEFS } from "./actors";
import { BODY_ZONES } from "./profiles";

// ------------------------------------------------------------------ the night's numbers

/**
 * The night's knobs (the mode's `options`, numbers all; `SimOptions.modeOptions` go over them): its length (s: the
 * menu's "length of the night", `?minutes=`), when the Hollow wake (s in), the hours of dusk and dawn, the moon's light
 * at the edges and in the middle (the darkest stretch), how long a fallen survivor lies before it rises and a fallen
 * Hollow waits before it comes back (s), the share of the survivors that turn as the Hollow wake (one in eight), the
 * pause before the next night (s), and the share of a full reserve a survivor's guns carry (what it has must last).
 */
export const NIGHTFALL_OPTIONS = {
  timeLimit: 420,
  wakeAfter: 60,
  duskHour: 19.5,
  dawnHour: 5.5,
  moonEdge: 0.45,
  moonMiddle: 0.06,
  riseAfter: 4,
  hollowBack: 6,
  wakeShare: 0.125,
  intermission: 15,
  ammo: 0.5,
} as const;

/** The lengths of the night the menu offers (s): the usual one first. */
export const NIGHT_LENGTHS = { usual: 420, short: 240, long: 600 } as const;

/**
 * What light does to the Hollow, and the dark gives them back (sim/nightfall/light.ts), each a status of theirs:
 *
 * - `glare`: lit — a beam on them, a lamp's pool, a fire's light (the dark rule's `litNow`: what shows a body in the
 *   dark) — held `hold` s past it;
 * - `sear`: in the light of an area of `areas` (a flare's), the most of it: held `hold` s past it, credited to whoever
 *   lit it;
 * - `mend`: in the dark — its exposure (sim/dark-sight.ts) no more than `exposure` — and unhurt for `calm` s.
 */
export const HOLLOW_LIGHT = {
  glare: { status: "glare", hold: 0.3 },
  sear: { status: "searing", hold: 0.35, areas: ["flare"] as readonly string[] },
  mend: { status: "night-mend", exposure: 0.35, calm: 3, hold: 0.3 },
  /** In the dark (no light on it, its exposure no more than `exposure`): shrouded — blows find little of it. */
  shroud: { status: "shrouded", exposure: 0.35, hold: 0.25 },
  /** The stagger up of one who turns or rises (s held); its shriek dazes the survivors this near (m), unnerved. */
  rise: { status: "rising", hold: 1.4 },
  shriek: { status: "dazed", reach: 4.5, amount: 1 },
} as const;

// ------------------------------------------------------------------ the Hollow's body

/** Hollow flesh: it does not bleed, half feels gas, and burns well; no armour, the body's zones as a soldier's. */
export const HOLLOW_FLESH: ResistanceProfile = { id: "hollow-flesh", scale: { bleed: 0, gas: 0.5, fire: 1.4 }, zones: BODY_ZONES };

/** The Hollow (see the header): a soldier's frame, gaunt and fast, that sees in the dark and carries no light. */
export const HOLLOW_ACTOR: ActorDef = {
  id: "hollow",
  name: "Hollow",
  radius: SOLDIER_RADIUS,
  crowdRadius: 0.4,
  hp: 240,
  profile: HOLLOW_FLESH.id,
  speed: 1.3,
  stance: ACTOR_DEFS[0]!.stance,
  carries: [],
  brain: "nightfall",
  darkSight: 13,
  flashlight: false,
};

/**
 * Their claws: a raking swipe on Fire (30, quick), a lunge on Alt (60 after a short wind-up, and it dazes); torn flesh
 * bleeds (the `blade` type). Part of them: never dropped. A bot strikes from 1.1 m.
 */
export const HOLLOW_CLAWS: ItemDef = {
  id: "hollow-claws",
  name: "Claws",
  category: "melee",
  tags: ["claws"],
  weight: 0,
  runSpeed: 5.0,
  drawTime: 0.2,
  stack: 1,
  droppable: false,
  aim: "chest",
  fire: { kind: "melee", trigger: { press: "hold", rpm: 140 }, damage: 34, damageType: "blade", reach: 1.15, arc: 0.85, height: 1.1, heavy: false },
  alt: { kind: "melee", trigger: { press: "hold", rpm: 45 }, damage: 60, damageType: "blade", reach: 1.3, arc: 0.6, height: 1.1, heavy: true, windup: 0.3, daze: 0.5 },
  bot: { range: 0, fireRange: 60, burst: [1, 1], role: "fight", reach: 1.1 },
};

// ------------------------------------------------------------------ light and dark

export const NIGHTFALL_STATUSES: readonly StatusDef[] = [
  // In strong light (a beam on it, a lamp's pool, a fire's light): a third slower, and slower to turn.
  { id: "glare", stack: "max", maxAmount: 1, hold: 0.3, decay: 4, mods: { speed: 0.85, turn: 0.85 }, keepOnDeath: false, cleansedBy: [], blockedBy: [] },
  // In a flare's light: half as fast, and it burns (14 a second: 150 hit points last ten seconds of it).
  { id: "searing", stack: "max", maxAmount: 1, hold: 0.35, decay: 3, damage: { type: "fire", perSecond: 14, pulse: 0.25 }, mods: { speed: 0.5, turn: 0.7 }, keepOnDeath: false, cleansedBy: [], blockedBy: [] },
  // In the dark, unhurt a while: 4 a second back.
  { id: "night-mend", stack: "max", maxAmount: 1, hold: 0.3, decay: 0, heal: { perSecond: 4, pulse: 0.5 }, keepOnDeath: false, cleansedBy: [], blockedBy: [] },
  // Staggering up as it turns or rises: held as a stun holds (down on its knees, then up), its hands still — and its
  // flesh, changing, shrugs off most of what hits it: the survivors it stands among do not cut it down before it is up.
  { id: "rising", stack: "max", maxAmount: 1, hold: 1.4, decay: 0, holds: true, scale: { bullet: 0.3, pellet: 0.3, blade: 0.5, melee: 0.5 }, keepOnDeath: false, cleansedBy: [], blockedBy: [] },
  // Wrapped in the dark (no light on it): rounds, pellets and blades find little of it — light it up to hurt it.
  { id: "shrouded", stack: "max", maxAmount: 1, hold: 0.25, decay: 6, scale: { bullet: 0.55, pellet: 0.55, blade: 0.7, melee: 0.7 }, keepOnDeath: false, cleansedBy: [], blockedBy: [] },
];

// ------------------------------------------------------------------ the sides

/** The long guns the survivors carry, dealt in turn: a pump shotgun, an SMG, the Garand, a rifle. */
export const NIGHTFALL_GUNS: readonly ItemId[] = ["nova", "ump45", "garand", "m4a4"];

/** What a survivor carries besides its long gun: a sidearm, a knife, one flare, a flashlight. */
export const SURVIVOR_KIT: readonly ItemId[] = ["p2000", "knife", "flare", "flashlight"];

/** What the Hollow carry: their claws. */
export const HOLLOW_KIT: readonly LoadoutEntry[] = [{ item: HOLLOW_CLAWS.id }];

/** The sides' teams (TEAMS): the survivors in the map's spawn group 0, the Hollow — where they come back is the mode's — in group 1. */
export const NIGHTFALL_TEAM_DEFS: readonly TeamDef[] = [
  {
    id: "survivors",
    name: "Survivors",
    skins: 4,
    spawns: 0,
    roster: { names: ["Ada", "Bram", "Cora", "Dmitri", "Elsie", "Felix", "Greta", "Hugo", "Iris", "Jonah", "Kasia", "Leon", "Mira", "Nils", "Opal", "Piet"], primaries: NIGHTFALL_GUNS },
    actor: "soldier",
  },
  {
    id: "hollow",
    name: "Hollow",
    skins: 2,
    spawns: 1,
    roster: { names: ["Husk", "Wretch", "Gaunt", "Pallor", "Rake", "Hunger", "Mute", "Shade"], primaries: [] },
    actor: HOLLOW_ACTOR.id,
  },
];

/** Nightfall's two sides, in index order: team 0 the survivors (the player's), team 1 the Hollow. */
export const NIGHTFALL_TEAMS: readonly string[] = ["survivors", "hollow"];

/** Everything Nightfall adds to the registries, by registry. */
export const NIGHTFALL_CONTENT = {
  actors: [HOLLOW_ACTOR],
  profiles: [HOLLOW_FLESH],
  items: [HOLLOW_CLAWS],
  statuses: NIGHTFALL_STATUSES,
  teams: NIGHTFALL_TEAM_DEFS,
} as const;

// ------------------------------------------------------------------ the bots

/** How well a night's bots play it, by bot difficulty (sim/nightfall/bots/; Normal for one not listed). */
export interface NightSkill {
  /** A Hollow closes in from the dark off its prey's side, round from the others' (else straight at it). */
  readonly flank: boolean;
  /** A Hollow rushes a survivor who reloads or stands alone. */
  readonly rush: boolean;
  /** A survivor strikes its flare once this many Hollow are on it. */
  readonly swarm: number;
  /** The chance a Hollow goes to cut the power where its prey holds out in a lamp's light, each time it thinks of it. */
  readonly cut: number;
  /** A survivor goes to put the light back where its side held out. */
  readonly fix: boolean;
}

export const NIGHT_SKILL: Readonly<Record<string, NightSkill>> = {
  easy: { flank: false, rush: false, swarm: 3, cut: 0, fix: false },
  normal: { flank: false, rush: true, swarm: 2, cut: 0.5, fix: true },
  hard: { flank: true, rush: true, swarm: 2, cut: 0.7, fix: true },
  expert: { flank: true, rush: true, swarm: 2, cut: 0.8, fix: true },
};

/** The skill of a difficulty (Normal's for one not listed). */
export const nightSkillOf = (difficulty: string): NightSkill => NIGHT_SKILL[difficulty] ?? NIGHT_SKILL.normal!;
