/** Deadwatch's infected share anatomy with the Hollow. Their proportions, exposed
 * flesh, clothing and the minerals or spores growing through it vary by strain. */
import type { ActorLook } from "./actor-looks";
import { HOLLOW_SKINS } from "./nightfall/sides";
import { HEAD, INFECTION, TORSO, TASK_FORCE, type Rgb, type SkinLook } from "../rig/skins";

type Strain = NonNullable<SkinLook["infection"]>;
const { Wasted, Scarred, Plated, Crawling, Spines, Colony, Crest } = INFECTION;
const bone: Rgb = [0.58, 0.46, 0.29];
const rust: Rgb = [0.47, 0.14, 0.046];
const ash: Rgb = [0.31, 0.34, 0.24];
const sick: Rgb = [0.35, 0.39, 0.14];

function infected(id: string, name: string, infection: Strain, bulk: number, torsoSize: Rgb, cloth: Rgb,
  face: Rgb, gear: Rgb, head: number = HEAD.Skull, torso: number = TORSO.Ribs): ActorLook {
  const skin: SkinLook = {
    ...HOLLOW_SKINS[0]!, id, name, head, torso, infection, bulk, torsoSize, cloth, face, gear,
    neck: face, boot: face, glove: face, pants: [0.078, 0.069, 0.052],
    vest: infection === Plated ? cloth : bone,
  };
  return { id, color: cloth, sleeve: 0.85, skin };
}

// Keep palette order stable. Bulk scales the limbs independently of the chest.
export const DEADWATCH_ACTOR_LOOKS: readonly ActorLook[] = [
  infected("infected-shambler", "Shambler", Wasted, 0.81, [0.14, 0.215, 0.27], [0.16, 0.21, 0.124], [0.3, 0.39, 0.25], bone),
  infected("infected-runner", "Runner", Scarred, 0.75, [0.12, 0.18, 0.24], [0.44, 0.068, 0.035], [0.45, 0.29, 0.19], rust, HEAD.Hood, TORSO.Hoodie),
  infected("infected-brute", "Brute", Scarred, 1.49, [0.23, 0.3, 0.34], [0.23, 0.3, 0.15], [0.3, 0.35, 0.2], bone),
  infected("infected-plated", "Plated", Plated, 1.12, [0.19, 0.26, 0.31], [0.095, 0.15, 0.18], ash, [0.62, 0.42, 0.09], HEAD.Helmet, TORSO.Heavy),
  infected("infected-reaper", "Reaper", Spines, 1.52, [0.26, 0.32, 0.37], [0.35, 0.055, 0.044], [0.41, 0.19, 0.14], bone),
  infected("infected-crawler", "Crawler", Crawling, 0.64, [0.12, 0.15, 0.17], [0.24, 0.25, 0.16], ash, bone),
  infected("infected-bloater", "Bloater", Colony, 1.29, [0.3, 0.33, 0.39], [0.36, 0.38, 0.11], sick, [0.71, 0.51, 0.057], HEAD.Hood, TORSO.Parka),
  infected("infected-stalker", "Stalker", Wasted, 0.79, [0.13, 0.18, 0.24], [0.05, 0.09, 0.105], ash, rust, HEAD.Balaclava, TORSO.Sneak),
  infected("infected-gunner", "Gunner", Plated, 0.93, [0.18, 0.23, 0.29], [0.18, 0.15, 0.09], ash, bone, HEAD.Helmet, TORSO.Carrier),
  infected("infected-bomber", "Bomb carrier", Scarred, 1.03, [0.21, 0.24, 0.29], [0.48, 0.14, 0.026], ash, rust, HEAD.Hood, TORSO.Heavy),
  infected("infected-scorched", "Scorched", Plated, 1.13, [0.2, 0.26, 0.32], [0.056, 0.045, 0.036], [0.18, 0.106, 0.067], rust, HEAD.Visor, TORSO.Heavy),
  infected("infected-herald", "Herald", Crest, 0.97, [0.19, 0.24, 0.33], [0.24, 0.063, 0.2], [0.35, 0.23, 0.3], [0.78, 0.26, 0.52], HEAD.Hood, TORSO.Parka),
  infected("infected-parasite", "Leech", Spines, 0.76, [0.12, 0.17, 0.25], [0.38, 0.07, 0.09], [0.43, 0.13, 0.15], rust),
  infected("infected-marksman", "Deadeye husk", Wasted, 0.77, [0.16, 0.21, 0.29], [0.17, 0.2, 0.09], ash, bone, HEAD.Hood, TORSO.Bandolier),
  infected("infected-wraith", "Wraith", Spines, 0.72, [0.115, 0.17, 0.25], [0.041, 0.052, 0.11], ash, [0.23, 0.49, 0.58], HEAD.Balaclava, TORSO.Sneak),
  infected("infected-juggernaut", "Juggernaut", Plated, 1.43, [0.29, 0.32, 0.39], [0.12, 0.16, 0.19], ash, rust, HEAD.Visor, TORSO.Heavy),
  infected("infected-broodmother", "Broodmother", Colony, 1.46, [0.32, 0.34, 0.42], [0.16, 0.28, 0.056], sick, [0.43, 0.73, 0.093], HEAD.Hood, TORSO.Parka),
  infected("infected-revenant", "Storm revenant", Spines, 1.44, [0.26, 0.31, 0.39], [0.065, 0.19, 0.32], [0.18, 0.28, 0.32], [0.23, 0.63, 0.77]),
  infected("infected-mother", "Crimson mother", Crest, 1.51, [0.34, 0.35, 0.44], [0.44, 0.026, 0.054], [0.39, 0.21, 0.19], [0.86, 0.17, 0.067], HEAD.Hood, TORSO.Parka),
  { id: "deadwatch-operative", color: [0.32, 0.48, 0.52], sleeve: 0.8, skin: { ...TASK_FORCE[0]!, id: "deadwatch-operative", name: "Operative", cloth: [0.08, 0.16, 0.18], vest: [0.13, 0.15, 0.17], strap: [0.26, 0.21, 0.12] } },
];
