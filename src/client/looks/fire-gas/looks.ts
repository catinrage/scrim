/**
 * Fire and gas's looks (P7a's recipe: a definition, a look, a model; Phases 4–5) and their kill-feed icons.
 *
 * - **Molotov**: a bottle in the right hand (`grenade` hold); pulling its pin lights its rag — a lighter's flick and
 *   the rag catching (`pin: "lighter"`) — and the rag burns in the hand and in flight, a flickering light round it
 *   by night (`wick`); where it lands its glass bursts, fuel splashes out and catches with a whoomph (`shatter`),
 *   and the fire area's look takes over; a warm orange arc.
 * - **Gas grenade**: a canister thrown as the grenades are, a hollow ring when it bounces; once it rests it lies at
 *   its cloud's heart jetting yellow-green gas out of its top with a harsh hiss while the cloud swells (`vent`); a
 *   sickly green arc.
 * - **Flamethrower**: the wand at the hip (`hip`), its tanks on its bearer's back (`pack`: the hose run from them to
 *   the wand), the `stream` fire style — a stream of burning fuel, its light, haze, smoke, drops and scorch, and the
 *   pilot light at the nozzle (`stream`) — no shot voice but its loops (`sound.stream`: the pilot's hiss, the roar, a
 *   crackle), the hose coupled off and on in the refill (`belt-box`).
 *
 * APPEND ONLY.
 */
import { RAG_TIP } from "./models";
import type { GrenadeLook, IconDef, ItemLook, StreamLook, StreamVoice } from "../types";

/** A thrown one's trail: its arc's colour, dimmer (the grenades'). */
const trail = (arc: readonly [number, number, number]): [number, number, number] => [arc[0] * 0.35, arc[1] * 0.35, arc[2] * 0.35];

/** Thrown ones are drawn this much larger than life (the grenades' 1.62: they read from the camera's height). */
const THROWN_SCALE = 1.62;

const MOLOTOV_GRENADE: GrenadeLook = {
  scale: 1.5,
  half: 0.12,
  radius: 0.04,
  shader: 2,
  arc: [2.6, 1.05, 0.3],
  trail: trail([2.6, 1.05, 0.3]),
  ring: 0.5,
  wick: { at: RAG_TIP, size: 0.075, bright: 2.4, light: [2.2, 0.95, 0.3], reach: 3.2 },
  shatter: { shards: 22, glass: [0.08, 0.2, 0.09], speed: 3.2, drops: 26, whoomph: 1.6, light: [7, 3, 0.9], reach: 8 },
};

const GAS_GRENADE_LOOK: GrenadeLook = {
  scale: THROWN_SCALE,
  half: 0.095,
  radius: 0.05,
  shader: 2,
  arc: [1.3, 2.0, 0.35],
  trail: trail([1.3, 2.0, 0.35]),
  ring: 0.4,
  vent: { time: 5, color: [0.42, 0.6, 0.15], rate: 26, reach: 1.4 },
};

/**
 * The stream: 60 blobs a second at 17 m/s, 0.09 m out of the nozzle growing to 0.62 m at full range, a jet of
 * unburnt fuel for the first 0.5 m; a big warm light that flickers; black smoke rolling off it.
 */
const STREAM: StreamLook = {
  rate: 60,
  speed: 17,
  linger: 0.4,
  size: [0.09, 0.62],
  bright: 2.2,
  jet: 0.5,
  light: [4.2, 1.75, 0.5],
  lightRadius: 10,
  flicker: 0.3,
  smoke: { rate: 16, color: [0.035, 0.032, 0.03], alpha: 0.5, size: [0.35, 1.9], life: [1.8, 3], rise: 1.1 },
  drips: 14,
  haze: 0.55,
  scorch: 0.5,
  pilot: { size: 0.045, color: [1.6, 0.8, 0.5], light: [0.9, 0.45, 0.2], reach: 1.8 },
};

/** Its loops: the pilot's thin hiss, the roar's rumble and whoosh, the burning fuel's crackle. */
const STREAM_VOICE: StreamVoice = {
  pilot: { freq: 5200, gain: 0.05 },
  roar: { low: 260, freq: 900, q: 0.6, gain: 1.35 },
  crackle: { rate: 24, gain: 0.12 },
};

