/**
 * Phase 6's looks (P7a's recipe: a definition, a look, a model): the bandage
 * and the medkit in the right hand as a grenade is (`consume`: nothing out of
 * a muzzle), the ammo box carried by its handle (`deploy`), the gas mask and
 * night vision worn (`none`: never raised — the soldier shader draws them on
 * the head, client/systems/kit-worn.ts) — and thermal goggles, worn as night
 * vision is. What the channel bar calls each
 * channel (`channel`), what they sound like (`use`, `wear`: audio/synth-
 * equipment.ts), and their icons — side views in the kill feed's 64 × 20
 * frame, as the guns' are.
 */
import type { IconDef, ItemLook } from "../types";

const circle = (cx: number, cy: number, r: number, cw = true): string =>
  `M${cx} ${cy - r}A${r} ${r} 0 1 ${cw ? 1 : 0} ${cx} ${cy + r}A${r} ${r} 0 1 ${cw ? 1 : 0} ${cx} ${cy - r}Z`;

export const EQUIPMENT_LOOKS: readonly ItemLook[] = [
  {
    id: "bandage",
    model: "bandage",
    hold: "grenade",
    reload: "none",
    fire: "consume",
    sound: { draw: "grenade", clatter: 0.25, use: "bandage" },
    icon: "bandage",
    channel: { label: "Bandaging", hands: "wrap" },
  },
  {
    id: "medkit",
    model: "medkit",
    hold: "grenade",
    reload: "none",
    fire: "consume",
    sound: { draw: "grenade", clatter: 0.5, use: "medkit" },
    icon: "medkit",
    channel: { label: "Medkit", hands: "case" },
  },
  {
    id: "ammo-box",
    model: "ammo-box",
    hold: "grenade",
    reload: "none",
    fire: "deploy",
    sound: { draw: "grenade", clatter: 1, use: "crate" },
    icon: "ammo-box",
    short: "Ammo",
    channel: { label: "Placing ammo box", hands: "set-down" },
  },
  {
    id: "gas-mask",
    model: "gas-mask",
    hold: "grenade",
    reload: "none",
    fire: "none",
    sound: { draw: "grenade", wear: "mask" },
    icon: "gas-mask",
    short: "Mask",
    channel: { label: "Mask on", off: "Mask off", hands: "face" },
  },
  {
    id: "night-vision",
    model: "night-vision",
    hold: "grenade",
    reload: "none",
    fire: "none",
    sound: { draw: "grenade", wear: "goggles" },
    icon: "night-vision",
    short: "NV",
    channel: { label: "Night vision on", off: "Night vision off", hands: "brow" },
  },
  {
    id: "thermal",
    model: "thermal",
    hold: "grenade",
    reload: "none",
    fire: "none",
    sound: { draw: "grenade", wear: "thermal" },
    icon: "thermal",
    short: "Thermal",
    channel: { label: "Thermal on", off: "Thermal off", hands: "brow" },
  },
];

export const EQUIPMENT_ICONS: readonly IconDef[] = [
  {
    // The roll end on (its core and a turn of the gauze), its tail run out to the right.
    id: "bandage",
    path: [circle(22, 10, 7.6), circle(22, 10, 5.3, false), circle(22, 10, 4.5), circle(22, 10, 1.9, false), "M29.4 12.2H48.6Q53 12.2 55.2 15.4L52.4 17.2Q50.8 15.3 48.4 15.3H27.6Z"].join(""),
  },
  {
    // The case, its handle on top, the cross cut through it.
    id: "medkit",
    path: [
      "M19.5 5H44.5Q46 5 46 6.5V17Q46 18.5 44.5 18.5H19.5Q18 18.5 18 17V6.5Q18 5 19.5 5Z",
      "M30.5 7.2H33.5V10.2H36.6V13.2H33.5V16.2H30.5V13.2H27.4V10.2H30.5Z",
      "M27 4.6V2.6Q27 1.4 28.2 1.4H35.8Q37 1.4 37 2.6V4.6H35.2V3.1H28.8V4.6Z",
    ].join(""),
  },
  {
    // An ammo can: the lid's rim, the handle, the latch, a stencilled line.
    id: "ammo-box",
    path: [
      "M14 7.4H50V17.2Q50 18.6 48.6 18.6H15.4Q14 18.6 14 17.2Z",
      "M12.6 4.4H51.4V6.8H12.6Z",
      "M26 4V2.2Q26 1.2 27 1.2H37Q38 1.2 38 2.2V4H36.4V2.7H27.6V4Z",
      "M50.6 7.6H53.4V11.8H50.6Z",
      "M18 11.6H40V13H18ZM18 14.4H33V15.6H18Z",
    ].join(""),
  },
  {
    // A mask side on, facing right: the face piece and its eye, the filter canister forward and down, the strap back.
    id: "gas-mask",
    path: [
      "M22 3.4Q30 1.4 36 4Q40.6 6 41 10.6Q41.2 13.6 39 15.6L35 18.6H27Q21 18 19.6 12.6Q18.6 6 22 3.4Z",
      circle(34, 8.4, 2.9, false),
      "M41.8 13.2L50.4 15.8L48.7 19.9L40.2 17.3Z",
      "M18.8 7.2L9.6 6.2V7.9L18.6 9Z",
    ].join(""),
  },
  {
    // Night vision side on: the tube and its lens, the eyecup behind, the mount arm up to the helmet, the battery.
    id: "night-vision",
    path: [
      "M26.4 8.2H44Q46.8 8.2 46.8 11.6Q46.8 15 44 15H26.4Z",
      "M47.4 8.8H49.2V14.4H47.4Z",
      "M20 9H25.8V14.2H20Q18.8 14.2 18.8 13V10.2Q18.8 9 20 9Z",
      "M29.2 7.6L25 2H28.6L32.8 7.6Z",
      "M34 5H40.6V7.6H34Z",
      "M41.2 8.2H42.4V15H41.2Z",
    ].join(""),
  },
  {
    // Thermal goggles side on: a boxy housing, the wide objective's hood flaring forward to its lens, the eyecup behind,
    // the mount arm up to the helmet, two buttons on top, a vent cut along the side.
    id: "thermal",
    path: [
      "M26 7.4H43Q44.4 7.4 44.4 8.8V14.6Q44.4 16 43 16H26Z",
      "M30 10.9H40.6V12.1H30Z",
      "M45 7.4L49.6 5V18.4L45 16Z",
      "M50.2 5.6H51.8V17.8H50.2Z",
      "M20 8.8H25.4V14.6H20Q18.8 14.6 18.8 13.4V10Q18.8 8.8 20 8.8Z",
      "M29.2 7L25 2H28.6L32.8 7Z",
      "M35 5.2H38V7H35ZM39.4 5.2H41.6V7H39.4Z",
    ].join(""),
  },
];
