/**
 * Shardfall (examples/shardfall/, DESIGN.md there): a 5v5 hero shooter of short rounds — ten heroes, a shop of
 * eighteen items, one shard that falls each round. Plain data, shared by the game's script (what the heroes and items
 * do) and the client (hero select, the ability bar, the shop): the script holds the behaviour, keyed by these ids.
 *
 * Each hero also fights in a body of its own (`HERO_ACTORS`, drawn by client/looks/shardfall-heroes.ts): its health,
 * speed and size are its body's.
 *
 * APPEND-ONLY: a new hero or item at the end of its list (the hero select and the shop keep this order).
 */
import type { ActorDef } from "../teams/types";
import { ACTOR_DEFS } from "./actors";

export type HeroRole = "duelist" | "initiator" | "controller" | "sentinel";
/** The four ability keys: three abilities (E the signature) and the ultimate. */
export type AbilitySlot = "q" | "e" | "f" | "x";

export interface HeroAbility {
  readonly slot: AbilitySlot;
  readonly name: string;
  readonly detail: string;
  /** Seconds before it may be cast again; for the ultimate, the points it costs. */
  readonly cooldown: number;
  /** Casts it holds (each comes back after `cooldown`); absent: one. */
  readonly charges?: number;
  /** Its icon on the ability bar (ui/hero-icons.ts). */
  readonly icon: string;
}

/** A hero's gun: a variant of a shipped weapon (the script defines it: `items.define`). */
export interface HeroGun {
  readonly extends: string;
  readonly name: string;
  readonly damage?: number;
  readonly rpm?: number;
  readonly magazine?: number;
  readonly reserve?: number;
  readonly reloadTime?: number;
}

export interface HeroDef {
  readonly id: string;
  readonly name: string;
  readonly role: HeroRole;
  /** The fantasy, in a few words. */
  readonly title: string;
  /** Its colour (sRGB "#rrggbb"): its effects, its card, its row on the HUD. */
  readonly color: string;
  readonly hp: number;
  /** Top speed against a soldier's (1). */
  readonly speed: number;
  readonly radius: number;
  readonly gun: HeroGun;
  readonly innate: { readonly name: string; readonly detail: string };
  /** Q, E (signature), F, X (ultimate), in that order. */
  readonly abilities: readonly [HeroAbility, HeroAbility, HeroAbility, HeroAbility];
  /** How to play against it. */
  readonly counter: string;
}

export const ROLES: readonly { readonly id: HeroRole; readonly name: string; readonly detail: string }[] = [
  { id: "duelist", name: "Duelist", detail: "Takes the first fight and makes space." },
  { id: "initiator", name: "Initiator", detail: "Finds enemies and breaks their hold." },
  { id: "controller", name: "Controller", detail: "Decides what can be seen." },
  { id: "sentinel", name: "Sentinel", detail: "Locks ground down and keeps the team alive." },
];

const A = (slot: AbilitySlot, name: string, icon: string, cooldown: number, detail: string, charges?: number): HeroAbility => ({ slot, name, icon, cooldown, detail, ...(charges ? { charges } : {}) });

