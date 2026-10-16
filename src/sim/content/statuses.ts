/**
 * Status effects (docs/design/foundation.md §3.4, F2): lasting effects as
 * data, ticked in the status phase (sim/damage/status-phase.ts). A dose of
 * amount a holds `hold` × a seconds (unless the dose names its own hold),
 * then fades by `decay` a second (0: it ends as the hold does); `mods` scale
 * with the amount (sim/damage/status.ts `statusMod`). APPEND-ONLY: a new
 * status goes at the end.
 */
import type { StatusDef } from "../damage/types";

export const STATUS_DEFS: readonly StatusDef[] = [
  // A flashbang's light (sim/projectiles/flash.ts): the whiteout; a flash doses its own hold (FLASH.holdMax × a²). The bots'
  // sight, aim and turn read its amount (sim/bot-blind.ts: not mods — those rules are not linear). It fades while you are down.
  // A solid whiteout (0.5, where bots panic) earns the flasher an assist if an enemy kills the blinded (sim/assists.ts).
  { id: "blinded", stack: "max", maxAmount: 1, hold: 3, decay: 0.6, keepOnDeath: true, cleansedBy: [], blockedBy: [], assist: 0.5 },
  // A bang close by (sim/projectiles/flash.ts): the ears ring and everything is muffled (the audio); a bot hears less far.
  { id: "deafened", stack: "max", maxAmount: 1, hold: 1.5, decay: 0.4, mods: { hearing: 0 }, keepOnDeath: true, cleansedBy: [], blockedBy: [] },
  // Knocked silly for a moment (a bang, later a shield's bash): slower to turn, a wider cone, a sway (the rig).
  { id: "dazed", stack: "max", maxAmount: 1, hold: 0.8, decay: 0.8, mods: { turn: 0.6, accuracy: 1.5 }, keepOnDeath: false, cleansedBy: [], blockedBy: [] },
  // On fire (a Molotov's ground, a flamethrower): 8 a second × its amount while it lasts, 3 s × the amount from the last
  // dose unless the dose says (a fire's ground: half a second past each); runs in a panic. Doses meet by the larger
  // amount and hold (foundation P5: a pool doses 2.5, a patch 1.5 — up to 3; a short dose never cuts a long one).
  {
    id: "burning",
    stack: "max",
    maxAmount: 7.5, // a Molotov's pool doses 7.5 (60 a second); the flamethrower 3, a fire patch 1.5, the laser 1
    hold: 3,
    decay: 0,
    damage: { type: "fire", perSecond: 8, pulse: 0.25 },
    mods: { speed: 1.1 },
    keepOnDeath: false,
    // A medkit puts it out; so does frost (a freeze grenade's vapour, its burst: `chilled` and `frozen` cleanse "frost")
    // and so does water (whatever soaks its bearer cleanses "water").
    cleansedBy: ["medkit", "frost", "water"],
    blockedBy: [],
    glows: true,
    heat: 0.9,
    heard: 28,
  },
  // A wound (a blade, barbed wire): 1.5 a second a stack, up to three, 10 s from the last; a bandage stops it.
  {
    id: "bleeding",
    stack: "add",
    maxAmount: 3,
    hold: 10,
    decay: 0,
    damage: { type: "bleed", perSecond: 1.5, pulse: 0.5 },
    keepOnDeath: false,
    cleansedBy: ["bandage", "medkit"],
    blockedBy: [],
  },
  // In a toxic cloud: 6 a second, a worse aim and a slower walk; a second after the last breath of it, fading.
  {
    id: "gassed",
    stack: "max",
    maxAmount: 1,
    hold: 1,
    decay: 0.5,
    damage: { type: "gas", perSecond: 6, pulse: 0.5 },
    mods: { accuracy: 1.6, speed: 0.85 },
    keepOnDeath: false,
    cleansedBy: [],
    blockedBy: ["gas-mask"],
    heard: 28,
  },
  // Seen by a drone or a flare: the spotter's team sees it through the fog of war for 2 s (its `by`).
  { id: "spotted", stack: "refresh", maxAmount: 1, hold: 2, decay: 0, keepOnDeath: false, cleansedBy: [], blockedBy: [] },
  // appended (foundation P3c: a consumable's heal over time, sim/items/consume.ts): its amount is hit points a second,
  // held for the heal's time (the dose names it); doses add up.
  {
    id: "mending",
    stack: "add",
    maxAmount: 100,
    hold: 1,
    decay: 0,
    heal: { perSecond: 1, pulse: 0.5 },
    keepOnDeath: false,
    cleansedBy: [],
    blockedBy: [],
  },
  // appended (Phase 4: the taser, content/taser.ts) Tased: the current locks every muscle — down on its knees,
  // convulsing, it can't move, turn, fire or throw while it lasts (a probe hit 3 s, a drive stun 1.5 s: the dose names
  // its hold). No second stun reaches it meanwhile, and as it ends it goes numb for 2.5 s, when none reaches it either:
  // nobody is chain-stunned forever.
  {
    id: "stunned",
    stack: "max",
    maxAmount: 1,
    hold: 3,
    decay: 0,
    keepOnDeath: false,
    cleansedBy: [],
    blockedBy: [],
    holds: true,
    blocks: ["stunned"],
    then: { status: "numb", hold: 2.5 },
    heard: 28,
  },
  // Numb after a stun: the nerves do not answer another for a moment (a stun's dose does nothing).
  { id: "numb", stack: "refresh", maxAmount: 1, hold: 2.5, decay: 0, keepOnDeath: false, cleansedBy: [], blockedBy: [], blocks: ["stunned"] },
  // appended (the freeze grenade, content/cryo.ts) Frozen: encased in ice where it stood — the burst's cold within 2 m
  // that reaches it — it can't move, turn, fire, throw or use anything while it lasts (2 s: the burst's dose names it),
  // standing or crouched as it was (`rigid`: no stun's collapse), and the cold bites 5 through it (2.5 a second). Its
  // ice puts out a fire on it. No second freeze takes meanwhile, and as it thaws it is `thawed` for 3 s, when none takes
  // either: nobody is chain-frozen.
  {
    id: "frozen",
    stack: "max",
    maxAmount: 1,
    hold: 2,
    decay: 0,
    damage: { type: "cold", perSecond: 2.5, pulse: 0.5 },
    keepOnDeath: false,
    cleansedBy: [],
    blockedBy: [],
    holds: true,
    blocks: ["frozen"],
    then: { status: "thawed", hold: 3 },
    rigid: true,
    heard: 28,
    cleanses: "frost",
  },
  // Thawed after a freeze: the body's warmth coming back, no second freeze takes for a moment.
  { id: "thawed", stack: "refresh", maxAmount: 1, hold: 3, decay: 0, keepOnDeath: false, cleansedBy: [], blockedBy: [], blocks: ["frozen"] },
  // Chilled by freezing vapour (the frost area's dose: renewed while it stands in it, held 3 s after it leaves): stiff
  // with cold, it runs at 40 % of its speed, turns at half its rate (a bot's turn, anyone's swing) and fires 30 %
  // slower. The frost puts out a fire on it.
  {
    id: "chilled",
    stack: "max",
    maxAmount: 1,
    hold: 3,
    decay: 0,
    mods: { speed: 0.4, turn: 0.5, swing: 0.5, fireRate: 0.7 },
    keepOnDeath: false,
    cleansedBy: [],
    blockedBy: [],
    cleanses: "frost",
  },
  // appended (Heist: the loot, sim/heist/loot.ts) Laden: carrying a bag of loot — it runs at 72 % of its speed for as
  // long as it carries it (the dose names its hold; putting the bag down ends it).
  { id: "laden", stack: "refresh", maxAmount: 1, hold: 1, decay: 0, mods: { speed: 0.72 }, keepOnDeath: false, cleansedBy: [], blockedBy: [] },
  // appended (Heist: the cuffs, sim/items/restrain.ts) Cuffed: its hands locked behind its back, down on its knees — it
  // neither moves, turns nor uses its hands, for as long as the cuffs are on (the dose names its hold: for good).
  { id: "cuffed", stack: "refresh", maxAmount: 1, hold: 1, decay: 0, keepOnDeath: false, cleansedBy: [], blockedBy: [], holds: true },
  // appended (Strike: a round's freeze, sim/strike/round.ts) Standing by: the round has not begun — it stands where it
  // was put (no speed at all) and its hands attack nothing (`disarms`), while it may still look round, switch what it
  // holds, reload and buy. For as long as the freeze lasts (the dose names its hold; the round going live ends it).
  { id: "standby", stack: "refresh", maxAmount: 1, hold: 1, decay: 0, mods: { speed: 0 }, keepOnDeath: false, cleansedBy: [], blockedBy: [], disarms: true },
  // appended (the cuffs going on, sim/items/restrain.ts) Seized: someone's hands are putting a restraint on it — its
  // amount how far they have got (0..1), kept up a few ticks at a time while they work: its HUD says "Being cuffed".
  { id: "seized", stack: "refresh", maxAmount: 1, hold: 1, decay: 0, keepOnDeath: false, cleansedBy: [], blockedBy: [] },
];

/**
 * The match rules' own (sim/damage/regen.ts; registered after every other list: content/index.ts). Recovering: health
 * coming back by itself — the rules' regeneration, after a while unhurt. A mark of it (the heal is the rule's, through
 * `heal`): kept up while it lasts, ended by the next blow, a bleed or a burn, or the cap reached. The HUD's health bar
 * shows it filling.
 */
export const RULE_STATUSES: readonly StatusDef[] = [{ id: "recovering", stack: "refresh", maxAmount: 1, hold: 0.25, decay: 0, keepOnDeath: false, cleansedBy: [], blockedBy: [] }];
