/**
 * Buildings, batch 1's looks (the definitions: sim/content/buildings/base.ts): the builder's kit in the hand, and
 * the icons — side views in the kill feed's 64 × 20 frame, as every item's — of the kit and of the first three
 * buildings (the build menu's, and the kill feed's for what a wrecked depot's ammunition does).
 */
import type { IconDef, ItemLook } from "../types";
import type { BuildingLooksBatch } from "./index";
import { BUILDER_KIT_MODEL } from "./kit-model";

/** A circle as a path (clockwise, or the other way to cut a hole: the glyphs fill even-odd). */
const circle = (cx: number, cy: number, r: number, cw = true): string =>
  `M${cx} ${cy - r}A${r} ${r} 0 1 ${cw ? 1 : 0} ${cx} ${cy + r}A${r} ${r} 0 1 ${cw ? 1 : 0} ${cx} ${cy - r}Z`;

/** The kit: a wrench in the right hand, as a blade is held; nothing leaves it, nobody is struck. */
const KIT_LOOK: ItemLook = {
  id: "builder-kit",
  model: "builder-kit",
  hold: "blade",
  holdOffset: { forward: 0.02, up: 0.02 },
  reload: "none",
  fire: "build",
  sound: { draw: "blade", clatter: 0.9 },
  icon: "builder-kit",
  short: "Kit",
  channel: { label: "Building", hands: "work" },
};

const ICONS: readonly IconDef[] = [
  {
    // An adjustable wrench side on, its jaws to the right: the grip and its hang hole, the shank, the open head.
    id: "builder-kit",
    path: ["M10 8H38L43 4.4H53.4V7.9H47.8V12.1H53.4V15.6H43L38 12H10Q7.4 12 7.4 10Q7.4 8 10 8Z", circle(11.2, 10, 1.15, false)].join(""),
  },
  {
    // A floodlight tower: the mast on its splayed feet, the lamp head tipped to the right, three rays out of its lens.
    id: "floodlight",
    path: [
      "M17.6 6.4H20.4V17.4H25.4V19.4H12.6V17.4H17.6Z",
      "M15.2 3.4L24.6 1L27.2 8.6L17.8 11Z",
      "M29.4 3.2L41 0.6L41.5 2.5L29.9 5.1Z",
      "M30.4 6.6L44 7.4L43.9 9.4L30.3 8.6Z",
      "M30 10.2L41.6 14.4L40.9 16.3L29.3 12.1Z",
    ].join(""),
  },
  {
    // A supply depot: two crates and a third on top, the tarp slung over them down to the ground on the left.
    id: "supply-depot",
    path: [
      "M20 10.4H32.6V19.2H20Z",
      "M34 10.4H46.6V19.2H34Z",
      "M27 2.6H39.6V9.2H27Z",
      "M24.6 13.6H28V15.2H24.6ZM38.6 13.6H42V15.2H38.6ZM31.6 5H35V6.6H31.6Z",
      "M26 1.2L11.4 19.2H14.2L27.2 3.2Z",
      "M48 10.4L53.4 19.2H50.6L46.8 12.8Z",
    ].join(""),
  },
  {
    // A med tent end on: the ridge and its two slopes down to the pegs, the door's dark, a cross over it.
    id: "med-tent",
    path: [
      "M32 1.4L54.6 17.6L53.2 19.4H10.8L9.4 17.6Z",
      "M32 9.4L38.6 19.4H25.4Z",
      "M30.8 3.6H33.2V5.6H35.2V7.6H33.2V9.4H30.8V7.6H28.8V5.6H30.8Z",
    ].join(""),
  },
];

/** Batch 1: the kit, and the first three buildings. */
export const BASE_LOOKS: BuildingLooksBatch = {
  id: "base",
  icons: ICONS,
  looks: [KIT_LOOK],
  models: [BUILDER_KIT_MODEL],
};