export const HEROES: readonly HeroDef[] = [
  {
    id: "vex", name: "Vex", role: "duelist", title: "A blade never where you aimed", color: "#c04dff", hp: 110, speed: 1.08, radius: 0.28,
    gun: { extends: "mp9", name: "Wasp", damage: 24, magazine: 30 },
    innate: { name: "Afterimage", detail: "A kill refunds a charge of Rift Step." },
    abilities: [
      A("q", "Rift Step", "blink", 9, "Blink 7 m toward your aim, through bodies but not walls.", 2),
      A("e", "Shadow Veil", "veil", 14, "Near-invisible for 3 s while you move. Firing, a hit or a cast ends it."),
      A("f", "Changeling Bolt", "swap", 22, "A slow bolt: change places with the first body it strikes, friend or foe."),
      A("x", "Bloodthirst", "fang", 7, "For 10 s wield the Bloodthirst Blade: every blow heals half its damage. Run 25% faster."),
    ],
    counter: "Both ends of a blink flash. The bolt is slow: sidestep it. Veil breaks on any hit, so spray where he vanished.",
  },
  {
    id: "ignis", name: "Ignis", role: "duelist", title: "Walks through the fire he starts", color: "#ff6a1f", hp: 120, speed: 1.02, radius: 0.3,
    gun: { extends: "nova", name: "Furnace", damage: 26 },
    innate: { name: "Kindled", detail: "Fire does not hurt him. Standing in fire heals 10 health a second." },
    abilities: [
      A("q", "Firebrand", "flame", 18, "Throw a bottle that bursts into a pool of fire."),
      A("e", "Flare Burst", "flare", 16, "A flash that blinds whoever looks at it."),
      A("f", "Blaze Dash", "dash", 15, "Dash 6 m, leaving a trail of fire behind you."),
      A("x", "Starfall", "meteor", 8, "Call a meteor on a point you see: 2 s later a 9 m blast and a field of fire."),
    ],
    counter: "Starfall's ring shows where and when. His shotgun loses at range. Fire burns out in seconds.",
  },
  {
    id: "volta", name: "Volta", role: "duelist", title: "A storm that soaks you first", color: "#3cc8ff", hp: 115, speed: 1.06, radius: 0.29,
    gun: { extends: "famas", name: "Arcline", damage: 30 },
    innate: { name: "Static", detail: "Every 4th hit on the same enemy arcs 15 shock and dazes them." },
    abilities: [
      A("q", "Surge", "zap", 10, "A short dash. Enemies you pass are dazed."),
      A("e", "Arc Probe", "probe", 12, "Fire taser probes: a hit stuns for a second."),
      A("f", "Tide Orb", "drop", 20, "A burst of water soaks a 3 m area. Shock does double to the soaked."),
      A("x", "Stormcaller", "storm", 7, "For 8 s wield the Stormcaller Staff: lightning that chains between enemies."),
    ],
    counter: "Leave the water. Spread out against the staff. The probes are short-ranged.",
  },
  {
    id: "sable", name: "Sable", role: "initiator", title: "The hunter who already knows", color: "#ffb02e", hp: 120, speed: 1, radius: 0.3,
    gun: { extends: "ssg08", name: "Longbow", damage: 95 },
    innate: { name: "Mark of the Hunt", detail: "Enemies she damages are revealed to her team for 2 s." },
    abilities: [
      A("q", "Wisp", "wisp", 20, "A homing orb of light seeks the nearest enemy it sees and marks them for 10 s."),
      A("e", "Echo Pulse", "pulse", 18, "Reveal enemies within 15 m through walls for 2 s. It is loud: they learn where you are."),
      A("f", "Flashbang", "flash", 16, "A flashbang that blinds whoever sees it."),
      A("x", "Hunter's Moon", "moon", 7, "Reveal every enemy to your team for 6 s."),
    ],
    counter: "Shoot the wisp or outrun it. After a pulse, move: they know where she is too.",
  },
  {
    id: "rook", name: "Rook", role: "initiator", title: "Breaks a hold by force", color: "#ff3355", hp: 140, speed: 0.95, radius: 0.33,
    gun: { extends: "xm1014", name: "Breacher", damage: 18 },
    innate: { name: "Battering", detail: "His abilities strip 25 shield from what they hit." },
    abilities: [
      A("q", "Concussion Charge", "charge", 16, "A thrown charge: a second later it dazes and deafens in 4 m."),
      A("e", "Gale", "gust", 10, "A gust shoves enemies, grenades and smoke away down a cone."),
      A("f", "Void Pearl", "vortex", 24, "Opens after 1.2 s and drags everything within 6 m to its heart for 3 s."),
      A("x", "Banshee Wail", "scream", 8, "A scream down a wide cone: dazes, deafens and throws enemies back."),
    ],
    counter: "Run out of the pearl. Gale and Wail need a line of sight. He is slow: kite him.",
  },
  {
    id: "nyx", name: "Nyx", role: "controller", title: "The night follows her", color: "#6c5cff", hp: 125, speed: 1, radius: 0.29,
    gun: { extends: "mp5sd", name: "Hush", damage: 27 },
    innate: { name: "Umbral", detail: "Crouched in darkness she cannot be seen beyond 2 m." },
    abilities: [
      A("q", "Dusk Lantern", "lantern", 22, "A sphere of darkness that blocks sight and swallows light.", 2),
      A("e", "Whisper Stone", "whisper", 15, "A stone that fakes footsteps and gunfire for 12 s."),
      A("f", "Shade Step", "step", 18, "Step into one of your darkness clouds within 25 m."),
      A("x", "Eclipse", "eclipse", 8, "Night falls for 12 s. Your team sees enemies within 8 m of any of you."),
    ],
    counter: "Light burns darkness: Sable's wisp, Lumen's lance, Ignis's fire. The decoy's sounds have no body.",
  },
  {
    id: "mara", name: "Mara", role: "controller", title: "The tide and the frost", color: "#5b8cff", hp: 125, speed: 1, radius: 0.3,
    gun: { extends: "aug", name: "Coldline", damage: 28 },
    innate: { name: "Chill Touch", detail: "Her bullets chill (slow) for a second." },
    abilities: [
      A("q", "Mistwall", "smoke", 24, "A cloud of smoke that blocks sight.", 2),
      A("e", "Rime Flask", "ice", 16, "A sheet of ice: whoever runs on it slides."),
      A("f", "Cold Snap", "snowflake", 20, "A cryo grenade that freezes those who stay in its vapour."),
      A("x", "Whiteout", "blizzard", 8, "A storm 7 m wide: enemies inside are chilled, then frozen solid after 1.5 s."),
    ],
    counter: "Walk, don't run, on ice. Leave Whiteout before it freezes. Rook's Gale blows her smoke away.",
  },
  {
    id: "thorne", name: "Thorne", role: "sentinel", title: "The garden bites", color: "#5edb63", hp: 140, speed: 0.97, radius: 0.31,
    gun: { extends: "scar20", name: "Thornbow", damage: 52, magazine: 12 },
    innate: { name: "Rooted", detail: "After 1.5 s without moving he takes 20% less damage." },
    abilities: [
      A("q", "Thornseed", "seed", 20, "A ring of thorn hedge grows where it lands: low cover nobody walks through.", 2),
      A("e", "Briar Snare", "snare", 20, "A hidden snare: the first enemy to step in is rooted and revealed for 2 s."),
      A("f", "Mending Grove", "grove", 26, "A grove that heals allies within 4 m for 6 s."),
      A("x", "Overgrowth", "vines", 7, "Hedges burst up round a point and root everyone inside for 1.5 s."),
    ],
    counter: "Fire burns hedges fast. Shoot the snare when you spot its glint. Leave the grove.",
  },
  {
    id: "forge", name: "Forge", role: "sentinel", title: "Builds the fort under fire", color: "#2fd6b0", hp: 160, speed: 0.92, radius: 0.34,
    gun: { extends: "m249", name: "Anvil", damage: 30, magazine: 80 },
    innate: { name: "Plating", detail: "Starts each round with a 25-point shield that recharges out of combat." },
    abilities: [
      A("q", "Barricade", "barricade", 16, "Raise a breakable wall three tiles wide where you aim."),
      A("e", "Overclock", "gear", 18, "Allies within 6 m fire 20% faster and reload 30% faster for 6 s."),
      A("f", "Fortify", "shield", 24, "Allies within 6 m gain a 40-point shield."),
      A("x", "Bastion", "fortress", 8, "A wall of steel seven tiles long across your aim, for 15 s."),
    ],
    counter: "Walls break: focus them or blow them up. He is the slowest hero, so flank him.",
  },
  {
    id: "lumen", name: "Lumen", role: "sentinel", title: "The light that brings you back", color: "#ffe27a", hp: 115, speed: 1, radius: 0.29,
    gun: { extends: "m4a1s", name: "Sunline", damage: 30 },
    innate: { name: "Radiance", detail: "Allies within 5 m of her regenerate 3 health a second." },
    abilities: [
      A("q", "Solar Flare", "sun", 18, "A flash that blinds enemies and heals allies who see it for 25."),
      A("e", "Mend", "heart", 12, "Heal the ally under your aim, or yourself, for 60 over 3 s."),
      A("f", "Sunlance", "lance", 24, "A column of sunlight on your aim that follows it and burns, for 4 s."),
      A("x", "Dawn", "dawn", 8, "Bring a fallen ally back where they fell, at half health."),
    ],
    counter: "Focus her first. Her healing is slow. The lance walks: step out of it.",
  },
];

