/**
 * Nightfall's sides as they are drawn (sim/content/nightfall.ts `survivors`, `hollow`): their team looks — colour, ring,
 * kits, bearing — and the looks of what light and dark do to the Hollow (their statuses: a chip on the HUD, what shows
 * on the body). No glow in the dark (the owner, 2026-10-02): nothing here gives off light; the Hollow are read at night
 * by their silhouette and by the light that falls on them.
 *
 * - **The survivors**: ordinary people caught out by the night — a night-shift jacket, a hiker's parka and pack, a
 *   hoodie, a raincoat — their side's colour a flare's orange on the shoulders and the cap, which a flashlight picks out.
 * - **The Hollow**: pale and gaunt, ragged — grey skin over the bone, the ribs showing through, thin limbs (the bare
 *   bones' thin limbs), bare hands and feet; or a torn hood and a dark rag of a top over the same pale arms. Stooped
 *   (the `stalker` bearing). Their colour is ash, on nothing but the ring of their own side's feet.
 *
 * APPEND ONLY (the palette's rows follow the team looks' order).
 */
import { CAMO, HEAD, INFECTION, PACK, TORSO, type Rgb, type SkinLook } from "../../rig/skins";
import type { StatusLook } from "../status-looks";
import type { TeamLook } from "../team-looks";
import type { IconDef } from "../types";

/** The survivors' colour: a flare's orange. The Hollow's: ash. */
export const SURVIVORS_COLOR: Rgb = [0.74, 0.25, 0.04];
export const HOLLOW_COLOR: Rgb = [0.3, 0.3, 0.28];

const SKIN_TONE: Rgb = [0.36, 0.21, 0.14];
/** The Hollow's skin: grey, bloodless, faintly green; their ribs and knuckles a shade paler. */
const PALLOR: Rgb = [0.36, 0.37, 0.33];
const BONE_SHOW: Rgb = [0.5, 0.49, 0.42];
/** What is left of their clothes: grime and old dark cloth. */
const RAG: Rgb = [0.035, 0.034, 0.03];
const GRIME: Rgb = [0.06, 0.055, 0.045];

const NONE: Rgb = [0, 0, 0];

