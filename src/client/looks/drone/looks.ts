/**
 * The drone's looks (docs/tracks/drone.md): the kit's item look (P7a's recipe: the folded quad carried in the right
 * hand as a grenade is, set down on the floor ahead as its channel runs — the ammo box's hands), its icon (a side view
 * in the kill feed's 64 × 20 frame), and DRONE_LOOKS — how each drone definition (DRONES) is drawn, flies to the eye
 * and sounds: its models, the scale it is drawn at, its rotors' strobe, its lights, its feed and its loop's voice.
 */
import { ESCORT_ROLES } from "../../../sim/content/escort-drones";
import type { ModelId } from "../model-types";
import type { IconDef, ItemLook } from "../types";
import { ESCORT_AIRFRAMES, ESCORT_SCALES, type DroneAirframe } from "./airframes";
import { ESCORT_ICONS } from "./escort-icons";

const CORE_ITEM_LOOKS: readonly ItemLook[] = [
  {
    id: "drone",
    model: "drone-kit",
    hold: "grenade",
    reload: "none",
    fire: "deploy",
    sound: { draw: "grenade", clatter: 0.6, use: "crate", handling: "drone" },
    icon: "drone",
    short: "Drone",
    channel: { label: "Launching drone", hands: "set-down" },
  },
];

const circle = (cx: number, cy: number, r: number, cw = true): string =>
  `M${cx} ${cy - r}A${r} ${r} 0 1 ${cw ? 1 : 0} ${cx} ${cy + r}A${r} ${r} 0 1 ${cw ? 1 : 0} ${cx} ${cy - r}Z`;

export const DRONE_ICONS: readonly IconDef[] = [
  {
    // Side on: the body and its battery, the arms out to the two motors in view, their rotors' blur as thin bars, the
    // camera ball under the nose, the grenade hanging under the belly.
    id: "drone",
    path: [
      "M24 7.2H40Q42.4 7.2 42.4 9.4V11.2Q42.4 13 40.4 13H23.6Q21.6 13 21.6 11.2V9.4Q21.6 7.2 24 7.2Z",
      "M26.4 4.4H36.6V7.2H26.4Z",
      "M10.4 9.2H21.6V10.8H10.4ZM42.4 9.2H53.6V10.8H42.4Z",
      "M9 5.6H13.4V10.4H9ZM50.6 5.6H55V10.4H50.6Z",
      "M1.2 4H21.2V5.2H1.2ZM42.8 4H62.8V5.2H42.8Z",
      circle(44.2, 14, 2.4),
      "M29.2 13H34.8V14.4H29.2Z",
      "M28.2 14.6Q32 13.8 35.8 14.6L36.2 17.2Q32 19.4 27.8 17.2Z",
    ].join(""),
  },
  ...ESCORT_ICONS,
];

/** How a drone definition looks, flies to the eye and sounds (by its DRONES id). */
export interface DroneLook {
  readonly id: string;
  /** Its airframe (rotors turning, and stopped), the grenade in its clamp, its pilot's controller, a station's table. */
  readonly model: ModelId;
  readonly still: ModelId;
  readonly grenade: ModelId;
  readonly controller: ModelId;
  readonly table: ModelId;
  /** Drawn this much larger than life (a 50 cm quad reads at play zoom as a soldier does, a little larger than life). */
  readonly scale: number;
  /** How far it leans into a push (rad per m/s²), at most (rad). */
  readonly lean: number;
  readonly leanMax: number;
  /** The rotors' strobe as a camera sees them (rad/s): turning slowly round, a little faster as they work harder. */
  readonly strobe: number;
  /** Its lights: the nav lights' glow (m), the strobe's blink (s between flashes, s lit). */
  readonly lights: { readonly glow: number; readonly every: number; readonly lit: number };
  /** Its pilot's feed (the camera-feed look over the world: client/systems/drone-view.ts, glsl/post.ts). */
  readonly feed: {
    /** How much of the world the feed shows (m, top to bottom) at its cruise height, and how it widens as it climbs (m per m). */
    readonly view: number;
    readonly widen: number;
    /** How far the view leans toward the pointer (a share of the way, capped at m). */
    readonly lean: number;
    readonly leanMax: number;
    /** A camera's gain: how much brighter it makes the night (×, at full dark). */
    readonly nightGain: number;
  };
  /** Its rotors' whine (audio/drone-loops.ts): the hover's pitch (Hz) and how much it rises flat out. */
  readonly whine: { readonly hz: number; readonly rise: number; readonly gain: number };
  /** A manufactured airframe's own lamp layout, silhouette and powered field. Absent: the piloted quad's. */
  readonly airframe?: DroneAirframe;
}

const CORE_DRONE_LOOK_DEFS: readonly DroneLook[] = [
  {
    id: "quad",
    model: "quad",
    still: "quad-still",
    grenade: "drone-grenade",
    controller: "drone-controller",
    table: "drone-table",
    scale: 1.3,
    lean: 0.03,
    leanMax: 0.32,
    strobe: 9,
    lights: { glow: 0.11, every: 1.1, lit: 0.07 },
    feed: { view: 30, widen: 1.4, lean: 0.25, leanMax: 6, nightGain: 1.9 },
    whine: { hz: 196, rise: 0.22, gain: 0.5 },
  },
];

export const DRONE_ITEM_LOOKS: readonly ItemLook[] = [...CORE_ITEM_LOOKS, ...ESCORT_ROLES.map(role => ({ ...CORE_ITEM_LOOKS[0]!, id: role.id, model: `${role.id}-kit`, icon: role.id, short: role.name.replace(" Drone", ""), channel: { label: `Launching ${role.name.toLowerCase()}`, hands: "set-down" as const } }))];
export const DRONE_LOOK_DEFS: readonly DroneLook[] = [...CORE_DRONE_LOOK_DEFS, ...ESCORT_ROLES.map(role => ({ ...CORE_DRONE_LOOK_DEFS[0]!, id: role.id, model: role.id, still: `${role.id}-still`, scale: ESCORT_SCALES[role.role], airframe: ESCORT_AIRFRAMES[role.role], lean: 0.018, leanMax: 0.2, whine: { hz: role.role === "heavy" ? 165 : 218, rise: 0.2, gain: 0.42 } }))];
