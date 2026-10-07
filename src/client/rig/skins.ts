/**
 * Team skins (like Counter-Strike's agents): four faction looks per team, the
 * sim's `Soldier.skin` indexing its team's list (sim/skins.ts) — the kits a
 * team look wears (client/looks/team-looks.ts TEAM_LOOKS: a team's colours
 * and its skins, by its definition's id). One table serves everything: the
 * soldier shader's palette is generated from the team looks' kits
 * (render/glsl/entity-soldier-skins.ts), and the settings menu shows their
 * names, notes and swatches.
 *
 * A skin is a parameter set, not a new shader: the uniform's colours and camo,
 * the headgear, the vest or rig, the pack, sleeves, gloves and face — shapes
 * that differ from above (where the camera looks), not only colours. Every
 * look keeps its team's identity where the camera looks: crimson or cobalt
 * on the head and shoulders (plus the team ring on the ground and the
 * silhouette edge, drawn for everyone), so the teams read at a glance at any
 * hour. The kits stay dark or cool (never sand-coloured: a raider in khaki
 * vanished on sand, soldier track, PLAN §10), the arctic kit's white aside.
 */
/** A colour in linear light (the shader's albedo). */
export type Rgb = readonly [number, number, number];

/** Headgear, as the shader numbers it (entity-soldier-heads.ts). */
export const HEAD = { Shemagh: 0, Hood: 1, Headwrap: 2, Cap: 3, Helmet: 4, Visor: 5, FurHood: 6, Boonie: 7, Balaclava: 8, Peak: 9, Skull: 10 } as const;
/** What is worn over the torso (entity-soldier-parts.ts vestColor); `Suit`: a suit's own cloth, all over (an armour's: client/looks/armour/suits.ts). */
export const TORSO = { Bandolier: 0, Hoodie: 1, ChestRig: 2, TanCarrier: 3, Carrier: 4, Heavy: 5, Parka: 6, LightRig: 7, Sneak: 8, Jacket: 9, Ribs: 10, Suit: 11 } as const;
/** On the back. */
export const PACK = { None: 0, Satchel: 1, Bedroll: 2, Assault: 3, Ruck: 4 } as const;
/**
 * The cloth's pattern (tops, sleeves, trousers); appended for the armours' suits: `Hex`, a fine hexagonal weave (the
 * stealth suit), and `Quilt`, padded channels stitched round the limbs (the bomb suit).
 */
export const CAMO = { None: 0, Tiger: 1, Woodland: 2, Snow: 3, Denim: 4, Hex: 5, Quilt: 6 } as const;

export interface SkinLook {
  /** Settings id (remembered in the preferences): unique across every team. */
  readonly id: string;
  readonly name: string;
  /** A line for the settings menu. */
  readonly note: string;
  readonly head: number;
  readonly torso: number;
  readonly pack: number;
  /** Pattern on the top and sleeves, and on the trousers. */
  readonly camo: number;
  readonly legCamo: number;
  /** Sleeves rolled up (bare forearms). */
  readonly rolled: boolean;
  /** Knee pads. */
  readonly knees: boolean;
  /** The torso's half extents (m: chest out, across, up the spine); the classic kits are (0.17, 0.26, 0.28). */
  readonly torsoSize: Rgb;
  /** Top and sleeves, trousers, vest or rig, webbing, boots, gloves (bare hands: skin), pack, the face (skin, balaclava or paint). */
  readonly cloth: Rgb;
  readonly pants: Rgb;
  readonly vest: Rgb;
  readonly strap: Rgb;
  readonly boot: Rgb;
  readonly glove: Rgb;
  readonly packColor: Rgb;
  readonly face: Rgb;
  /** The camo's two overlay colours (its base is the cloth or the trousers). */
  readonly camoA: Rgb;
  readonly camoB: Rgb;
  /** The one colour of the headgear that is not the team's (a cap's shades, a visor, fur, a brim), and the neck's. */
  readonly gear: Rgb;
  readonly neck: Rgb;
  // appended (Heist: the thief and the guard)
  /** How much of the team's colour its shoulders wear (1 when absent: a patch on each; 0: none — plain sleeves). */
  readonly patch?: number;
  /** Soft shoes: slim, laceless, quiet (absent: boots). */
  readonly soft?: boolean;
  // appended (the actors' looks, client/looks/actor-looks.ts: a skeleton)
  /** Bare bones: its limbs, shoulders and hands drawn thin (the shader's BONES). Absent: a body in its clothes. */
  readonly bones?: boolean;
  // appended (the armours' suits: client/looks/armour/suits.ts)
  /** How thick its limbs, shoulders, hands and neck are drawn against a body in its clothes (a padded suit's: over 1). Absent: 1. */
  readonly bulk?: number;
}

