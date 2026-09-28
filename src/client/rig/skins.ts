/**
 * Team skins (like Counter-Strike's agents): four faction looks per team, the
 * sim's `Soldier.skin` indexing its team's list (sim/skins.ts). One table
 * serves everything: the soldier shader's tables are generated from it
 * (render/glsl/entity-soldier-skins.ts), and the settings menu shows its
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
import { SKINS_PER_TEAM } from "../../sim/skins";
import type { Team } from "../../sim/types";

/** A colour in linear light (the shader's albedo). */
export type Rgb = readonly [number, number, number];

/** Headgear, as the shader numbers it (entity-soldier-heads.ts). */
export const HEAD = { Shemagh: 0, Hood: 1, Headwrap: 2, Cap: 3, Helmet: 4, Visor: 5, FurHood: 6, Boonie: 7 } as const;
/** What is worn over the torso (entity-soldier-parts.ts vestColor). */
export const TORSO = { Bandolier: 0, Hoodie: 1, ChestRig: 2, TanCarrier: 3, Carrier: 4, Heavy: 5, Parka: 6, LightRig: 7 } as const;
/** On the back. */
export const PACK = { None: 0, Satchel: 1, Bedroll: 2, Assault: 3, Ruck: 4 } as const;
/** The cloth's pattern (tops, sleeves, trousers). */
export const CAMO = { None: 0, Tiger: 1, Woodland: 2, Snow: 3, Denim: 4 } as const;

export interface SkinLook {
  /** Settings id (remembered in the preferences): unique across both teams. */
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
}

/** Each team's colour, where the camera looks (the soldier shader's TEAM; the ring's paint is its own). */
export const TEAM_COLOR: readonly [Rgb, Rgb] = [
  [0.62, 0.03, 0.07],
  [0.05, 0.19, 0.78],
];

const SKIN_TONE: Rgb = [0.36, 0.21, 0.14];
const CLASSIC_TORSO: Rgb = [0.17, 0.26, 0.28];
/** A neck in the team's colour, a shade darker (a scarf, a neckerchief). */
const TEAM_NECK = (t: Team): Rgb => [TEAM_COLOR[t][0] * 0.6, TEAM_COLOR[t][1] * 0.6, TEAM_COLOR[t][2] * 0.6];

/** The raiders (team 0). */
const RAIDERS: readonly SkinLook[] = [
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
    neck: TEAM_NECK(0),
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
    neck: TEAM_NECK(0),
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

/** The task force (team 1). */
const TASK_FORCE: readonly SkinLook[] = [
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

/** Every team's skins, in the sim's order (Soldier.skin indexes them). */
export const SKINS: readonly [readonly SkinLook[], readonly SkinLook[]] = [RAIDERS, TASK_FORCE];

/** A soldier's look: its team's skin `skin` (an unknown one: the team's classic look). */
export function skinLook(team: Team, skin: number): SkinLook {
  const list = SKINS[team];
  return list[skin] ?? list[0]!;
}

/** The index in `team`'s list of the skin with settings id `id`, or -1. */
export const skinIndex = (team: Team, id: string): number => SKINS[team].findIndex((s) => s.id === id);

/** The settings ids of a team's skins, in order. */
export const skinIds = (team: Team): readonly string[] => SKINS[team].map((s) => s.id);

/** The skin (index) a player picked for `team` (settings ids, `skinRaiders` / `skinTaskForce`): an unknown id is the classic look. */
export function pickedSkin(picks: { readonly skinRaiders: string; readonly skinTaskForce: string }, team: Team): number {
  return Math.max(0, skinIndex(team, team === 0 ? picks.skinRaiders : picks.skinTaskForce));
}

/** Both teams' looks in the shader's order: team × SKINS_PER_TEAM + skin. */
export const ALL_SKINS: readonly SkinLook[] = [...RAIDERS, ...TASK_FORCE];

if (RAIDERS.length !== SKINS_PER_TEAM || TASK_FORCE.length !== SKINS_PER_TEAM) throw new Error("client/rig/skins.ts: every team has SKINS_PER_TEAM skins");
