/**
 * Status looks (docs/design/foundation.md §3.10 "Team, status and mode
 * looks"; P7d): how each status effect shows — its HUD chip (icon, name,
 * colour), what it draws on the body of whoever carries it
 * (client/systems/status-fx.ts: flames and smoke and a flickering light,
 * drips and a trail of drops, a green haze, a soft pulse), what it does to
 * the local player's view (client/systems/status-post.ts: a hot edge, a
 * sickly blurred tint) and what it sounds like (audio/status-sound.ts: fire's
 * crackle, a cough, a heartbeat). The systems read these by the status's id,
 * as the sim names it; they never name a status themselves.
 *
 * Icons are in the kill feed's 64 × 20 frame, drawn in its middle square
 * (x 22–42): the HUD's status row shows that square (`STATUS_VIEWBOX`).
 *
 * APPEND ONLY.
 */
import { Registry } from "../../sim/registry";
import type { StatusId } from "../../sim/items/types";
import { snowflake } from "./cryo/looks";
import type { IconDef, IconId } from "./types";
import { ARCANA_STATUS_LOOKS } from "./arcana";
import { NIGHTFALL_STATUS_LOOKS } from "./nightfall/sides";
import { CTF_STATUS_LOOKS } from "./ctf/looks";

/** A linear HDR colour. */
type RGB = readonly [number, number, number];

/** The square of the 64 × 20 frame a status icon is drawn in (the HUD's status row). */
export const STATUS_VIEWBOX = "22 0 20 20";

/** Fire on a body: flames licking up it and smoke off them, a flickering light round it. */
export interface FireBody {
  readonly kind: "fire";
  /** Flames a second at a full dose (lit fire particles up the body), and smoke puffs a second. */
  readonly flames: number;
  readonly smoke: number;
  /** The light it casts (HDR colour × intensity) and how far (m). */
  readonly light: RGB;
  readonly reach: number;
}

/** A wound: drops falling from it, and a trail of them on the floor behind a body that moves. */
export interface DripBody {
  readonly kind: "drips";
  /** Drops a second per unit of the status (bleeding stacks to 3). */
  readonly drops: number;
  /** A drop stamped on the floor every this many metres walked. */
  readonly trail: number;
  readonly color: RGB;
}

/** A haze round the body (gas): wisps rising and curling round it. */
export interface HazeBody {
  readonly kind: "haze";
  /** Wisps a second at a full dose. */
  readonly wisps: number;
  readonly color: RGB;
}

/** A soft glow pulsing up the body (healing). */
export interface PulseBody {
  readonly kind: "pulse";
  /** Pulses a second. */
  readonly rate: number;
  readonly color: RGB;
}

/** The body sways and staggers (the rig: client/rig/sway.ts). */
export interface WobbleBody {
  readonly kind: "wobble";
  /** How far it sways (rad at a full dose). */
  readonly amount: number;
}

/**
 * A current through the body (a taser's stun: client/systems/status-shock.ts): blue-white arcs crackling over it,
 * sparks spitting off it, a flickering light round it; the rig convulses (rig/shock.ts), down on its knees.
 */
export interface ShockBody {
  readonly kind: "shock";
  /** Arcs over the body at once, and how often they jump to new paths (a second). */
  readonly arcs: number;
  readonly flicker: number;
  /** Sparks a second off it. */
  readonly sparks: number;
  /** The arcs' colour (HDR), the light they throw (HDR) and how far (m). */
  readonly color: RGB;
  readonly light: RGB;
  readonly reach: number;
  /** How hard the rig convulses (0..1 at a full dose). */
  readonly convulse: number;
}

/**
 * Ice (the freeze grenade: client/systems/status-ice.ts): a body encased in it — a translucent, faceted shell over it
 * glinting where the light catches it, spikes of ice jutting off it, a crust of ice round its feet, a pale blue cast
 * and frost on it; a puff of breath now and then; the rig frozen in its pose (`still`). Over its last `crack` s the
 * shell cracks, and as it thaws it falls away in shards. A chill is the same, thin: a frost sheen and breath.
 */