/** How thin a bare-bones body's limbs are drawn against a clothed one's (the shader's BONE_THIN, and its shadow's capsules). */
export const BONE_THIN = 0.46;

/**
 * The teams' colours where the camera looks (a team look's `color`: the soldier shader's TEAM; the ring's paint is
 * its own): the raiders' crimson, the task force's cobalt, and the N-team proofs' militia's emerald.
 */
export const RAIDERS_COLOR: Rgb = [0.62, 0.03, 0.07];
export const TASK_FORCE_COLOR: Rgb = [0.05, 0.19, 0.78];
export const MILITIA_COLOR: Rgb = [0.03, 0.4, 0.09];
/** The deathmatch's `everyone` (foundation P6b): violet, a colour no side wears — every one of them is an enemy. */
export const FREE_COLOR: Rgb = [0.34, 0.05, 0.6];

const SKIN_TONE: Rgb = [0.36, 0.21, 0.14];
const CLASSIC_TORSO: Rgb = [0.17, 0.26, 0.28];
/** A neck in the team's colour, a shade darker (a scarf, a neckerchief). */
const neckOf = (c: Rgb): Rgb => [c[0] * 0.6, c[1] * 0.6, c[2] * 0.6];
const RAIDERS_NECK = neckOf(RAIDERS_COLOR);

/** The raiders' kits. */
export const RAIDERS: readonly SkinLook[] = [
  {
    id: "desert",
    name: "Desert Raiders",
    note: "Earth-brown tunic, shemagh, bandolier, satchel",
    head: HEAD.Shemagh,
    torso: TORSO.Bandolier,
    pack: PACK.Satchel,
    camo: CAMO.None,
    legCamo: CAMO.None,
    rolled: false,
    knees: false,
    torsoSize: CLASSIC_TORSO,
    cloth: [0.12, 0.094, 0.062],
    pants: [0.082, 0.072, 0.052],
    vest: [0.2, 0.11, 0.055],
    strap: [0.12, 0.065, 0.035],
    boot: [0.11, 0.075, 0.045],
    glove: [0.16, 0.11, 0.065],
    packColor: [0.17, 0.12, 0.075],
    face: SKIN_TONE,
    camoA: [0, 0, 0],
    camoB: [0, 0, 0],
    gear: SKIN_TONE,
    neck: RAIDERS_NECK,
  },
  {
    id: "street",
    name: "Street Crew",
    note: "Hoodie in the crew's colours, black jeans, balaclava",
    head: HEAD.Hood,
    torso: TORSO.Hoodie,
    pack: PACK.None,
    camo: CAMO.None,
    legCamo: CAMO.Denim,
    rolled: false,
    knees: false,
    torsoSize: [0.165, 0.25, 0.28],
    cloth: [0.032, 0.03, 0.03],
    pants: [0.03, 0.034, 0.045],
    vest: [0.032, 0.03, 0.03],
    strap: [0.42, 0.4, 0.37],
    boot: [0.46, 0.45, 0.43],
    glove: SKIN_TONE,
    packColor: [0.032, 0.03, 0.03],
    face: [0.018, 0.017, 0.018],
    camoA: [0.06, 0.07, 0.09],
    camoB: [0.012, 0.014, 0.02],
    gear: [0.018, 0.017, 0.018],
    neck: [0.032, 0.03, 0.03],
  },
  {
    id: "guerrilla",
    name: "Guerrilla",
    note: "Tiger-stripe jungle camo, headwrap, chest rig, bedroll",
    head: HEAD.Headwrap,
    torso: TORSO.ChestRig,
    pack: PACK.Bedroll,
    camo: CAMO.Tiger,
    legCamo: CAMO.Tiger,
    rolled: true,
    knees: false,
    torsoSize: CLASSIC_TORSO,
    cloth: [0.07, 0.078, 0.038],
    pants: [0.066, 0.072, 0.036],
    vest: [0.085, 0.08, 0.04],
    strap: [0.045, 0.042, 0.022],
    boot: [0.025, 0.025, 0.024],
    glove: [0.3, 0.175, 0.115],
    packColor: [0.075, 0.07, 0.036],
    face: [0.3, 0.175, 0.115],
    camoA: [0.018, 0.016, 0.01],
    camoB: [0.13, 0.12, 0.062],
    gear: [0.1, 0.1, 0.082],
    neck: RAIDERS_NECK,
  },
  {
    id: "mercenary",
    name: "Mercenary",
    note: "Coyote plate carrier, cap and shades",
    head: HEAD.Cap,
    torso: TORSO.TanCarrier,
    pack: PACK.None,
    camo: CAMO.None,
    legCamo: CAMO.None,
    rolled: false,
    knees: false,
    torsoSize: [0.18, 0.27, 0.28],
    cloth: [0.036, 0.038, 0.033],
    pants: [0.05, 0.045, 0.034],
    vest: [0.2, 0.14, 0.078],
    strap: [0.11, 0.078, 0.045],
    boot: [0.11, 0.085, 0.055],
    glove: [0.045, 0.042, 0.038],
    packColor: [0.2, 0.14, 0.078],
    face: SKIN_TONE,
    camoA: [0, 0, 0],
    camoB: [0, 0, 0],
    gear: [0.01, 0.01, 0.012],
    neck: [0.036, 0.038, 0.033],
  },
];