export const heroById = (id: string): HeroDef | undefined => HEROES.find((h) => h.id === id);
/** A hero's body (its actor's id). */
export const heroActor = (id: string): string => `hero-${id}`;

/** Each hero's body: a soldier's, with the hero's health, speed and size. */
export const HERO_ACTORS: readonly ActorDef[] = HEROES.map((h) => ({ ...ACTOR_DEFS[0]!, id: heroActor(h.id), name: h.name, hp: h.hp, speed: h.speed, radius: h.radius, crowdRadius: h.radius + 0.1 }));

// ------------------------------------------------------------------ the shop

export type ShopColor = "weapon" | "vitality" | "spirit";

export interface ShopItem {
  readonly id: string;
  readonly name: string;
  readonly color: ShopColor;
  readonly tier: 1 | 2 | 3;
  readonly price: number;
  readonly detail: string;
  /** Its icon in the shop (ui/hero-icons.ts). */
  readonly icon: string;
  /** What it does, as data the script reads (examples/shardfall/items.ts). */
  readonly effect: ShopEffect;
}

/** An item's effect: multipliers on its holder (1: none), and the script's own rules by name. */
export interface ShopEffect {
  readonly fireRate?: number;
  readonly accuracy?: number;
  readonly reload?: number;
  readonly speed?: number;
  readonly taken?: number;
  /** Max health added. */
  readonly health?: number;
  /** Shares off every cooldown (0.15: 15% shorter). */
  readonly haste?: number;
  /** Ability damage and healing (0.2: 20% more). */
  readonly power?: number;
  /** Ability durations (0.3: 30% longer). */
  readonly duration?: number;
  /** Gun damage healed back (0.25). */
  readonly lifesteal?: number;
  /** Health a second, out of combat for 4 s. */
  readonly regen?: number;
  /** A shield every round (points). */
  readonly shield?: number;
  /** Ultimate points each round. */
  readonly ultimate?: number;
  /** Gun damage against targets above half health (0.18). */
  readonly highHealth?: number;
  /** Headshot damage (0.4). */
  readonly headshot?: number;
  /** Every 4th hit arcs this much shock to a second enemy. */
  readonly tesla?: number;
  /** Immune to stuns and slows, cleansed on each cast. */
  readonly unbroken?: boolean;
  /** Abilities start each round ready, the ultimate costs one point less. */
  readonly overflow?: boolean;
}

