/**
 * Buildings, batch 2's icons (client/looks/buildings/sentries.ts lists them): each sentry side on in the kill feed's
 * 64 × 20 frame — the build menu's picture of it, and the kill feed's for what it does to someone.
 */
import type { IconDef } from "../types";

export const SENTRY_ICONS: readonly IconDef[] = [
  {
    // A sentry turret side on, its gun to the right: the tripod's legs and column, the can at the receiver's back, the
    // sensor pod over it, the shield's plate, the barrel and its flash hider.
    id: "sentry-turret",
    path: [
      "M14 4.2H31V8.6H14Z",
      "M8.4 5.4H13.4V10.6H8.4Z",
      "M18.6 2H26.6V3.8H18.6Z",
      "M31.6 0.8H34V12H31.6Z",
      "M34 5.4H52.4V7H34Z",
      "M52.4 4.4H57V8H52.4Z",
      "M20.8 8.6H24.2V11.6H20.8Z",
      "M20.6 11.2H24.4L34.4 18.2V19.6H31.2L22.5 13.6L13.8 19.6H10.6V18.2Z",
    ].join(""),
  },
  {
    // A flame sentry side on, its nozzle to the right: the sled, a fuel bottle with its valve standing on it, the
    // pedestal, the burner's housing, the guard's plate, the flared nozzle, and a tongue of flame out of it.
    id: "flame-sentry",
    path: [
      "M5 17.6H34V19.4H5Z",
      "M7.6 6.4Q7.6 4.6 9.6 4.6H14.4Q16.4 4.6 16.4 6.4V17.6H7.6Z",
      "M10.6 2.6H13.4V4.6H10.6Z",
      "M22 10.4H26V17.6H22Z",
      "M17.4 4.6H33V10.4H17.4Z",
      "M33.6 2.4H36V12.6H33.6Z",
      "M36 6.2H41.4L44.4 5V10L41.4 8.8H36Z",
      "M45.4 7.6Q50.4 3.2 56.4 6Q61 8 60 8.4Q54.8 9.6 51 12Q47.4 13 45.4 10.2Z",
    ].join(""),
  },
  {
    // A spotter mortar side on: the deck on its outriggers, the cradle, the tube leaning up to the right with its
    // flared muzzle, the link's mast and its scanner at the back, and a shell on its way down ahead of it.
    id: "spotter-mortar",
    path: [
      "M7 16.6H39L41.6 19.4H4.4Z",
      "M17.6 14.4H30.4V16.6H17.6Z",
      "M20.4 8.6H27.6V14.4H20.4Z",
      "M20.6 11.6L23 14.8L40.6 4.4L38.6 1.4Z",
      "M37.6 0.8L42.6 3.4L41.2 5.6L36.4 2.8Z",
      "M9.6 4.2H11.4V16.6H9.6Z",
      "M6 2.4H15V4.2H6Z",
      "M52.2 6.6L54.4 4.2L57.6 7.4L59.4 11.4L55.4 9.8L52.2 9.4L50 11L49.4 8.2Z",
    ].join(""),
  },
  {
    // An interceptor side on: the pallet, the pedestal and the yoke, the radome's dome behind the gun, the barrels laid
    // up to the right, two rounds on their way and the burst of what they met.
    id: "interceptor",
    path: [
      "M6 17.8H40V19.6H6Z",
      "M16 11.6H30V17.8H16Z",
      "M19.6 8.8H26.4V11.6H19.6Z",
      "M9.4 6.4Q9.4 1.4 14.4 1.4Q19.4 1.4 19.4 6.4V9.6H9.4Z",
      "M22.4 9L24 11.4L40.8 6.4L40 3.8Z",
      "M43.6 3.4L46.6 2.5L47 3.7L44 4.6Z",
      "M49.4 1.7L52 0.9L52.4 2.1L49.8 2.9Z",
      "M58 0.6L59.2 3.6L62.4 2.6L60.6 5.4L63.4 7.2L60.2 7.6L60.6 10.8L58.2 8.6L55.8 10.8L56.2 7.6L53 7.2L55.8 5.4L54 2.6L57.2 3.6Z",
    ].join(""),
  },
  {
    // A tesla coil side on: the cabinet, the primary's turns, the column and its windings, the toroid across its top
    // with the breakout ball, and a bolt jagging off its rim to the right.
    id: "tesla-coil",
    path: [
      "M10 16.4H30V19.6H10Z",
      "M12.4 14.6H27.6V15.8H12.4Z",
      "M17.8 5.6H22.2V14.6H17.8Z",
      "M16.6 7.4H23.4V8.4H16.6ZM16.6 9.6H23.4V10.6H16.6ZM16.6 11.8H23.4V12.8H16.6Z",
      "M10.6 3.6Q10.6 1.4 13 1.4H27Q29.4 1.4 29.4 3.6Q29.4 5.6 27 5.6H13Q10.6 5.6 10.6 3.6Z",
      "M18.6 0H21.4V1.4H18.6Z",
      "M30.4 3L37.4 2.2L35.4 5.6L43.4 4.6L40.6 8.4L49.4 7.4L46 11.2L56.6 12.6L44.6 12.4L47 9.2L38.4 10.2L40.8 6.6L33 7.6L34.6 4.4L30.4 4.8Z",
    ].join(""),
  },
];
