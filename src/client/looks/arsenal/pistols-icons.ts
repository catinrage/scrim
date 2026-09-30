/**
 * The pistols' kill-feed icons (client/looks/icons.ts: SVG paths in the 64 ×
 * 20 frame, side view, muzzle to the right, filled with the text colour; a
 * sub-path inside another cuts a hole: fill-rule evenodd). Each pistol's
 * silhouette as it would be told apart across a room: the Glock's block, the
 * USP-S's long can (and without it, its bare mode's), the P2000's chamfered nose and hammer, the P250's slanted
 * nose and square guard, the Five-SeveN's long grip and hooked guard, the
 * Tec-9's shroud of vents and magazine ahead of the trigger, the CZ75-Auto's
 * compensator and spare magazine, the Desert Eagle's tall slide and railed
 * barrel, the R8's cylinder, top rail and round-butted grip.
 */
import type { IconDef } from "../types";

/** A rectangle. */
const R = (x: number, y: number, w: number, h: number): string => `M${x} ${y}h${w}v${h}h${-w}z`;
/** A polygon through the points (x, y, x, y …). */
const P = (...xy: number[]): string => `M${xy.slice(0, 2).join(" ")}${xy.length > 2 ? "L" : ""}${xy.slice(2).join(" ")}Z`;
/** A disc (a ring when a smaller one is cut out of it). */
const O = (x: number, y: number, r: number): string => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
/** Slots cut across a slide: `n` of them from x, `gap` apart. */
const slots = (x: number, y: number, h: number, n: number, gap: number, w = 0.4): string => Array.from({ length: n }, (_, i) => R(x + i * gap, y, w, h)).join("");

/**
 * A trigger guard hanging from `top` between x0 and x1 (its bottom at `bottom`, the front raked back `rake`), the
 * finger's hole cut out of it, and the trigger inside.
 */
function guard(x0: number, x1: number, top: number, bottom: number, rake = 0.8): string {
  const t = 0.85;
  // The hole runs up to the frame (its top edge is the frame's), so the bow reads as a loop.
  const hole = P(x0 + t, top, x1 - t, top, x1 - t - rake * 0.85, bottom - t, x0 + t - 0.15, bottom - t);
  const trigger = R(x0 + (x1 - x0) * 0.4, top, 0.8, (bottom - top) * 0.55);
  return [P(x0, top, x1, top, x1 - rake, bottom, x0 - 0.2, bottom), hole, trigger].join("");
}

/**
 * The USP-S without its can, `dx` along the frame: its slide and frame, the threaded barrel just past the slide, the
 * grip and guard (the icon with the can adds the can after the barrel; the bare one is centred as the others are).
 */
function usp(dx: number): string[] {
  const x = (v: number): number => Math.round((v + dx) * 100) / 100;
  return [
    P(x(7.2), 6.6, x(8.9), 5.7, x(9), 8.4, x(7.8), 8.8),
    R(x(9), 5.6, 27.7, 5.4),
    slots(x(10.4), 6.2, 4.2, 4, 1),
    R(x(10), 4.5, 2.2, 1.1),
    R(x(34.4), 4.6, 1.1, 1),
    R(x(36.7), 7, 1.7, 2.4),
    R(x(8.2), 11, 25.5, 2.3),
    P(x(9), 13.3, x(17.4), 13.3, x(15), 19.8, x(6.8), 19.8),
    guard(x(17.4), x(24.8), 13.3, 16.9, 0.4),
  ];
}