export const FIRE_GAS_LOOKS: readonly ItemLook[] = [
  {
    id: "molotov",
    model: "molotov",
    hold: "grenade",
    reload: "none",
    fire: "throw",
    grenade: MOLOTOV_GRENADE,
    sound: { draw: "grenade", bounce: "solid", pin: "lighter", shatter: "bottle" },
    icon: "molotov",
    short: "Molotov",
  },
  {
    id: "gas-grenade",
    model: "gas-grenade",
    hold: "grenade",
    reload: "none",
    fire: "throw",
    grenade: GAS_GRENADE_LOOK,
    sound: { draw: "grenade", bounce: "hollow", vent: "gas" },
    icon: "gas-grenade",
    short: "Gas",
  },
  {
    id: "flamethrower",
    model: "flamethrower",
    hold: "hip",
    holdOffset: { forward: 0.03, up: 0.02 },
    reload: "belt-box",
    fire: "stream",
    sound: { stream: STREAM_VOICE, reload: { light: 0.8, bolt: "handle" }, draw: "rifle", clatter: 1.7 },
    icon: "flamethrower",
    pack: "flamethrower-tanks",
    stream: STREAM,
  },
];

/** Side-view silhouettes in the kill feed's 64 × 20 frame, the business end to the right. */
export const FIRE_GAS_ICONS: readonly IconDef[] = [
  {
    // The bottle lying along the frame, neck right: the body, the shoulder, the neck and lip, the rag out of it and
    // its flame.
    id: "molotov",
    path: [
      "M14 6.2H33Q35.6 6.2 37.6 7.8L41.4 9H47.6V11.6H41.4L37.6 12.8Q35.6 14.4 33 14.4H14Q12.6 14.4 12.6 13V7.6Q12.6 6.2 14 6.2Z",
      "M47.6 8.4H49.4V12.2H47.6Z",
      "M49.4 9.4L53.4 10.4L56 13.6L54.4 14.2L52.4 11.8L49.4 11.2Z",
      "M55.6 11.6Q58.2 9.2 57 5.2Q60.8 7.6 60.6 11Q60.4 14.4 57.2 15.2Q58.4 13.2 55.6 11.6Z",
    ].join(""),
  },
  {
    // The canister on its side, fuze right: the body, its band, the vent ring, the fuze and spoon, the ring; a wisp.
    id: "gas-grenade",
    path: [
      "M19 5.4H37.6V15.6H19Q17.6 15.6 17.6 14.2V6.8Q17.6 5.4 19 5.4Z",
      "M38.4 6.2H41V14.8H38.4Z",
      "M41 8.6H45.6V12.4H41Z",
      "M45.6 9.2L30 4.2L30.4 3.2L46.4 8.4Z",
      "M47.4 11.6A2 2 0 1 1 47.4 11.5Z",
      "M46.6 6.2Q50.6 3.4 54.6 5.2Q58.4 6.8 61 4.4Q59.8 8.6 55.2 8.2Q51.2 7.6 47.4 8.2Z",
    ].join(""),
  },
  {
    // The flamethrower: the valve body and the hose's stub at the back, the rear grip, the barrel, the heat
    // shield, the front grip, the nozzle, and a tongue of flame out of it.
    id: "flamethrower",
    path: [
      "M4 6.6H16.8V11.8H4Z",
      "M1 10.2H4V12.6H1Z",
      "M8.4 11.8H12.8L11.4 18.6H7Z",
      "M16.8 8H44.6V10.4H16.8Z",
      "M24 6.6H41.6V11.8H24Z",
      "M30.2 11.8H33.2L32.6 17.8H29.6Z",
      "M44.6 7.2L49.2 6.4V12L44.6 11.2Z",
      "M49.2 7.4Q54.6 5 59.6 7.4Q63.4 9.2 62.6 9.4Q58.2 10.6 54.6 12.2Q51.4 13 49.2 11Z",
    ].join(""),
  },
];