export interface IceBody {
  readonly kind: "ice";
  /** How thick its shell is (0..1: a frozen body's whole shell, a chill's light sheen), and how far its spikes jut (0..1). */
  readonly shell: number;
  readonly spikes: number;
  /** The ice's tint (albedo). */
  readonly tint: RGB;
  /** Puffs of breath a second, and their colour (lit). */
  readonly breath: number;
  readonly mist: RGB;
  /** The rig holds its pose while it lasts (frozen solid). */
  readonly still: boolean;
  /** Seconds before it ends that its shell starts cracking, and the shards it falls away in (0: it just fades). */
  readonly crack: number;
  readonly shards: number;
  /** What the thermal view sees: its body this much warmer (< 0: colder). */
  readonly thermal: number;
}

/**
 * A load on the back (Heist: a bag of loot; the rig, client/rig/bearing.ts BURDEN): the body bends to it, its stride
 * grows heavy, the off hand holds the strap at the shoulder.
 */
export interface BurdenBody {
  readonly kind: "burden";
  /** How heavy it shows (0..1 at a full dose). */
  readonly weight: number;
}

/**
 * Bound (Heist: cuffed; the rig, client/rig/bound.ts): down on both knees, the back bowed, the wrists held behind
 * the back.
 */
export interface BoundBody {
  readonly kind: "bound";
  /** How far bound (0..1 at a full dose). */
  readonly amount: number;
}

/**
 * Wet through (appended, surfaces: soaked — client/systems/arcana/wet-bodies.ts): water running off the body in drops,
 * a glisten on it where the light catches it, and the wet it leaves on the ground where it stands and walks (the
 * ground stamps' water: client/systems/arcana/ground-stamps.ts).
 */
export interface WetBody {
  readonly kind: "wet";
  /** Drops a second off it at a full dose, and their colour (lit albedo). */
  readonly drops: number;
  readonly color: RGB;
  /** Glints on it at once at a full dose, and their colour (HDR). */
  readonly glints: number;
  readonly glint: RGB;
  /** The wet it leaves under it at a full dose (the ground stamps' water: below 1 damp ground that dries in seconds), out to this far (m). */
  readonly print: number;
  readonly reach: number;
}

export type BodyLook = FireBody | DripBody | HazeBody | PulseBody | WobbleBody | ShockBody | IceBody | BurdenBody | BoundBody | WetBody;

/** What it does to the local player's view (client/systems/status-post.ts → the composite's layers). */
export interface ScreenLook {
  /** A hot orange edge closing in (fire). */
  readonly burn?: number;
  /** A sickly green tint, a blur and tearing at the edges (gas). */
  readonly gas?: number;
  /** A red pulse at the edges in time with the heart (a wound, stronger with low health). */
  readonly bleed?: number;
}

/** What it sounds like on the body (audio/status-sound.ts): fire's crackle (a loop), a cough, a heartbeat (the local player's), a taser's zap, ice creaking. */
export type StatusSoundId = "crackle" | "cough" | "heartbeat" | "zap" | "creak";

export interface StatusLook {
  readonly id: StatusId;
  readonly icon: IconId;
  /** What the HUD calls it. */
  readonly label: string;
  /** Its chip's colour (CSS). */
  readonly color: string;
  /** Shown in the HUD's status row (spotted is the radar's, not the row's). */
  readonly hud: boolean;
  readonly body?: BodyLook;
  readonly screen?: ScreenLook;
  readonly sound?: StatusSoundId;
}

