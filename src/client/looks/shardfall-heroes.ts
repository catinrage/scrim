/**
 * Shardfall's heroes' bodies (sim/content/shardfall.ts HERO_ACTORS): each a silhouette of its own — headgear, what it
 * wears over the torso, its build — in its own colours, its hero's colour on the shoulders. Its side shows in the
 * ring round its feet (client/looks/actor-looks.ts). A duelist is slim, a tank broad. Each wears only parts the soldier
 * shader already holds for the sandbox's sides and the other actors (client/shader-needs.ts): a hero adds no program.
 */
import { CAMO, HEAD, PACK, TORSO, type Rgb, type SkinLook } from "../rig/skins";
import { heroActor } from "../../sim/content/shardfall";
import type { ActorLook } from "./actor-looks";

const SKIN: Rgb = [0.36, 0.21, 0.14];
const DARK_SKIN: Rgb = [0.16, 0.085, 0.05];
const PALE_SKIN: Rgb = [0.52, 0.34, 0.25];

/** A hero's kit: what it wears, over a plain base. */
function kit(hero: string, name: string, note: string, o: Partial<SkinLook> & Pick<SkinLook, "head" | "torso" | "cloth" | "vest">): SkinLook {
  return {
    id: heroActor(hero), name, note, pack: PACK.None, camo: CAMO.None, legCamo: CAMO.None, rolled: false, knees: false,
    torsoSize: [0.17, 0.26, 0.28], pants: [0.03, 0.03, 0.034], strap: [0.05, 0.05, 0.055], boot: [0.03, 0.03, 0.032],
    glove: [0.035, 0.035, 0.04], packColor: [0.05, 0.05, 0.055], face: SKIN, camoA: [0, 0, 0], camoB: [0, 0, 0],
    gear: [0.03, 0.03, 0.035], neck: o.cloth, patch: 1, ...o,
  };
}

const look = (hero: string, color: Rgb, sleeve: number, skin: SkinLook): ActorLook => ({ id: heroActor(hero), color, sleeve, skin });

