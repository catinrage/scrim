/**
 * The taser's look (P7a's recipe: a definition, a look, a model — the models are model.ts): held two-handed as a
 * pistol, its cartridge swapped at the front (`cartridge`: rig/reload-cartridge.ts), the `taser` fire style — no
 * flash of its own: a small kick, a breath of nitrogen, a blue-white spark and a spray of confetti tags out of the
 * cartridge's face, then the probes on their two thin wires, the current's arcs crackling blue-white at
 * the probes while the stun holds, the wires lying slack on the floor a while after, the spent cartridge dropped at
 * the bay on a reload (client/systems/taser.ts) —, its
 * drive stun thrust forward in both hands (`thrust`), its sounds (the cartridge's pop, the clack-clack-clack of the
 * current, the arc across the electrodes: audio/synth-taser.ts) and its kill-feed icon. The probes in flight and
 * lying spent are their projectile look (PROJECTILE_LOOKS).
 */
import type { IconDef, ItemLook, ProjectileLook, WireLook } from "../types";

/** The wires: thin lacquered copper, sagging a little; the current blue-white. */
export const TASER_WIRES: WireLook = {
  color: [0.42, 0.21, 0.08],
  width: 0.0055,
  sag: 0.22,
  arc: [1.5, 2.4, 4.2],
  light: [0.9, 1.5, 3.2],
  reach: 2.8,
  linger: 7,
  tags: 14,
  kick: 0.03,
  shake: 0.01,
  cartridge: [0.03, 0.03, 0.033],
};

export const TASER_LOOK: ItemLook = {
  id: "taser",
  model: "taser",
  hold: "pistol",
  reload: "cartridge",
  fire: "taser",
  wires: TASER_WIRES,
  thrust: true,
  sound: { launch: "taser", draw: "pistol", reload: { light: 1.45, bolt: "slide" }, clatter: 0.55, swing: "arc" },
  icon: "taser",
};

export const TASER_LOOKS: readonly ItemLook[] = [TASER_LOOK];

/** The probes in flight and lying spent: the two darts (model.ts), drawn larger than life so they read from above. */
export const TASER_PROJECTILE_LOOKS: readonly ProjectileLook[] = [{ id: "taser-probes", model: "taser-probes", scale: 2.4, spin: 0 }];

/**
 * Side on, the front to the right: the housing, its lower front block, the cartridge (a notch for its band), the raked
 * grip, the big trigger guard with the trigger in it — and the two wires out of the cartridge's face to their barbs.
 * The shapes meet edge to edge (the glyphs fill even-odd).
 */
export const TASER_ICONS: readonly IconDef[] = [
  {
    id: "taser",
    path: [
      "M6 5.2C6 4.4 6.6 3.8 7.4 3.8H43.6V10.4H7.4C6.6 10.4 6 9.8 6 9Z",
      "M33.6 10.4H43.6V13.4H34.6L33.6 12.4Z",
      "M44.4 3.2H51.8V13.2H44.4Z",
      "M52.6 3.2H56.6C57.6 3.2 58.2 3.8 58.2 4.8V11.6C58.2 12.6 57.6 13.2 56.6 13.2H52.6Z",
      "M9.2 10.4H18.4L16.2 17.8C15.9 18.9 15 19.4 13.9 19.4H8.6C7.3 19.4 6.6 18.5 6.9 17.3Z",
      "M18.4 10.4H33.6V12.2L31.2 16.6H17.4L17.9 14.8H30L31.6 12.2H18.4Z",
      "M20.6 12.2H22.4L21.2 14.4H20.2Z",
      "M58.2 5.9H61.2V6.5H58.2Z",
      "M61.2 5.1L63.4 6.2L61.2 7.3Z",
      "M58.2 9.6L61 10.5L60.8 11.1L58.2 10.3Z",
      "M61 9.7L63.2 11.2L60.8 11.9Z",
    ].join(""),
  },
];
