/**
 * Arcana, batch 5 — sound: the icons (the kill feed's 64 × 20 frame, side on, the business end to the right; the
 * glyphs fill even-odd, so a shape drawn inside another is cut out of it and pieces side by side never overlap).
 */
import { wave } from "../noise/looks";
import type { IconDef } from "../types";

const n2 = (v: number): string => String(Math.round(v * 100) / 100);
const circle = (cx: number, cy: number, r: number): string => `M${n2(cx - r)} ${n2(cy)}a${n2(r)} ${n2(r)} 0 1 0 ${n2(2 * r)} 0a${n2(r)} ${n2(r)} 0 1 0 ${n2(-2 * r)} 0Z`;
const R = (x: number, y: number, w: number, h: number): string => `M${n2(x)} ${n2(y)}h${n2(w)}v${n2(h)}h${n2(-w)}z`;

export const SOUND_ICONS: readonly IconDef[] = [
  {
    // The Echo Bell on its side, its mouth right: the pommel, the handle, the ferrule, the bell's shoulder and flare
    // with its band of runes cut out, the lip, the clapper — and three waves leaving its mouth.
    id: "echo-bell",
    path: [
      circle(4.6, 10, 2),
      R(7.2, 8.7, 9.6, 2.6),
      R(17.4, 7.7, 2, 4.6),
      "M20.2 7.2Q24.6 6.6 27.6 5.2V14.8Q24.6 13.4 20.2 12.8Z",
      "M29 4.6L35 2V18L29 15.4Z",
      R(35.8, 1.2, 2.2, 17.6),
      circle(40.4, 10, 1.7),
      wave(40.4, 10, 5.2, 1.4, 0.78),
      wave(40.4, 10, 10, 1.4, 0.7),
      wave(40.4, 10, 14.8, 1.4, 0.62),
    ].join(""),
  },
  {
    // The Whisper Stone: the pebble with its spiral cut out of it (a ring and its bead), and what it says leaving
    // it — two waves and three dots, the words nobody spoke.
    id: "whisper-stone",
    path: ["M6.2 10a10.6 7.4 0 1 0 21.2 0a10.6 7.4 0 1 0 -21.2 0Z", circle(16.8, 10, 4.4), circle(16.8, 10, 2.9), circle(16.8, 10, 1.2), wave(27, 10, 4.6, 1.4, 0.72), wave(27, 10, 9.2, 1.4, 0.62), circle(44.6, 10, 1.5), circle(50.4, 10, 1.5), circle(56.2, 10, 1.5)].join(""),
  },
  {
    // The Banshee Horn, its bell right: the mouthpiece, the horn swelling in three lengths (the gaps its bands), the
    // flared bell and its rim — and the scream leaving it: three jagged tongues.
    id: "banshee-horn",
    path: [
      "M2.4 11.6H7.6V13.4H2.4Z",
      "M8.4 11.2L17 10.2V14.6L8.4 13.8Z",
      "M18 10.1L27 8.2V15.6L18 14.7Z",
      "M28 8L35.6 5.2V17.2L28 15.8Z",
      "M36.6 4.8L42.4 1.2V19.4L36.6 17.6Z",
      R(43.2, 0.4, 1.8, 19.2),
      "M47 3.4L53.2 4.4L50.6 6L59.8 5.2L49.2 8.2L51.4 6.6L47 6.4Z",
      "M47.4 8.9L55 9.2L52.6 10.2L63 10.4L52.6 11.4L55 11.8L47.4 12Z",
      "M47 17.4L53.2 16.4L50.6 14.8L59.8 15.6L49.2 12.6L51.4 14.2L47 14.4Z",
    ].join(""),
  },
];