/** The survivors' kits. */
export const SURVIVOR_SKINS: readonly SkinLook[] = [
  {
    id: "survivor-shift",
    name: "Night Shift",
    note: "Navy work jacket with orange braces, a cap",
    head: HEAD.Cap,
    torso: TORSO.Jacket,
    pack: PACK.None,
    camo: CAMO.None,
    legCamo: CAMO.None,
    rolled: false,
    knees: false,
    torsoSize: [0.178, 0.266, 0.28],
    cloth: [0.035, 0.045, 0.075],
    pants: [0.05, 0.048, 0.042],
    vest: [0.03, 0.035, 0.05],
    strap: [0.42, 0.16, 0.03],
    boot: [0.07, 0.05, 0.035],
    glove: SKIN_TONE,
    packColor: [0.03, 0.035, 0.05],
    face: SKIN_TONE,
    camoA: NONE,
    camoB: NONE,
    gear: [0.05, 0.05, 0.055],
    neck: [0.035, 0.045, 0.075],
    patch: 0.6,
  },
  {
    id: "survivor-hiker",
    name: "Hiker",
    note: "Olive parka and a packed rucksack, a bush hat",
    head: HEAD.Boonie,
    torso: TORSO.Parka,
    pack: PACK.Ruck,
    camo: CAMO.None,
    legCamo: CAMO.None,
    rolled: false,
    knees: false,
    torsoSize: [0.185, 0.275, 0.285],
    cloth: [0.075, 0.085, 0.05],
    pants: [0.06, 0.055, 0.045],
    vest: [0.07, 0.08, 0.048],
    strap: [0.05, 0.045, 0.035],
    boot: [0.09, 0.06, 0.035],
    glove: SKIN_TONE,
    packColor: [0.16, 0.08, 0.04],
    face: SKIN_TONE,
    camoA: NONE,
    camoB: NONE,
    gear: [0.11, 0.1, 0.075],
    neck: [0.075, 0.085, 0.05],
    patch: 0.5,
  },
  {
    id: "survivor-drifter",
    name: "Drifter",
    note: "Charcoal hoodie and jeans, the hood up",
    head: HEAD.Hood,
    torso: TORSO.Hoodie,
    pack: PACK.Satchel,
    camo: CAMO.None,
    legCamo: CAMO.Denim,
    rolled: false,
    knees: false,
    torsoSize: [0.165, 0.25, 0.28],
    cloth: [0.05, 0.05, 0.052],
    pants: [0.03, 0.036, 0.05],
    vest: [0.05, 0.05, 0.052],
    strap: [0.06, 0.045, 0.03],
    boot: [0.4, 0.39, 0.37],
    glove: SKIN_TONE,
    packColor: [0.1, 0.07, 0.045],
    face: SKIN_TONE,
    camoA: [0.06, 0.07, 0.09],
    camoB: [0.012, 0.014, 0.02],
    gear: [0.05, 0.05, 0.052],
    neck: [0.05, 0.05, 0.052],
    patch: 0.4,
  },
  {
    id: "survivor-raincoat",
    name: "Raincoat",
    note: "A yellow oilskin with the hood up, rubber boots",
    head: HEAD.Hood,
    torso: TORSO.Parka,
    pack: PACK.None,
    camo: CAMO.None,
    legCamo: CAMO.None,
    rolled: false,
    knees: false,
    torsoSize: [0.18, 0.27, 0.285],
    cloth: [0.42, 0.3, 0.035],
    pants: [0.04, 0.042, 0.045],
    vest: [0.38, 0.27, 0.03],
    strap: [0.3, 0.21, 0.025],
    boot: [0.03, 0.035, 0.03],
    glove: SKIN_TONE,
    packColor: [0.38, 0.27, 0.03],
    face: SKIN_TONE,
    camoA: NONE,
    camoB: NONE,
    gear: [0.42, 0.3, 0.035],
    neck: [0.42, 0.3, 0.035],
    patch: 0.3,
  },
];

/** The Hollow's looks. */
export const HOLLOW_SKINS: readonly SkinLook[] = [
  {
    id: "hollow-husk",
    name: "Husk",
    note: "Grey skin over the bone, the ribs showing, rags at the hips, bare feet",
    head: HEAD.Skull,
    torso: TORSO.Ribs,
    pack: PACK.None,
    camo: CAMO.None,
    legCamo: CAMO.None,
    rolled: true,
    knees: false,
    torsoSize: [0.13, 0.205, 0.265],
    cloth: PALLOR,
    pants: RAG,
    vest: BONE_SHOW,
    strap: GRIME,
    boot: PALLOR,
    glove: PALLOR,
    packColor: RAG,
    face: PALLOR,
    camoA: NONE,
    camoB: NONE,
    gear: [0.52, 0.42, 0.27],
    neck: GRIME,
    patch: 0,
    soft: true,
    infection: INFECTION.Wasted,
    bulk: 0.74,
  },
  {
    id: "hollow-wretch",
    name: "Wretch",
    note: "A torn hood and a rag of a top over the same pale, thin arms",
    head: HEAD.Hood,
    torso: TORSO.Hoodie,
    pack: PACK.None,
    camo: CAMO.None,
    legCamo: CAMO.None,
    rolled: true,
    knees: false,
    torsoSize: [0.14, 0.215, 0.27],
    cloth: RAG,
    pants: [0.03, 0.03, 0.028],
    vest: RAG,
    strap: GRIME,
    boot: PALLOR,
    glove: PALLOR,
    packColor: RAG,
    face: PALLOR,
    camoA: NONE,
    camoB: NONE,
    gear: [0.44, 0.29, 0.14],
    neck: GRIME,
    patch: 0,
    soft: true,
    infection: INFECTION.Wasted,
    bulk: 0.74,
  },
];