/** The task force's kits. */
export const TASK_FORCE: readonly SkinLook[] = [
  {
    id: "taskforce",
    name: "Task Force",
    note: "Black fatigues, plate carrier, helmet with night vision",
    head: HEAD.Helmet,
    torso: TORSO.Carrier,
    pack: PACK.Assault,
    camo: CAMO.None,
    legCamo: CAMO.None,
    rolled: false,
    knees: true,
    torsoSize: CLASSIC_TORSO,
    cloth: [0.03, 0.034, 0.042],
    pants: [0.026, 0.029, 0.036],
    vest: [0.035, 0.038, 0.042],
    strap: [0.06, 0.065, 0.07],
    boot: [0.04, 0.04, 0.045],
    glove: [0.045, 0.045, 0.05],
    packColor: [0.06, 0.065, 0.07],
    face: SKIN_TONE,
    camoA: [0, 0, 0],
    camoB: [0, 0, 0],
    gear: [0.03, 0.03, 0.03],
    neck: [0.03, 0.034, 0.042],
  },
  {
    id: "swat",
    name: "Urban SWAT",
    note: "All black, heavy vest and shoulder armour, visored helmet",
    head: HEAD.Visor,
    torso: TORSO.Heavy,
    pack: PACK.None,
    camo: CAMO.None,
    legCamo: CAMO.None,
    rolled: false,
    knees: true,
    torsoSize: [0.19, 0.28, 0.29],
    cloth: [0.017, 0.019, 0.026],
    pants: [0.017, 0.019, 0.024],
    vest: [0.021, 0.023, 0.029],
    strap: [0.042, 0.045, 0.052],
    boot: [0.018, 0.018, 0.02],
    glove: [0.018, 0.018, 0.02],
    packColor: [0.021, 0.023, 0.029],
    face: [0.014, 0.014, 0.017],
    camoA: [0, 0, 0],
    camoB: [0, 0, 0],
    gear: [0.012, 0.016, 0.02],
    neck: [0.014, 0.014, 0.017],
  },
  {
    id: "arctic",
    name: "Arctic",
    note: "Winter whites, fur-trimmed parka hood, big pack",
    head: HEAD.FurHood,
    torso: TORSO.Parka,
    pack: PACK.Ruck,
    camo: CAMO.Snow,
    legCamo: CAMO.Snow,
    rolled: false,
    knees: false,
    torsoSize: [0.19, 0.28, 0.29],
    cloth: [0.4, 0.42, 0.45],
    pants: [0.34, 0.36, 0.39],
    vest: [0.27, 0.28, 0.3],
    strap: [0.15, 0.16, 0.17],
    boot: [0.26, 0.26, 0.26],
    glove: [0.16, 0.16, 0.17],
    packColor: [0.44, 0.46, 0.49],
    face: SKIN_TONE,
    camoA: [0.16, 0.17, 0.19],
    camoB: [0.26, 0.28, 0.32],
    gear: [0.55, 0.52, 0.47],
    neck: [0.4, 0.42, 0.45],
  },
  {
    id: "recon",
    name: "Recon",
    note: "Woodland camo, boonie hat, light rig and a ruck",
    head: HEAD.Boonie,
    torso: TORSO.LightRig,
    pack: PACK.Ruck,
    camo: CAMO.Woodland,
    legCamo: CAMO.Woodland,
    rolled: false,
    knees: false,
    torsoSize: CLASSIC_TORSO,
    cloth: [0.1, 0.092, 0.058],
    pants: [0.094, 0.086, 0.054],
    vest: [0.062, 0.066, 0.036],
    strap: [0.045, 0.046, 0.028],
    boot: [0.09, 0.07, 0.045],
    glove: [0.075, 0.066, 0.042],
    packColor: [0.07, 0.072, 0.04],
    face: [0.16, 0.14, 0.085],
    camoA: [0.035, 0.045, 0.022],
    camoB: [0.065, 0.042, 0.022],
    gear: [0.1, 0.092, 0.058],
    neck: [0.1, 0.092, 0.058],
  },
];