export const SHOP_COLORS: readonly { readonly id: ShopColor; readonly name: string; readonly color: string; readonly detail: string }[] = [
  { id: "weapon", name: "Weapon", color: "#ff9a3c", detail: "Your gun: damage, fire rate, lifesteal." },
  { id: "vitality", name: "Vitality", color: "#63d471", detail: "Your body: health, shields, speed." },
  { id: "spirit", name: "Spirit", color: "#b57bff", detail: "Your abilities: power, cooldowns, the ultimate." },
];

/** What each tier costs (each roughly doubles the last, as its power does). */
export const TIER_PRICES = [0, 600, 1500, 3200] as const;
/** Items a hero may hold at once; what selling one gives back. */
export const SHOP_SLOTS = 4;
export const SELL_BACK = 0.5;

const I = (id: string, name: string, color: ShopColor, tier: 1 | 2 | 3, icon: string, detail: string, effect: ShopEffect): ShopItem => ({ id, name, color, tier, price: TIER_PRICES[tier], icon, detail, effect });

export const SHOP_ITEMS: readonly ShopItem[] = [
  I("rapid-rounds", "Rapid Rounds", "weapon", 1, "rapid", "+15% fire rate.", { fireRate: 1.15 }),
  I("steady-hands", "Steady Hands", "weapon", 1, "steady", "20% tighter spread, 20% faster reloads.", { accuracy: 0.8, reload: 1.2 }),
  I("vampiric-rounds", "Vampiric Rounds", "weapon", 2, "vampire", "Your gun's damage heals you for 25% of it.", { lifesteal: 0.25 }),
  I("hollow-point", "Hollow Point", "weapon", 2, "hollow", "+18% gun damage against targets above half health.", { highHealth: 0.18 }),
  I("headhunter", "Headhunter", "weapon", 3, "crosshair", "Headshots deal 40% more.", { headshot: 0.4 }),
  I("tesla-rounds", "Tesla Rounds", "weapon", 3, "tesla", "Every 4th hit arcs 25 shock to a second enemy nearby.", { tesla: 25 }),
  I("vigor", "Vigor", "vitality", 1, "vigor", "+25 max health.", { health: 25 }),
  I("fleetfoot", "Fleetfoot", "vitality", 1, "boot", "+8% move speed.", { speed: 1.08 }),
  I("second-wind", "Second Wind", "vitality", 2, "wind", "Out of combat for 4 s, regenerate 6 health a second.", { regen: 6 }),
  I("bulwark", "Bulwark", "vitality", 2, "bulwark", "A 35-point shield at the start of every round.", { shield: 35 }),
  I("colossus", "Colossus", "vitality", 3, "colossus", "+60 max health and 10% less damage taken.", { health: 60, taken: 0.9 }),
  I("unbroken", "Unbroken", "vitality", 3, "unbroken", "Immune to stuns and slows; each cast cleanses you.", { unbroken: true }),
  I("quickened", "Quickened", "spirit", 1, "hourglass", "15% shorter cooldowns.", { haste: 0.15 }),
  I("arcane-focus", "Arcane Focus", "spirit", 1, "focus", "Abilities deal and heal 20% more.", { power: 0.2 }),
  I("ultimate-font", "Ultimate Font", "spirit", 2, "font", "+1 ultimate point every round.", { ultimate: 1 }),
  I("lingering-spell", "Lingering Spell", "spirit", 2, "linger", "Abilities last 30% longer.", { duration: 0.3 }),
  I("archmage", "Archmage", "spirit", 3, "archmage", "25% shorter cooldowns and 25% more ability power.", { haste: 0.25, power: 0.25 }),
  I("overflow", "Overflow", "spirit", 3, "overflow", "Abilities start every round ready, and your ultimate costs a point less.", { overflow: true }),
];

export const shopItemById = (id: string): ShopItem | undefined => SHOP_ITEMS.find((i) => i.id === id);

// ------------------------------------------------------------------ the match

/** The economy (Shards, ◆). */
export const ECONOMY = { start: 800, win: 1000, loss: 700, lossStreak: 250, lossStreakMost: 3, kill: 200, assist: 75, shard: 300 } as const;
/** The round: seconds to prepare (the first, with hero select, longer), the round itself, the shard's fall and charge. */
export const SHARDFALL_TIMES = { select: 25, prepare: 12, round: 100, shardAt: 20, shardWarning: 3, charge: 8 } as const;
/** The shard's circle (m). */
export const SHARD_RADIUS = 3.5;
