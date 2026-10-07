/**
 * The armours' icons (the HUD's armour line, the Give list, the kill feed: client/looks/icons.ts' frame, 64 × 20, filled
 * even-odd so overlaps cut lines) — each piece front on, as one family: the shape that tells it from the others at a
 * glance (the light vest's slim cut and its radio's antenna, the carrier's three pouches, the heavy armour's collar and
 * pauldrons, the juggernaut's helmet and its slit over shoulders twice a man's, the stealth suit's hood and visor, the
 * ghillie's shag, the bomb suit's great helmet and its window, the riot helmet's raised visor, the thorns vest's
 * spikes, the exo's spine and actuators, the blast vest's charges and its trigger on its cord).
 */
import type { IconDef } from "../types";

const R = (x: number, y: number, w: number, h: number): string => `M${x} ${y}h${w}v${h}h${-w}z`;
/** A rectangle's outline cut `t` wide (inside a filled shape: a seam round a pouch). */
const ring = (x: number, y: number, w: number, h: number, t = 0.8): string => R(x, y, w, h) + R(x + t, y + t, w - 2 * t, h - 2 * t);
const circle = (cx: number, cy: number, r: number): string => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

export const ARMOUR_ICONS: readonly IconDef[] = [
  {
    // A slim vest, its V neck; the cummerbund's seam; the radio's pouch high on the left, its antenna up past the shoulder.
    id: "vest-light",
    path: ["M22.5 5.5L27 2.5Q32 6.5 37 2.5L41.5 5.5L42 17.5Q32 19 22 17.5Z", R(22.3, 13.2, 19.6, 1), ring(24.4, 7, 4.4, 5.2), R(25.9, 0.3, 0.9, 6.7)].join(""),
  },
  {
    // A boxy carrier: wide straps, the plate, an admin pouch's seam, three magazine pouches across its front.
    id: "plate-carrier",
    path: [R(23.5, 0.8, 4.4, 4.6), R(36.1, 0.8, 4.4, 4.6), "M20.5 5H43.5V17Q32 18.8 20.5 17Z", R(23, 6.6, 18, 0.9), ring(22.6, 9.4, 5.6, 7.6), ring(29.2, 9.4, 5.6, 7.6), ring(35.8, 9.4, 5.6, 7.6)].join(""),
  },
  {
    // A raised collar, the breastplate and its belly lame, layered pauldrons out at the shoulders.
    id: "heavy-armour",
    path: [
      "M25.5 4.5Q32 0.2 38.5 4.5L37.5 6.3H26.5Z",
      "M22.8 6.5H41.2L42.2 17.2Q32 19.6 21.8 17.2Z",
      R(22.4, 13.4, 19.2, 0.9),
      "M22 6.2C18 5 14.6 6.8 14 10.4L16.2 11.6L17.6 10.6L19.4 12.2L22 11Z",
      "M42 6.2C46 5 49.4 6.8 50 10.4L47.8 11.6L46.4 10.6L44.6 12.2L42 11Z",
    ].join(""),
  },
  {
    // A heavy rounded helmet, its visor slit and crest; shoulders twice a man's, layered.
    id: "juggernaut",
    path: [
      "M26.4 10.2Q26 1.2 32 1.2Q38 1.2 37.6 10.2Z",
      R(28.4, 5.4, 7.2, 1.1),
      R(31.5, 1.6, 1, 2.6),
      "M11.5 13.2Q13.5 8.6 20 8.8Q25 9 27 11H37Q39 9 44 8.8Q50.5 8.6 52.5 13.2L50.2 15.4L46.2 14.8L43.2 19.2H20.8L17.8 14.8L13.8 15.4Z",
      "M13.6 12.6L20 11.4V12.4L14 13.6Z",
      "M50.4 12.6L44 11.4V12.4L50 13.6Z",
    ].join(""),
  },
  {
    // A smooth hood, a visor band across it; the shoulders, a shimmer running over them.
    id: "stealth-suit",
    path: [
      "M27 10Q26 2 32 2Q38 2 37 10Q35 12.5 32 12.5Q29 12.5 27 10Z",
      "M27.3 6.1Q32 4.5 36.7 6.1V8Q32 6.5 27.3 8Z",
      "M19.5 19.2Q20.5 13.2 27.6 12.6Q32 14.2 36.4 12.6Q43.5 13.2 44.5 19.2Z",
      "M24 19.2L28 14L28.8 14.4L25 19.2Z",
      "M33 19.2L37 13.8L37.8 14.2L34 19.2Z",
    ].join(""),
  },
  {
    // A shaggy mound of jute round a face's opening: strips standing out every way.
    id: "ghillie-suit",
    path: [
      "M17.5 19.2L19 14.2L16.6 12.2L19.8 11.2L18.6 7.8L22.6 8.2L22.8 4.2L26 6.2L27.8 1.8L30 5.2L32 0.8L34 5.2L36.2 1.8L38 6.2L41.2 4.2L41.4 8.2L45.4 7.8L44.2 11.2L47.4 12.2L45 14.2L46.5 19.2Z",
      "M29 8.4Q32 6.8 35 8.4L34.4 11.4Q32 12.4 29.6 11.4Z",
      "M21 18.6L23.6 13L24.4 13.4L22 18.8Z",
      "M43 18.6L40.4 13L39.6 13.4L42 18.8Z",
    ].join(""),
  },
  {
    // A great round helmet, its broad face shield (seen through), the tall blast collar under it.
    id: "eod-suit",
    path: ["M22 11Q22 0.4 32 0.4Q42 0.4 42 11Q42 14.6 38 15.4H26Q22 14.6 22 11Z", "M25.4 6.8Q32 4.2 38.6 6.8V11.6Q32 13.6 25.4 11.6Z", "M17.6 19.4Q18.6 14.4 24.6 15.2H39.4Q45.4 14.4 46.4 19.4Z", R(21, 17, 22, 0.8)].join(""),
  },
  {
    // A riot helmet, its visor raised over the brow on its pivots; the pads at the shoulders.
    id: "riot-gear",
    path: [
      "M24.2 12.4Q24 4 32 4Q40 4 39.8 12.4Z",
      "M22.2 5Q32 -0.6 41.8 5L40.6 6.6Q32 1.8 23.4 6.6Z",
      circle(24.8, 8.4, 1.2),
      circle(39.2, 8.4, 1.2),
      "M16.8 19.4Q17.8 14.2 24 13.6H40Q46.2 14.2 47.2 19.4Z",
      R(19, 15.6, 6.4, 0.8),
      R(38.6, 15.6, 6.4, 0.8),
    ].join(""),
  },
  {
    // A rugged vest, spiked caps on its shoulders, studs along its top.
    id: "thorns-vest",
    path: [
      "M23 6.4H41L42 18.4H22Z",
      "M18.6 7.6Q21.8 4.6 25.4 6.4V9.6H18.6Z",
      "M45.4 7.6Q42.2 4.6 38.6 6.4V9.6H45.4Z",
      "M19.2 7.4L16.2 1.4L21 6.2Z",
      "M22.6 5.6L22.2 0.4L24.8 5.8Z",
      "M44.8 7.4L47.8 1.4L43 6.2Z",
      "M41.4 5.6L41.8 0.4L39.2 5.8Z",
      "M28.4 6.4L29.4 3.2L30.4 6.4Z",
      "M33.6 6.4L34.6 3.2L35.6 6.4Z",
      R(23, 12.4, 18, 0.9),
    ].join(""),
  },
  {
    // The pack with its lamp and fins, the yoke out to the shoulders' actuators, struts down the arms, the spine below.
    id: "exo-suit",
    path: [
      R(26.6, 2.6, 10.8, 9.4),
      circle(34.6, 4.8, 0.9),
      R(28, 7.4, 6, 0.7),
      R(28, 9, 6, 0.7),
      R(18.8, 6.6, 7.4, 1.8),
      R(37.8, 6.6, 7.4, 1.8),
      circle(18.4, 7.5, 2.3),
      circle(45.6, 7.5, 2.3),
      R(17.6, 9.8, 1.6, 9.2),
      R(44.8, 9.8, 1.6, 9.2),
      R(29.4, 12.8, 5.2, 1.6),
      R(30, 15.2, 4, 1.6),
      R(30.6, 17.6, 2.8, 1.6),
    ].join(""),
  },
  {
    // A plain vest, four charges taped across it and their wire, the trigger on its cord out to the right.
    id: "blast-vest",
    path: [
      "M21.6 5L26.6 2.4Q32 6 37.4 2.4L42.4 5L42.8 18.2H21.2Z",
      ring(22.6, 10.2, 4.4, 6.6, 0.7),
      ring(27.6, 10.2, 4.4, 6.6, 0.7),
      ring(32.6, 10.2, 4.4, 6.6, 0.7),
      ring(37.6, 10.2, 4.4, 6.6, 0.7),
      R(22.6, 8.6, 18.8, 0.8),
      "M42.6 12.4Q47.4 14.8 50.6 11.4L50.2 10.8Q47.2 13.8 42.6 11.6Z",
      R(49.6, 5.4, 3.2, 6.2),
      circle(51.2, 4.4, 1.1),
    ].join(""),
  },
];
