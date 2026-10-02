/**
 * Arcana, batch 4 — light and shadow: the icons (the kill feed's 64 × 20 frame; the glyphs fill even-odd, so a shape
 * drawn inside another is cut out of it and pieces side by side never overlap).
 */
import type { IconDef } from "../types";

const n2 = (v: number): string => String(Math.round(v * 100) / 100);
const circle = (cx: number, cy: number, r: number): string => `M${n2(cx)} ${n2(cy - r)}A${n2(r)} ${n2(r)} 0 1 1 ${n2(cx)} ${n2(cy + r)}A${n2(r)} ${n2(r)} 0 1 1 ${n2(cx)} ${n2(cy - r)}Z`;
const R = (x: number, y: number, w: number, h: number): string => `M${n2(x)} ${n2(y)}h${n2(w)}v${n2(h)}h${n2(-w)}z`;

/** A crescent centred near (cx, cy), `r` its outer radius, its horns to the right, `bite` how far the cut is set off (m of the frame). */
function crescent(cx: number, cy: number, r: number, bite: number): string {
  // The outer arc from the upper horn round the left to the lower one, then the inner arc back.
  const hx = cx + bite * 0.5;
  const dy = Math.sqrt(Math.max(r * r - (hx - cx) * (hx - cx), 0));
  const ri = Math.hypot(dy, hx - (cx + bite));
  return `M${n2(hx)} ${n2(cy - dy)}A${n2(r)} ${n2(r)} 0 1 0 ${n2(hx)} ${n2(cy + dy)}A${n2(ri)} ${n2(ri)} 0 1 1 ${n2(hx)} ${n2(cy - dy)}Z`;
}

export const LIGHT_ICONS: readonly IconDef[] = [
  {
    // The Dusk Lantern, standing: its ring, its hood, its glass with a crescent of dark cut out of it, its foot — and
    // the dark coming out of it to the right: three wisps, each smaller.
    id: "dusk-lantern",
    path: [
      `${circle(22, 2.6, 1.9)}${circle(22, 2.6, 0.9)}`,
      "M17.6 7.4L19.6 4.6H24.4L26.4 7.4Z",
      `${R(17.2, 8.2, 9.6, 7.6)}${crescent(21.6, 12, 2.6, 2.1)}`,
      "M15.8 16.6H28.2V18.6H15.8Z",
      crescent(35.5, 10, 4.6, 3.4),
      crescent(45, 10, 3.3, 2.5),
      crescent(52.6, 10, 2.2, 1.7),
    ].join(""),
  },
  {
    // The Sunlance, muzzle to the right: its stock with the cell on top, the receiver and its grip, the long lance with
    // its three collars, and the dish at its end — a disc with the lens cut out of it and four rays off its rim.
    id: "sunlance",
    path: [
      "M2 8.6H13.4L14.6 7.4H22V12.6H15L13 15.2H10.6L11.4 12.6H4.2L2 13.6Z",
      R(4.6, 5.6, 8.4, 2),
      "M17 12.6H20.4L19.4 17.2H16.4Z",
      R(22, 8.9, 26.4, 2.2),
      R(25.4, 7.9, 2.6, 4.2),
      R(32.6, 7.9, 2.6, 4.2),
      R(39.8, 7.9, 2.6, 4.2),
      "M48.4 8.4L50.6 5.8V14.2L48.4 11.6Z",
      `${circle(54.4, 10, 3.9)}${circle(54.4, 10, 1.7)}`,
      "M53.7 1.4H55.1V4.7H53.7Z",
      "M53.7 15.3H55.1V18.6H53.7Z",
      "M59.6 9.3H62.9V10.7H59.6Z",
      "M57.6 5.8L59.9 3.5L60.9 4.5L58.6 6.8Z",
      "M57.6 14.2L58.6 13.2L60.9 15.5L59.9 16.5Z",
    ].join(""),
  },
  {
    // The Nightveil: a hooded head and shoulders — the hood's opening cut out of it, empty —, a crescent moon beside
    // it, and the mantle's edge going to nothing: three strokes, each shorter.
    id: "nightveil",
    path: [
      "M24 1.2C19.2 1.2 16.4 5 16.4 9.4V11.2H31.6V9.4C31.6 5 28.8 1.2 24 1.2ZM24 4.4C26.6 4.4 28.2 6.6 28.2 9.2V9.8H19.8V9.2C19.8 6.6 21.4 4.4 24 4.4Z",
      "M10.8 18.8C10.8 14.4 14.6 12 18.6 12H29.4C33.4 12 37.2 14.4 37.2 18.8Z",
      crescent(46.5, 6.4, 4.4, 3.2),
      R(40.6, 14.2, 7, 1.7),
      R(49.4, 14.2, 4.4, 1.7),
      R(55.6, 14.2, 2.4, 1.7),
    ].join(""),
  },
  {
    // The Will-o'-Wisp: the orb with its heart cut out of it, four short rays off it, and the motes it sheds trailing
    // away behind it: three dots, each smaller.
    id: "will-o-wisp",
    path: [
      `${circle(38, 10, 5.2)}${circle(38, 10, 2.3)}`,
      "M37.3 1H38.7V3.6H37.3Z",
      "M37.3 16.4H38.7V19H37.3Z",
      "M44.4 9.3H47V10.7H44.4Z",
      "M42.9 4.1L44.7 2.3L45.7 3.3L43.9 5.1Z",
      "M42.9 15.9L43.9 14.9L45.7 16.7L44.7 17.7Z",
      circle(27.4, 11.2, 2.3),
      circle(20.6, 12.4, 1.6),
      circle(15.4, 13.2, 1.05),
    ].join(""),
  },
  {
    // Marked by a wisp (a status: the frame's middle square, x 22–42): a head and shoulders, the orb over it, its rays.
    id: "status-wisp",
    path: [
      `${circle(32, 4.6, 2.9)}${circle(32, 4.6, 1.2)}`,
      "M26.2 3.9H28V5.3H26.2Z",
      "M36 3.9H37.8V5.3H36Z",
      circle(32, 11.6, 2.6),
      "M25.4 19.4C25.4 16.4 28 14.8 32 14.8C36 14.8 38.6 16.4 38.6 19.4Z",
    ].join(""),
  },
];