/**
 * The N-team proofs' militia (test-militia: the unit tests, the `teams-three` scenario; never in the sandbox): the
 * raiders' kits worn in its own colour — its scarves and neckerchiefs too.
 */
export const MILITIA: readonly SkinLook[] = RAIDERS.map((k) => ({
  ...k,
  id: `militia-${k.id}`,
  name: `Militia ${k.name.replace(/ Raiders$/, "")}`,
  neck: k.neck === RAIDERS_NECK ? neckOf(MILITIA_COLOR) : k.neck,
}));

/**
 * The deathmatch's free-for-all (`everyone`, foundation P6b): both sides' kits — eight looks, so a crowd of fighters
 * seldom doubles up — worn in violet, the raiders' scarves and neckerchiefs too.
 */
export const FREE_FOR_ALL: readonly SkinLook[] = [...RAIDERS, ...TASK_FORCE].map((k) => ({
  ...k,
  id: `ffa-${k.id}`,
  neck: k.neck === RAIDERS_NECK ? neckOf(FREE_COLOR) : k.neck,
}));

// ------------------------------------------------------------------ appended (Heist: thieves and guards)

/**
 * The heist's sides (sim/content/teams.ts `thieves`, `guards`), each a character of its own, not a soldier in other
 * cloth: a thief is dark from head to foot, and his crew's teal — a cool colour that keeps to the dark — is only the
 * band round his balaclava and the stitching of his sling; a guard wears his firm's amber where a night watchman
 * does, on the reflective braces of his jacket and the piping of his cap.
 */
export const THIEVES_COLOR: Rgb = [0.03, 0.42, 0.4];
export const GUARDS_COLOR: Rgb = [0.78, 0.4, 0.03];

const SOOT: Rgb = [0.02, 0.02, 0.023];
/** A torch's lens, unlit: pale glass. */
const LENS: Rgb = [0.5, 0.55, 0.6];

/**
 * The thieves' kits: a close dark knit and a balaclava, soft shoes, nothing that rattles — a sling with the tool roll
 * on it — and no pack: what they carry out rides on the back; their light is the flashlight on the shoulder strap, as
 * everyone's. Slim: no vest, no helmet.
 */
