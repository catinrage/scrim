/**
 * Arcana, batch 2 — elements: the icons (the kill feed's 64 × 20 frame, side on, the business end to the right; the
 * glyphs fill even-odd, so a shape drawn inside another is cut out of it and pieces side by side never overlap).
 */
import { snowflake } from "../cryo/looks";
import type { IconDef } from "../types";

const circle = (cx: number, cy: number, r: number): string => `M${cx} ${cy - r}A${r} ${r} 0 1 1 ${cx} ${cy + r}A${r} ${r} 0 1 1 ${cx} ${cy - r}Z`;
const R = (x: number, y: number, w: number, h: number): string => `M${x} ${y}h${w}v${h}h${-w}z`;

export const ELEMENTS_ICONS: readonly IconDef[] = [
  {
    // The flask on its side, neck right: its bulb with a flake of rime cut out of it, the neck in two lengths either
    // side of its collar, the lip, the cork — and shards of ice springing from where it breaks.
    id: "rime-flask",
    path: [
      circle(20, 10, 7.6),
      snowflake(20, 10, 5),
      R(27.9, 7.9, 2.3, 4.2),
      R(30.6, 6.9, 2.4, 6.2),
      R(33.4, 7.9, 6.2, 4.2),
      R(40, 6.7, 2, 6.6),
      "M42.4 8.3L46.6 7.7V12.3L42.4 11.7Z",
      "M49 10L53.2 8.5L61.6 10L53.2 11.5Z",
      "M49.6 7.2L51.4 4.4L57.2 2.2L53.4 6.4Z",
      "M49.6 12.8L53.4 13.6L57.2 17.8L51.4 15.6Z",
    ].join(""),
  },
];
