/**
 * The melee family's looks (P7a's recipe: a definition, a look, a model; the
 * models are models.ts and shield-model.ts): how each is held and swung, what
 * it leaves in the air and on what it strikes, what it sounds like, its icon.
 *
 * - **Machete**: in the right hand like the knife, swung wide (its own swing
 *   keys: a sweep right to left, an overhead chop wound up first), a bright
 *   steel arc streaming off its edge, a "shing" as it comes out, a heavy
 *   whoosh, wet hits.
 * - **Chainsaw**: low in both hands (the `saw` hold); it cuts, never swings
 *   (the `saw` fire style); its engine's loop putters and screams with its
 *   revs; blue-grey exhaust, a shake at full revs, the chain running; a gas can
 *   in the off hand refuels it (the reload's stages).
 * - **Riot shield**: worn; its bash swings the plate (the `bash` swing), a
 *   blunt blow; rounds leave splats and cracks on it and throw sparks; the thunk
 *   and ping of rounds on it; brought up off the back with a rattle.
 */
import type { IconDef, ItemLook } from "../types";

export const MACHETE_LOOK: ItemLook = {
  id: "machete",
  model: "machete",
  hold: "blade",
  holdOffset: { forward: 0.02, up: 0.02 },
  reload: "none",
  fire: "melee",
  swing: "machete",
  trail: { color: [3.2, 3.3, 3.6], width: 0.03, life: 0.2 },
  sound: { draw: "blade", clatter: 0.85, swing: "machete" },
  icon: "machete",
};

export const CHAINSAW_LOOK: ItemLook = {
  id: "chainsaw",
  model: "chainsaw",
  hold: "saw",
  reload: "refuel",
  fire: "saw",
  saw: { exhaust: [6, 18], shake: 0.016, chain: 14, can: "gas-can" },
  sound: { draw: "rifle", clatter: 1.4, reload: { light: 0.4, bolt: "handle" }, engine: { idle: 62, full: 235, scream: 2400, gain: 0.34 } },
  icon: "chainsaw",
};

export const RIOT_SHIELD_LOOK: ItemLook = {
  id: "riot-shield",
  model: "riot-shield",
  hold: "blade",
  reload: "none",
  fire: "shield",
  swing: "bash",
  toggle: "shield",
  // What a swing into each stance is called, should the dial show one (a flick: it does not, ui/channel-bar.ts).
  modes: [
    { mode: "front", channel: "Bringing the shield up" },
    { mode: "aside", channel: "Swinging the shield aside" },
  ],
  shield: { marks: ["shield-splat", "shield-crack"], sparks: 7, shards: [0.62, 0.72, 0.8] },
  sound: { draw: "rifle", clatter: 1.2, swing: "bash", toggle: "shield", block: "shield" },
  icon: "riot-shield",
};

export const MELEE_LOOKS: readonly ItemLook[] = [MACHETE_LOOK, CHAINSAW_LOOK, RIOT_SHIELD_LOOK];

/** Side on, the business end to the right (the kill feed's 64 × 20 frame). */
export const MELEE_ICONS: readonly IconDef[] = [
  {
    // The machete: a riveted grip, the blade widening to its swept point.
    id: "machete",
    path: [
      "M4 9.2C4 8.1 4.8 7.4 6 7.4H19.5V12.6H6C4.8 12.6 4 11.9 4 10.8Z",
      "M19.5 6.6H22.5V13.4H19.5Z",
      "M22.5 7.6L50 6.2C55 5.9 58.5 6.8 60.8 9.2C58.2 12.3 54 13.6 48 13.4L22.5 12.4Z",
      "M8.6 9.2H10.2V10.8H8.6ZM12.8 9.2H14.4V10.8H12.8ZM17 9.2H18.6V10.8H17Z",
    ].join(""),
  },
  {
    // The chainsaw: the rear handle's loop, the housing, the wrap handle over it, the long bar and its teeth.
    id: "chainsaw",
    path: [
      "M2.5 8.4C2.5 6.6 4 5.6 6 5.6H11.5V8H6.4C5.5 8 5.2 8.6 5.2 9.2C5.2 9.8 5.5 10.4 6.4 10.4H11.5V12.8H6C4 12.8 2.5 11.8 2.5 10Z",
      "M11.5 5.2C11.5 4.2 12.3 3.6 13.5 3.6H24.5C26.5 3.6 27.8 4.8 27.8 6.6V14.6C27.8 15.8 27 16.6 25.8 16.6H13.5C12.3 16.6 11.5 15.8 11.5 14.8Z",
      "M18.5 3.6V1.6C18.5 0.9 19.1 0.4 19.8 0.4H23.2C23.9 0.4 24.5 0.9 24.5 1.6V3.6H23V1.9H20V3.6Z",
      "M27.8 7.4H58.6C60.4 7.4 61.6 8.6 61.6 10C61.6 11.4 60.4 12.6 58.6 12.6H27.8Z",
      "M29 6.1L30.4 7.4H31.4L32.8 6.1L34.2 7.4H35.2L36.6 6.1L38 7.4H39L40.4 6.1L41.8 7.4H42.8L44.2 6.1L45.6 7.4H46.6L48 6.1L49.4 7.4H50.4L51.8 6.1L53.2 7.4H54.2L55.6 6.1L57 7.4Z",
      "M29 13.9L30.4 12.6H31.4L32.8 13.9L34.2 12.6H35.2L36.6 13.9L38 12.6H39L40.4 13.9L41.8 12.6H42.8L44.2 13.9L45.6 12.6H46.6L48 13.9L49.4 12.6H50.4L51.8 13.9L53.2 12.6H54.2L55.6 13.9L57 12.6Z",
    ].join(""),
  },
  {
    // The riot shield, face on: its curved plate, the viewport, the stencil's band.
    id: "riot-shield",
    path: [
      "M20 1.4C27 0.3 37 0.3 44 1.4L43.2 18.6C36.5 19.7 27.5 19.7 20.8 18.6ZM22.4 3.4L22.9 16.8C28.7 17.6 35.3 17.6 41.1 16.8L41.6 3.4C35.5 2.6 28.5 2.6 22.4 3.4Z",
      "M27 4.6H37V7.6H27Z",
      "M24.6 10.2H26.4V14.2H24.6ZM28.4 10.2H30.2V14.2H28.4ZM32 10.2H35.6V11.6H34.5V14.2H33.1V11.6H32ZM37.6 10.2H39.4V14.2H37.6Z",
    ].join(""),
  },
];