export const PISTOL_ICONS: readonly IconDef[] = [
  {
    id: "glock-18",
    path: [R(19, 5.6, 26.6, 5.2), slots(20.3, 6.2, 4, 4, 1), R(20, 4.6, 2.2, 1.0), R(43.6, 4.7, 1.1, 0.9), R(18.6, 10.8, 25.4, 2.4), P(19.4, 13.2, 27.6, 13.2, 25, 19.8, 16.9, 19.8), guard(27.6, 34.2, 13.2, 17)].join(""),
  },
  {
    id: "usp-s",
    path: [...usp(0).slice(0, 6), "M39.4 5.8H57.2Q58.2 5.8 58.2 6.8V10Q58.2 11 57.2 11H39.4Q38.4 11 38.4 10V6.8Q38.4 5.8 39.4 5.8Z", ...usp(0).slice(6)].join(""),
  },
  {
    id: "p2000",
    path: [R(18.8, 6.3, 1.2, 2.4), P(20, 5.8, 42.8, 5.8, 44.7, 7.3, 44.7, 10, 43.8, 10.9, 20, 10.9), slots(21.2, 6.4, 3.9, 4, 0.95), R(20.8, 4.8, 2.1, 1), R(42.2, 4.9, 1, 0.9), R(19.6, 10.9, 23, 2.3), P(20.4, 13.2, 28.2, 13.2, 26.2, 19.3, 18.6, 19.3), guard(28.2, 34.6, 13.2, 16.6, 1)].join(""),
  },
  {
    id: "p250",
    path: [P(18.6, 5.4, 43, 5.4, 45.6, 6.8, 45.6, 8.6, 43, 11, 18.6, 11), slots(19.8, 6, 4.4, 4, 1), R(19.6, 4.3, 2.3, 1.1), R(42.2, 4.4, 1, 1), R(18.2, 11, 25.5, 2.5), P(19, 13.5, 27.6, 13.5, 25.4, 19.8, 16.8, 19.8), guard(27.6, 35.2, 13.5, 17.8, 0)].join(""),
  },
  {
    id: "five-seven",
    path: [
      R(17, 6, 29.7, 4.8),
      slots(18.2, 6.5, 3.8, 5, 0.9),
      R(18, 5, 2, 1),
      R(44.8, 5.1, 1, 0.9),
      R(16.4, 10.8, 27.8, 2.2),
      P(17.6, 13, 27.2, 13, 24.6, 19.8, 15, 19.8),
      guard(27.2, 35.4, 13, 17.2, 1.4),
    ].join(""),
  },
  {
    id: "tec-9",
    path: [
      O(7.4, 8.8, 1.5),
      O(7.4, 8.8, 0.7),
      R(9, 5.8, 29, 6),
      R(10, 4.8, 2, 1),
      R(38, 6.6, 15, 4.6),
      ...[40, 43, 46, 49].map((x) => R(x, 7.7, 1.4, 1.1)),
      ...[41.5, 44.5, 47.5].map((x) => R(x, 9.5, 1.4, 1.1)),
      R(51, 5, 1, 1.6),
      R(53, 7.8, 4.8, 2.2),
      R(9.5, 11.8, 22.5, 2),
      P(10, 13.8, 17.4, 13.8, 15.4, 19.8, 8, 19.8),
      guard(17.4, 23.8, 13.8, 17.2, 0),
      R(24.8, 13.8, 5.4, 6.2),
    ].join(""),
  },
  {
    id: "cz75-auto",
    path: [
      P(15.4, 6.6, 17.1, 5.8, 17.2, 8.4, 16, 8.8),
      R(17.2, 5.9, 26.8, 4.6),
      slots(18.4, 6.4, 3.4, 4, 1),
      R(18, 4.9, 2, 1),
      R(42.2, 5, 1, 0.9),
      R(16.6, 10.5, 26.2, 2.7),
      R(44, 6.2, 5.4, 4.2),
      R(45, 6.2, 1.2, 1),
      R(47, 6.2, 1.2, 1),
      P(17.6, 13.2, 25.6, 13.2, 23.4, 19.6, 15.4, 19.6),
      guard(25.6, 32, 13.2, 16.6, 0.8),
      P(35.4, 13.2, 39.6, 13.2, 39.2, 19.8, 35.8, 19.8),
    ].join(""),
  },
  {
    id: "deagle",
    path: [
      P(10.2, 6.4, 10.8, 5.4, 11.8, 5.2, 12.6, 5.8, 12.6, 9, 11.4, 9, 10.6, 7.6),
      R(12.6, 4.8, 23.6, 6.8),
      slots(14.2, 5.6, 5.2, 5, 1.1, 0.45),
      R(13.4, 3.8, 2.4, 1),
      R(36.2, 5.6, 14.6, 5),
      R(37, 4.3, 13, 1.3),
      R(49.2, 3.2, 1, 1.1),
      R(12.2, 11.6, 27, 2.2),
      P(13.2, 13.8, 22.4, 13.8, 20.2, 19.9, 11, 19.9),
      guard(22.4, 30.4, 13.8, 18, 0),
    ].join(""),
  },
  {
    id: "r8-revolver",
    path: [
      "M13.8 12.4Q12.4 16 10.6 18.2Q9.8 19.9 11.8 19.9H16.8Q17.8 16.4 19.6 12.4Z",
      P(13.2, 7, 14.6, 4.9, 15.4, 5.4, 15.4, 8.8, 14.2, 8.8),
      R(15.4, 5.4, 2.2, 7),
      "M18.4 5.4H26.4Q27.2 5.4 27.2 6.2V11.6Q27.2 12.4 26.4 12.4H18.4Q17.6 12.4 17.6 11.6V6.2Q17.6 5.4 18.4 5.4Z",
      R(18.8, 7.1, 7.2, 0.8),
      R(18.8, 9.9, 7.2, 0.8),
      R(15.6, 3.6, 34.4, 1.8),
      slots(29, 3.6, 0.8, 10, 2, 0.9),
      R(27.2, 5.4, 23.2, 3.4),
      R(27.2, 9.2, 22.6, 2.4),
      R(48.6, 2.6, 1, 1),
      O(22, 15.4, 2.3),
      O(22, 15.4, 1.3),
    ].join(""),
  },
  // appended (the Arsenal polish: an icon per mode)
  {
    // The USP-S with its can off (its "bare" mode: the HUD shows it), the threaded barrel's end just past the slide.
    id: "usp-s-bare",
    path: usp(10).join(""),
  },
];
