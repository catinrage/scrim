/**
 * WORK_DRAWERS (Buildings): how each kind of work is seen, one drawer a kind — as WORKS (sim/build/works.ts) has one
 * mechanic a kind. A work with nothing to show has none (a shelter: what it does shows on whoever it mends).
 *
 * APPEND ONLY: a new mechanic that is seen adds its drawer at the end.
 */
import { lightDrawer } from "./draw-light";
import { sentryDrawer } from "./draw-sentry";
import { supplyDrawer } from "./draw-supply";
import { gateDrawer } from "./draw-gate";
import { padDrawer } from "./draw-pad";
import { cameraDrawer, decoyDrawer, listenerDrawer, powerDrawer } from "./draw-intel";
import { mirrorDrawer, obeliskDrawer, respawnDrawer, smokeStackDrawer, wardDrawer } from "./draw-support-arcane";
import type { WorkDrawerFactory } from "./view";

export const WORK_DRAWERS: readonly WorkDrawerFactory[] = [
  lightDrawer as WorkDrawerFactory,
  supplyDrawer as WorkDrawerFactory,
  // appended (batch 2: guns that think for themselves)
  sentryDrawer as WorkDrawerFactory,
  // appended (batch 3: walls and ground)
  gateDrawer as WorkDrawerFactory,
  padDrawer as WorkDrawerFactory,
  // appended (batch 4: intel, power and stealth)
  powerDrawer as WorkDrawerFactory,
  cameraDrawer as WorkDrawerFactory,
  listenerDrawer as WorkDrawerFactory,
  decoyDrawer as WorkDrawerFactory,
  // appended (batch 4 remainder & batch 5: support & arcane)
  smokeStackDrawer as WorkDrawerFactory,
  respawnDrawer as WorkDrawerFactory,
  wardDrawer as WorkDrawerFactory,
  mirrorDrawer as WorkDrawerFactory,
  obeliskDrawer as WorkDrawerFactory,
];