/** The two sides' team looks, in the palette's order. */
export const NIGHTFALL_TEAM_LOOKS: readonly TeamLook[] = [
  { id: "survivors", css: "#ff9a52", color: SURVIVORS_COLOR, ring: [0.85, 0.32, 0.05], sleeve: 0.95, skins: SURVIVOR_SKINS, safe: { css: "#e69f00", ring: [0.9, 0.42, 0] } },
  { id: "hollow", css: "#c9c6b8", color: HOLLOW_COLOR, ring: [0.36, 0.36, 0.33], sleeve: 1, skins: HOLLOW_SKINS, bearing: "stalker", safe: { css: "#cc79a7", ring: [0.6, 0.19, 0.39] } },
];

/** What light and dark do to the Hollow, as their HUD shows it (no glow on the body: smoke off flesh in a flare's light, a stagger). */
export const NIGHTFALL_STATUS_LOOKS: readonly StatusLook[] = [
  { id: "glare", icon: "status-glare", label: "In the light", color: "#f2d38a", hud: true },
  { id: "searing", icon: "status-searing", label: "Searing", color: "#ff6a3d", hud: true, body: { kind: "haze", wisps: 10, color: [0.16, 0.15, 0.14] } },
  { id: "night-mend", icon: "status-night-mend", label: "Mending in the dark", color: "#8fa3b8", hud: true },
  { id: "rising", icon: "status-rising", label: "Rising", color: "#c9c6b8", hud: true, body: { kind: "wobble", amount: 0.12 } },
  { id: "shrouded", icon: "status-shrouded", label: "Shrouded", color: "#7d8796", hud: true },
];

const circle = (cx: number, cy: number, r: number): string => `M${cx} ${cy - r}A${r} ${r} 0 1 1 ${cx} ${cy + r}A${r} ${r} 0 1 1 ${cx} ${cy - r}Z`;

/** The statuses' icons, in the middle square of the kill feed's frame (x 22–42). */
export const NIGHTFALL_STATUS_ICONS: readonly IconDef[] = [
  // A beam's cone from the left onto a figure's head.
  { id: "status-glare", path: ["M22.6 8.4L35.4 6.2V13.8L22.6 11.6Z", circle(38.6, 7.2, 2.2), "M36.6 10.6H40.6L41.2 18H36Z"].join("") },
  // Three wisps of smoke curling up off a hand.
  { id: "status-searing", path: ["M25 18H39V15.6H25Z", "M27 14.6Q25.2 11.6 27.4 8.6Q29 6.6 27.6 3.2L28.8 2.8Q30.6 6.6 28.6 9.2Q27 11.6 28.4 14.6Z", "M31.4 14.6Q29.8 11 32 8Q33.6 5.4 32.2 2L33.4 1.6Q35.2 5.6 33.2 8.6Q31.4 11.4 32.8 14.6Z", "M35.8 14.6Q34.2 11.6 36.2 9Q37.6 7 36.6 4.2L37.8 3.8Q39.2 7.2 37.4 9.8Q35.8 12 37.2 14.6Z"].join("") },
  // A crescent moon over a cross: mending in the dark.
  { id: "status-night-mend", path: ["M33.8 2.2A6 6 0 1 0 39.8 9.4A4.6 4.6 0 1 1 33.8 2.2Z", "M24.8 12H27V9.8H29V12H31.2V14H29V16.2H27V14H24.8Z"].join("") },
  // A figure on one knee, pushing up.
  { id: "status-rising", path: [circle(34.6, 3.8, 2.2), "M32.4 7H36.4L37.6 12.4L41.2 13.2L40.8 15L35.8 14.2L34.6 11.4L33.2 18H31.2L32 11Z", "M24 18H30V16.6H24Z"].join("") },
  // A figure half swallowed by a dark cloak of shade.
  { id: "status-shrouded", path: [circle(32, 4.4, 2.4), "M28.4 8.2H35.6L37.8 18H26.2Z", "M22.6 18Q24.6 9.4 32 6.6Q39.4 9.4 41.4 18H39.8Q38 11 32 8.4Q26 11 24.2 18Z"].join("") },
];
