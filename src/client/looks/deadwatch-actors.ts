/** Each infected silhouette has its own palette and body shape, independent of its team. */
import type { ActorLook } from "./actor-looks";
import { HOLLOW_SKINS } from "./nightfall/sides";
import { HEAD, TORSO } from "../rig/skins";

const husk = HOLLOW_SKINS[0]!;
const hood = HOLLOW_SKINS[1]!;
export const DEADWATCH_ACTOR_LOOKS: readonly ActorLook[] = [
  { id: "infected-shambler", color: [0.32, 0.41, 0.26], sleeve: 0.9, skin: { ...husk, id: "infected-shambler", name: "Shambler", face: [0.3, 0.39, 0.25], pants: [0.11, 0.13, 0.1] } },
  { id: "infected-runner", color: [0.53, 0.24, 0.16], sleeve: 0.8, skin: { ...hood, id: "infected-runner", name: "Runner", cloth: [0.4, 0.12, 0.06], torsoSize: [0.12, 0.18, 0.24], face: [0.45, 0.32, 0.22] } },
  { id: "infected-brute", color: [0.27, 0.4, 0.3], sleeve: 1, skin: { ...husk, id: "infected-brute", name: "Brute", torsoSize: [0.23, 0.3, 0.34], cloth: [0.23, 0.3, 0.15], face: [0.3, 0.35, 0.2] } },
  { id: "infected-plated", color: [0.3, 0.38, 0.42], sleeve: 0.7, skin: { ...hood, id: "infected-plated", name: "Plated", head: HEAD.Helmet, torso: TORSO.Heavy, cloth: [0.13, 0.19, 0.22], vest: [0.15, 0.21, 0.25], face: [0.3, 0.39, 0.25], bones: false } },
  { id: "infected-reaper", color: [0.55, 0.15, 0.12], sleeve: 0.9, skin: { ...husk, id: "infected-reaper", name: "Reaper", torsoSize: [0.26, 0.32, 0.37], cloth: [0.35, 0.08, 0.06], face: [0.5, 0.23, 0.14], pants: [0.12, 0.055, 0.04] } },
];