export const SHARDFALL_ACTOR_LOOKS: readonly ActorLook[] = [
  // Vex: a slim shadow in a balaclava and a hex weave, violet at the seams.
  look("vex", [0.42, 0.06, 0.95], 0.9, kit("vex", "Vex", "Hex weave, balaclava, soft shoes", {
    head: HEAD.Balaclava, torso: TORSO.Sneak, torsoSize: [0.145, 0.235, 0.27], camo: CAMO.Hex, legCamo: CAMO.Hex, soft: true,
    cloth: [0.022, 0.012, 0.04], pants: [0.018, 0.01, 0.03], vest: [0.08, 0.02, 0.16], strap: [0.2, 0.04, 0.38],
    camoA: [0.06, 0.02, 0.11], camoB: [0.012, 0.006, 0.02], face: [0.02, 0.01, 0.03], gear: [0.5, 0.1, 0.9],
  })),
  // Ignis: a fire-eater with his head wrapped, sleeves rolled, a scorched hoodie.
  look("ignis", [1, 0.2, 0.02], 0.6, kit("ignis", "Ignis", "Headwrap, scorched hoodie, sleeves rolled", {
    head: HEAD.Headwrap, torso: TORSO.Hoodie, rolled: true, pack: PACK.Satchel, face: DARK_SKIN,
    cloth: [0.06, 0.025, 0.012], pants: [0.025, 0.02, 0.018], vest: [0.3, 0.07, 0.01], strap: [0.12, 0.05, 0.02],
    packColor: [0.1, 0.04, 0.015], gear: [0.55, 0.12, 0.02], glove: [0.05, 0.03, 0.02],
  })),
  // Volta: a visor and a light rig, deep navy with live cyan.
  look("volta", [0.05, 0.55, 1], 0.8, kit("volta", "Volta", "Visor, light rig, conductor's knee pads", {
    head: HEAD.Visor, torso: TORSO.LightRig, knees: true, torsoSize: [0.16, 0.25, 0.28],
    cloth: [0.01, 0.025, 0.06], pants: [0.008, 0.016, 0.04], vest: [0.02, 0.18, 0.35], strap: [0.02, 0.3, 0.55],
    gear: [0.1, 0.7, 1], face: PALE_SKIN,
  })),
  // Sable: a hunter's boonie and bandolier, amber leathers, a bedroll on her back.
  look("sable", [1, 0.45, 0.04], 0.75, kit("sable", "Sable", "Boonie hat, bandolier, bedroll", {
    head: HEAD.Boonie, torso: TORSO.Bandolier, pack: PACK.Bedroll, camo: CAMO.Woodland,
    cloth: [0.12, 0.075, 0.03], pants: [0.05, 0.04, 0.025], vest: [0.3, 0.16, 0.04], strap: [0.2, 0.1, 0.03],
    camoA: [0.08, 0.06, 0.025], camoB: [0.04, 0.03, 0.015], packColor: [0.16, 0.1, 0.05], gear: [0.32, 0.2, 0.08],
  })),
  // Rook: a breacher in a helmet and heavy plate, broad, crimson under white.
  look("rook", [1, 0.03, 0.08], 1, kit("rook", "Rook", "Helmet, heavy plate, broad", {
    head: HEAD.Helmet, torso: TORSO.Heavy, knees: true, bulk: 1.15, torsoSize: [0.21, 0.3, 0.3], pack: PACK.Assault,
    cloth: [0.18, 0.012, 0.02], pants: [0.035, 0.03, 0.03], vest: [0.42, 0.41, 0.4], strap: [0.12, 0.01, 0.015],
    packColor: [0.1, 0.01, 0.015], gear: [0.5, 0.5, 0.5],
  })),
  // Nyx: hooded, near black, an indigo weave that drinks the light.
  look("nyx", [0.12, 0.08, 1], 0.95, kit("nyx", "Nyx", "Deep hood, indigo weave", {
    head: HEAD.Hood, torso: TORSO.Sneak, camo: CAMO.Hex, legCamo: CAMO.Hex, soft: true, torsoSize: [0.155, 0.245, 0.28],
    cloth: [0.012, 0.01, 0.04], pants: [0.008, 0.007, 0.022], vest: [0.03, 0.02, 0.12], strap: [0.06, 0.04, 0.25],
    camoA: [0.03, 0.02, 0.09], camoB: [0.005, 0.004, 0.012], gear: [0.02, 0.015, 0.06], face: [0.1, 0.07, 0.12],
  })),
  // Mara: a fur hood and parka in glacier blue, snow camo.
  look("mara", [0.08, 0.28, 1], 0.7, kit("mara", "Mara", "Fur hood, parka, snow camo", {
    head: HEAD.FurHood, torso: TORSO.Parka, camo: CAMO.Snow, legCamo: CAMO.Snow, torsoSize: [0.18, 0.27, 0.29],
    cloth: [0.2, 0.28, 0.42], pants: [0.12, 0.16, 0.24], vest: [0.05, 0.12, 0.35], strap: [0.04, 0.08, 0.2],
    camoA: [0.55, 0.62, 0.72], camoB: [0.3, 0.38, 0.5], gear: [0.75, 0.75, 0.72], face: PALE_SKIN,
  })),
  // Thorne: a warden of the hedges, hooded in green with a pack of seed.
  look("thorne", [0.06, 0.75, 0.08], 0.85, kit("thorne", "Thorne", "Green hood, woodland chest rig, seed pack", {
    head: HEAD.Hood, torso: TORSO.ChestRig, pack: PACK.Ruck, camo: CAMO.Woodland, legCamo: CAMO.Woodland,
    cloth: [0.04, 0.09, 0.03], pants: [0.035, 0.05, 0.025], vest: [0.03, 0.14, 0.04], strap: [0.08, 0.06, 0.03],
    camoA: [0.06, 0.13, 0.04], camoB: [0.02, 0.04, 0.015], packColor: [0.07, 0.06, 0.03], gear: [0.05, 0.12, 0.03], face: DARK_SKIN,
  })),
  // Forge: the broadest body on the field, a visored engineer in teal and steel.
  look("forge", [0.02, 0.7, 0.5], 1, kit("forge", "Forge", "Visor, heavy plate, assault pack", {
    head: HEAD.Visor, torso: TORSO.Heavy, knees: true, bulk: 1.25, torsoSize: [0.22, 0.32, 0.31], pack: PACK.Assault,
    cloth: [0.05, 0.08, 0.08], pants: [0.04, 0.05, 0.05], vest: [0.2, 0.22, 0.22], strap: [0.02, 0.35, 0.25],
    packColor: [0.12, 0.13, 0.13], gear: [0.03, 0.5, 0.36], glove: [0.06, 0.06, 0.06],
  })),
  // Lumen: white and gold, a cap, a light rig over white.
  look("lumen", [1, 0.7, 0.18], 0.7, kit("lumen", "Lumen", "Cap, white cloth, a gold light rig", {
    head: HEAD.Cap, torso: TORSO.LightRig, torsoSize: [0.16, 0.25, 0.28],
    cloth: [0.62, 0.6, 0.55], pants: [0.3, 0.29, 0.27], vest: [0.6, 0.42, 0.1], strap: [0.5, 0.33, 0.06],
    gear: [0.7, 0.5, 0.1], boot: [0.25, 0.2, 0.12], face: PALE_SKIN,
  })),
];