export const STATUS_LOOK_DEFS: readonly StatusLook[] = [
  { id: "blinded", icon: "status-blinded", label: "Blinded", color: "#f2efe6", hud: true },
  { id: "deafened", icon: "status-deafened", label: "Deafened", color: "#a9c2dc", hud: true },
  { id: "dazed", icon: "status-dazed", label: "Dazed", color: "#e0c96c", hud: true, body: { kind: "wobble", amount: 0.09 } },
  {
    id: "burning",
    icon: "status-burning",
    label: "Burning",
    color: "#ff8a3d",
    hud: true,
    body: { kind: "fire", flames: 80, smoke: 9, light: [2.6, 1.1, 0.3], reach: 5 },
    screen: { burn: 1 },
    sound: "crackle",
  },
  {
    id: "bleeding",
    icon: "status-bleeding",
    label: "Bleeding",
    color: "#e0444c",
    hud: true,
    body: { kind: "drips", drops: 4, trail: 0.55, color: [0.2, 0.012, 0.01] },
    screen: { bleed: 1 },
    sound: "heartbeat",
  },
  {
    id: "gassed",
    icon: "status-gassed",
    label: "Gassed",
    color: "#a9c94a",
    hud: true,
    body: { kind: "haze", wisps: 16, color: [0.42, 0.52, 0.16] },
    screen: { gas: 1 },
    sound: "cough",
  },
  { id: "spotted", icon: "status-spotted", label: "Spotted", color: "#ff6b5e", hud: false },
  { id: "mending", icon: "status-mending", label: "Healing", color: "#62d98f", hud: true, body: { kind: "pulse", rate: 1.1, color: [0.35, 1.6, 0.7] } },
  // appended (Phase 4: the taser) Tased: the current's arcs crackling over the body, its clacks; numb after it.
  {
    id: "stunned",
    icon: "status-stunned",
    label: "Stunned",
    color: "#8fd3ff",
    hud: true,
    body: { kind: "shock", arcs: 4, flicker: 26, sparks: 34, color: [1.6, 2.5, 4.4], light: [0.9, 1.5, 3.2], reach: 2.8, convulse: 1 },
    sound: "zap",
  },
  { id: "numb", icon: "status-numb", label: "Numb", color: "#b9c8d8", hud: true },
  // appended (the freeze grenade) Frozen: encased in ice, still, breathing white, cracking and falling away as it thaws;
  // thawed after it; chilled: a frost sheen and breath.
  {
    id: "frozen",
    icon: "status-frozen",
    label: "Frozen",
    color: "#9fdcff",
    hud: true,
    body: { kind: "ice", shell: 1, spikes: 1, tint: [0.62, 0.8, 0.95], breath: 0.8, mist: [0.85, 0.9, 0.95], still: true, crack: 0.45, shards: 30, thermal: -1.05 },
    sound: "creak",
  },
  { id: "thawed", icon: "status-thawed", label: "Thawed", color: "#b6cde0", hud: true },
  {
    id: "chilled",
    icon: "status-chilled",
    label: "Chilled",
    color: "#7cc4f2",
    hud: true,
    body: { kind: "ice", shell: 0.22, spikes: 0, tint: [0.7, 0.85, 0.97], breath: 1.1, mist: [0.85, 0.9, 0.95], still: false, crack: 0, shards: 0, thermal: -0.4 },
  },
  // appended (Heist) Laden: a bag of loot on the back (its renderer draws it: client/renderers/loot.ts) — a chip that
  // lasts as long as it is carried, and the body bent under it (the rig's burden).
  { id: "laden", icon: "status-laden", label: "Carrying loot", color: "#e8c56a", hud: true, body: { kind: "burden", weight: 1 } },
  // Cuffed: caught — the cuffs are drawn on the body (client/renderers/cuffs.ts), down on its knees with its wrists
  // behind its back (the rig's bound pose).
  { id: "cuffed", icon: "status-cuffed", label: "Cuffed", color: "#ffb648", hud: true, body: { kind: "bound", amount: 1 } },
  { id: "concussed", icon: "status-dazed", label: "Stunned", color: "#e0c96c", hud: true, body: { kind: "wobble", amount: 0.13 } },
  // appended (Heist's takedowns: a sap's blow, content/sap.ts) Out cold: slumped on its knees where it went down, swaying.
  { id: "out", icon: "status-out", label: "Out cold", color: "#b7a6e8", hud: true, body: { kind: "wobble", amount: 0.06 } },
  // appended (Heist: the loot about the depot) A light piece, and a heavy one: the body bends as much as it weighs.
  { id: "laden-light", icon: "status-laden", label: "Carrying loot", color: "#e8c56a", hud: true, body: { kind: "burden", weight: 0.45 } },
  { id: "laden-heavy", icon: "status-laden", label: "Heavy loot", color: "#f0a64a", hud: true, body: { kind: "burden", weight: 1 } },
];