export const THIEVES: readonly SkinLook[] = [
  {
    id: "thief-prowler",
    name: "Prowler",
    note: "Black knit and balaclava, soft shoes",
    head: HEAD.Balaclava,
    torso: TORSO.Sneak,
    pack: PACK.None,
    camo: CAMO.None,
    legCamo: CAMO.None,
    rolled: false,
    knees: false,
    torsoSize: [0.155, 0.235, 0.275],
    cloth: [0.022, 0.024, 0.03],
    pants: [0.02, 0.022, 0.027],
    vest: [0.075, 0.048, 0.03],
    strap: [0.05, 0.053, 0.058],
    boot: [0.03, 0.03, 0.033],
    glove: [0.085, 0.088, 0.095],
    packColor: [0.022, 0.024, 0.03],
    face: SOOT,
    camoA: [0, 0, 0],
    camoB: [0, 0, 0],
    gear: LENS,
    neck: [0.022, 0.024, 0.03],
    patch: 0,
    soft: true,
  },
  {
    id: "thief-climber",
    name: "Second Storey",
    note: "Charcoal knit with the sleeves pushed up, dark denim, a teal gaiter",
    head: HEAD.Balaclava,
    torso: TORSO.Sneak,
    pack: PACK.None,
    camo: CAMO.None,
    legCamo: CAMO.Denim,
    rolled: true,
    knees: false,
    torsoSize: [0.15, 0.228, 0.275],
    cloth: [0.05, 0.052, 0.056],
    pants: [0.024, 0.03, 0.045],
    vest: [0.07, 0.07, 0.05],
    strap: [0.035, 0.036, 0.04],
    boot: [0.04, 0.035, 0.03],
    glove: [0.03, 0.03, 0.034],
    packColor: [0.05, 0.052, 0.056],
    face: SOOT,
    camoA: [0.05, 0.056, 0.07],
    camoB: [0.012, 0.014, 0.02],
    gear: LENS,
    neck: neckOf(THIEVES_COLOR),
    patch: 0,
    soft: true,
  },
];

/**
 * The guards' kits: a night watchman's uniform — a peaked cap with the firm's badge, a jacket with reflective braces
 * and a pale panel across the back, a duty belt — bare hands, polished shoes; nothing of a soldier's.
 */
export const GUARDS: readonly SkinLook[] = [
  {
    id: "guard-watch",
    name: "Night Watch",
    note: "Navy jacket with reflective braces, a peaked cap and its badge",
    head: HEAD.Peak,
    torso: TORSO.Jacket,
    pack: PACK.None,
    camo: CAMO.None,
    legCamo: CAMO.None,
    rolled: false,
    knees: false,
    torsoSize: [0.18, 0.268, 0.28],
    cloth: [0.03, 0.042, 0.082],
    pants: [0.024, 0.031, 0.058],
    vest: [0.016, 0.019, 0.03],
    strap: [0.05, 0.05, 0.055],
    boot: [0.022, 0.022, 0.025],
    glove: SKIN_TONE,
    packColor: [0.016, 0.019, 0.03],
    face: SKIN_TONE,
    camoA: [0, 0, 0],
    camoB: [0, 0, 0],
    gear: [0.5, 0.52, 0.5],
    neck: [0.016, 0.019, 0.03],
    patch: 0,
  },
  {
    id: "guard-patrol",
    name: "Patrol",
    note: "Grey shirt under the braces, navy trousers, the same cap",
    head: HEAD.Peak,
    torso: TORSO.Jacket,
    pack: PACK.None,
    camo: CAMO.None,
    legCamo: CAMO.None,
    rolled: false,
    knees: false,
    torsoSize: [0.186, 0.276, 0.286],
    cloth: [0.13, 0.14, 0.16],
    pants: [0.026, 0.03, 0.044],
    vest: [0.02, 0.024, 0.04],
    strap: [0.045, 0.045, 0.05],
    boot: [0.022, 0.022, 0.025],
    glove: SKIN_TONE,
    packColor: [0.02, 0.024, 0.04],
    face: SKIN_TONE,
    camoA: [0, 0, 0],
    camoB: [0, 0, 0],
    gear: [0.52, 0.52, 0.48],
    neck: [0.13, 0.14, 0.16],
    patch: 0,
  },
];
