/**
 * The icons (docs/design/foundation.md §3.10 "HUD and icons"): silhouettes for
 * the kill feed, the ammo corner, the belts' chips and the respawn prompt
 * (CS2D style: side view, muzzle to the right, so "killer ⌐╦═ victim" reads
 * along the shot), as SVG paths in a 64 × 20 frame filled with the current
 * text colour (ui/glyphs.ts). An item names its icon in its look; "world" is
 * what the world deals (a fall, the map).
 *
 * APPEND ONLY: a new icon at the end.
 */
import type { IconDef } from "./types";

const R = (x: number, y: number, w: number, h: number): string => `M${x} ${y}h${w}v${h}h${-w}z`;

/** What the world deals: a skull. Also what a source without a look shows. */
export const WORLD_ICON = "world";

/** What a flash assist shows beside its assister in the kill feed (sim/assists.ts): the flashbang's icon. */
export const FLASH_ASSIST_ICON = "flash";

export const ICON_DEFS: readonly IconDef[] = [
  {
    id: "carbine",
    path: [
      "M2 7.5L13 6.2L14.5 8V11.6L4 13.4L2 12.4Z",
      R(14, 6, 22, 5.2),
      R(21.5, 3.6, 9, 2),
      R(36, 6.9, 14, 3.6),
      R(50, 7.8, 11.5, 1.7),
      R(58, 6.6, 1.4, 1.4),
      "M25.5 11.2H31.4L33.6 18.4L28.4 19Z",
      "M16.4 11.2H20.6L19 17.4H14.8Z",
    ].join(""),
  },
  {
    id: "scattergun",
    path: [
      "M1.5 8.2L14 7L14.5 12.2L3 14.6L1.5 13.2Z",
      R(14.5, 7, 13.5, 5.2),
      R(28, 7.4, 33, 2.1),
      R(28, 9.9, 25, 1.9),
      "M35 9.2H46.6Q47.6 9.2 47.6 10.2V12.2Q47.6 13.2 46.6 13.2H35Q34 13.2 34 12.2V10.2Q34 9.2 35 9.2Z",
      "M16.2 12.2H20.4L18.8 17.6H14.6Z",
    ].join(""),
  },
  {
    id: "longshot",
    path: [
      "M1 8.2H15.5V12.4H9L4.6 15.6H1Z",
      R(15.5, 8, 16, 4.2),
      R(31.5, 9.2, 31, 1.5),
      R(18.5, 3.6, 12.5, 2.6),
      R(16.2, 2.8, 3, 4.2),
      R(30, 3.1, 3.4, 3.6),
      R(22.5, 6.2, 4, 1.8),
      "M19.4 12.2H23.4L21.6 17.6H17.6Z",
      R(27.6, 11.6, 3.6, 1.4),
    ].join(""),
  },
  {
    id: "sidearm",
    path: [
      R(19, 6, 26, 5),
      R(45, 7, 2.2, 3),
      "M21 11H29.2L27 19.4H19.4Z",
      "M29.2 11H33.6Q34.2 15.6 30.4 15.6L30.8 14.2Q32.2 14 32.2 12.4H29.2Z",
      R(40.5, 4.8, 1.6, 1.4),
    ].join(""),
  },
  {
    id: "knife",
    path: ["M24 8H49Q57 8.4 61 11.6L24 12.4Z", R(21.2, 5.2, 2.8, 9.8), "M8.6 7.6H21.2V12.6H8.6Q6.6 12.6 6.6 10.1Q6.6 7.6 8.6 7.6Z"].join(""),
  },
  {
    id: "he",
    path: [
      "M32 4.2C37.4 4.2 39.2 8.4 39.2 12S36.8 19.4 32 19.4S24.8 15.6 24.8 12S26.6 4.2 32 4.2Z",
      R(29.6, 1.4, 4.8, 3.2),
      "M34.4 2.2L41.6 5.4L40.8 7L34.4 4.2Z",
      "M26 2.4A2.6 2.6 0 1 1 26 7.6A2.6 2.6 0 1 1 26 2.4ZM26 3.6A1.4 1.4 0 1 0 26 6.4A1.4 1.4 0 1 0 26 3.6Z",
    ].join(""),
  },
  {
    id: "flash",
    path: [R(27, 5, 10, 14), R(28.6, 2.6, 6.8, 2.6), "M35.4 3.2L42 6L41.2 7.6L35.4 5.2Z", R(26.4, 9.4, 11.2, 2)].join(""),
  },
  {
    id: "smoke",
    path: ["M25 6H39V18.4Q39 19.2 38.2 19.2H25.8Q25 19.2 25 18.4Z", R(28.4, 3, 7.2, 3.2), "M35.6 3.6L42 6.4L41.2 8L35.6 5.6Z", R(24.4, 10.6, 15.2, 2.2)].join(""),
  },
  {
    id: WORLD_ICON,
    path: "M32 3A7 7 0 0 1 39 10V13L36.5 14.5V17.5H27.5V14.5L25 13V10A7 7 0 0 1 32 3ZM28.8 9.2A1.8 1.8 0 1 0 28.8 12.8A1.8 1.8 0 1 0 28.8 9.2ZM35.2 9.2A1.8 1.8 0 1 0 35.2 12.8A1.8 1.8 0 1 0 35.2 9.2Z",
  },
];