/** Every status's look, by the status's id (a status without one shows nothing of its own). */
export const STATUS_LOOKS = new Registry<StatusLook>("status look").add(...STATUS_LOOK_DEFS);
// appended (Arcana: client/looks/arcana/, batch by batch; their icons are their batch's)
STATUS_LOOKS.add(...ARCANA_STATUS_LOOKS);
// appended (Nightfall: light and dark on the Hollow; their icons are its: client/looks/nightfall/sides.ts)
STATUS_LOOKS.add(...NIGHTFALL_STATUS_LOOKS);
// appended (Capture the Flag: the carrier's chip, client/looks/ctf/looks.ts)
STATUS_LOOKS.add(...CTF_STATUS_LOOKS);

/** The look of status `id` (undefined: none). */
export const statusLookOf = (id: string): StatusLook | undefined => STATUS_LOOKS.find(id);

const circle = (cx: number, cy: number, r: number): string => `M${cx} ${cy - r}A${r} ${r} 0 1 1 ${cx} ${cy + r}A${r} ${r} 0 1 1 ${cx} ${cy - r}Z`;

/** The statuses' icons, in the frame's middle square. */
export const STATUS_ICONS: readonly IconDef[] = [
  // An eye, rays round it: the whiteout.
  { id: "status-blinded", path: ["M22.4 10Q32 1.8 41.6 10Q32 18.2 22.4 10Z", circle(32, 10, 3.6), circle(32, 10, 1.5)].join("") },
  // An ear, rings of sound beside it.
  {
    id: "status-deafened",
    path: [
      "M30 2.5C35 2.5 38 5.8 38 10C38 13 36.4 14.2 35 15.4C33.8 16.4 33.8 18.6 31.4 18.6C29.4 18.6 28.6 17.2 28.6 15.8H30.6C30.6 16.4 31 16.8 31.4 16.8C32.4 16.8 32.4 15.4 33.6 14.2C35 12.8 36 12 36 10C36 6.8 33.6 4.4 30 4.4C26.6 4.4 24.2 6.8 24.2 10H22.2C22.2 5.8 25.4 2.5 30 2.5Z",
      "M30 6.8A3.2 3.2 0 0 1 33.2 10H31.6A1.6 1.6 0 0 0 30 8.4Z",
      "M39.4 6.4L40.9 5.2Q42.8 7.4 42.8 10Q42.8 12.6 40.9 14.8L39.4 13.6Q40.9 12 40.9 10Q40.9 8 39.4 6.4Z",
    ].join(""),
  },
  // Stars circling.
  {
    id: "status-dazed",
    path: [
      "M27.5 2.5L28.8 6.4L32.7 7.7L28.8 9L27.5 12.9L26.2 9L22.3 7.7L26.2 6.4Z",
      "M37 8.6L38 11.5L40.9 12.5L38 13.5L37 16.4L36 13.5L33.1 12.5L36 11.5Z",
      "M29.6 13.4L30.3 15.4L32.3 16.1L30.3 16.8L29.6 18.8L28.9 16.8L26.9 16.1L28.9 15.4Z",
    ].join(""),
  },
  // A flame, a tongue of it cut out inside.
  {
    id: "status-burning",
    path: [
      "M32 1.2C34.2 5.4 39.6 8 39.6 13.2C39.6 17.1 36.3 19.4 32 19.4C27.7 19.4 24.4 17.1 24.4 13.2C24.4 10 26.7 8.1 28 5.8C28.6 8.2 29.6 9.5 31 9.9C30.4 6.9 30.6 4 32 1.2Z",
      "M32 10.8C33.7 12.7 35.2 13.8 35.2 15.6C35.2 17.2 33.8 18.1 32 18.1C30.2 18.1 28.8 17.2 28.8 15.6C28.8 14 30.4 12.9 32 10.8Z",
    ].join(""),
  },
  // A drop, its highlight.
  {
    id: "status-bleeding",
    path: ["M32 1.2C34.8 6.2 39.2 9.9 39.2 13.6C39.2 17.3 36 19.5 32 19.5C28 19.5 24.8 17.3 24.8 13.6C24.8 9.9 29.2 6.2 32 1.2Z", "M28.7 13.6Q28.7 11.6 30 10.1L30.8 10.8Q30 12.2 30.1 13.6Z"].join(""),
  },
  // A cloud of it, drops of it falling.
  {
    id: "status-gassed",
    path: [
      "M26.2 15.4C23.4 15.4 22 13.8 22 12C22 10.2 23.4 8.8 25.3 8.8C25.6 6 27.8 4 30.5 4C32.4 4 34 5 34.8 6.5C35.4 6.3 36 6.2 36.6 6.2C39.7 6.2 41.9 8.5 41.9 11.2C41.9 13.6 40.1 15.4 37.6 15.4Z",
      "M26.2 17.2H28.4V19.2H26.2ZM31 17.2H33.2V19.2H31ZM35.8 17.2H38V19.2H35.8Z",
    ].join(""),
  },
  // Cross-hairs on a ring.
  { id: "status-spotted", path: [circle(32, 10, 6), circle(32, 10, 4.2), "M31.1 1.6H32.9V6.2H31.1ZM31.1 13.8H32.9V18.4H31.1ZM23.6 9.1H28.2V10.9H23.6ZM35.8 9.1H40.4V10.9H35.8Z"].join("") },
  // A cross (a medic's), a pulse cut through it.
  { id: "status-mending", path: ["M29.4 2.4H34.6V7.4H39.6V12.6H34.6V17.6H29.4V12.6H24.4V7.4H29.4Z", "M24.4 10.4H28.2L29.4 8.4L31.4 13L33.2 9.6H39.6V10.6H33.8L31.3 14.9L29.3 10.4L28.8 11.4H24.4Z"].join("") },
  // appended (Phase 4: the taser) A lightning bolt; numb: the bolt in a ring, struck through.
  { id: "status-stunned", path: "M34.6 1.2L25.4 11.2H31.2L28.2 18.8L38.6 8H32.6Z" },
  { id: "status-numb", path: [circle(32, 10, 8.6), circle(32, 10, 7), "M33.6 3.8L27.6 10.6H31.4L29.6 16.2L36.4 9H32.4Z", "M26.2 4.8L27.4 3.6L37.8 15.2L36.6 16.4Z"].join("") },
  // appended (the freeze grenade) A snowflake; thawed: a small one in a ring, struck through; chilled: a thermometer
  // run low, its scale beside it, a small flake off it.
  { id: "status-frozen", path: snowflake(32, 10, 9) },
  { id: "status-thawed", path: [circle(32, 10, 8.6), circle(32, 10, 7), snowflake(32, 10, 5.2), "M26.2 4.8L27.4 3.6L37.8 15.2L36.6 16.4Z"].join("") },
  {
    id: "status-chilled",
    path: [
      "M31.8 3.2A1.5 1.5 0 0 1 34.8 3.2V12.1A3.4 3.4 0 1 1 31.8 12.1Z",
      "M36 3.6H38.4V4.6H36ZM36 6.2H37.8V7.2H36ZM36 8.8H38.4V9.8H36Z",
      snowflake(26.4, 6.2, 3.6),
    ].join(""),
  },
  // appended (Heist) A sack tied at its neck, a band cut round it.
  {
    id: "status-laden",
    path: ["M28.4 1.6H35.6L34.3 5.2Q40.6 8.6 40.6 13.8Q40.6 18.8 32 18.8Q23.4 18.8 23.4 13.8Q23.4 8.6 29.7 5.2Z", "M29.6 5.3H34.4V6.7H29.6Z", "M27.2 12.6H36.8V14.2H27.2Z"].join(""),
  },
  // Two bracelets and the link between them.
  { id: "status-cuffed", path: [circle(27.2, 10, 4.9), circle(27.2, 10, 3.1), circle(36.8, 10, 4.9), circle(36.8, 10, 3.1), "M30.6 9.1H33.4V10.9H30.6Z"].join("") },
  // Out cold: a big Z and a small one over it.
  { id: "status-out", path: ["M23.6 8.6H32.4V10.6L26.8 16.4H32.4V18.4H23.6V16.4L29.2 10.6H23.6Z", "M33.6 1.6H40.4V3.2L36.2 7.4H40.4V9H33.6V7.4L37.8 3.2H33.6Z"].join("") },
];
