/**
 * The Depot's ways as a careful thief walks them (not a test file; tests/depot-thief.ts plays them): legs between
 * hiding places, each a list of points and doors — no clock in any of them. The places are the level's own: where a
 * player would stand and watch.
 *
 * The ways in (src/maps/depot/layout.ts), each to the dark second office, a door from the corridor and the safe:
 *  - **the warehouse**: the fence's gap, the west door, the cross aisle's dark side; then the east door, the lit
 *    walkway, the office's west door and the lobby's north wall behind its guard's back, the corridor's door, the
 *    first office and the door between the two;
 *  - **the back**: the gap, up the fence, the back strip to the skip that hides him from the back guard's walk west;
 *    then the rest of the strip, the back door's lock, the corridor and the offices;
 *  - **the yard**: the gap, down the fence to the dark along the south wall; then round the containers, up the dark
 *    lane between the pools, the front door while the lobby guard walks his round, the door behind his desk into
 *    the first office and the door between the two.
 * From the dark office: the corridor, the safe room's lock, the safe; and out by the back door, the back strip and
 * the back gate to the lot.
 */
import { LEAVE } from "../src/sim/heist/score";
import { DEPOT_SPOTS } from "../src/maps/depot";
import { HEIST_OBJECTIVE } from "../src/sim/heist/types";
import { EAST, leg, NORTH, SOUTH, type Leg, type Night } from "./depot-thief";

/** Where the thief hides between legs. */
export const HIDES = {
  /** Outside the fence, south of its gap: nobody looks here. */
  alley: { x: 2.5, y: 23.5 },
  /** The warehouse's east aisle, between the last shelving and the wall: dark, and far from the dock guard's walk. */
  aisle: { x: 25, y: 18.8 },
  /** West of the skip on the back strip: it hides him from the back guard walking west, who then has his back to him. */
  skip: { x: 23.5, y: 8.5 },
  /** Along the south wall, west of the containers: dark, and past the reach of the gate guard's light. */
  southLane: { x: 19.5, y: 37.5 },
  /** The second office: dark, its doors shut. */
  darkOffice: { x: 50.5, y: 14.3 },
} as const;

/** From the street round the corner to the alley, at a run: nobody is near enough to hear. */
const toAlley = leg("round to the alley", (h) => h.go([{ x: 2.5, y: 43.5 }, HIDES.alley], false));

const GAP = [
  { x: 2.5, y: 21.5 },
  { x: 5.9, y: 21.5 },
] as const;

/** The ways in: each ends in the dark office. */
export const WAYS = {
  warehouse: [
    toAlley,
    leg("the gap, the warehouse's west door, its dark aisle", (h) => {
      h.go(GAP);
      h.pass("warehouseWest", EAST);
      h.go([{ x: 9.5, y: 16.4 }, { x: 24.6, y: 16.4 }, HIDES.aisle]);
    }),
    leg("the walkway, the lobby behind its guard's back, the offices", (h) => {
      h.go([{ x: 25.4, y: 12.2 }]);
      h.pass("warehouseEast", EAST);
      h.pass("officeWest", EAST);
      h.pass("corridor", EAST);
      h.go([{ x: 43.5, y: 11.3 }]);
      h.pass("officeA", SOUTH);
      h.pass("between", EAST);
      h.go([HIDES.darkOffice]);
    }),
  ],
  back: [
    toAlley,
    leg("the gap, up the fence, the back strip to the skip", (h) => h.go([...GAP, { x: 5.9, y: 8.5 }, { x: 8, y: 6.5 }, { x: 22.5, y: 6.5 }, HIDES.skip])),
    leg("the back strip, the back door's lock, the offices", (h) => {
      h.go([{ x: 22.5, y: 6.5 }, { x: 43.5, y: 6.5 }]);
      h.pass("back", SOUTH);
      h.go([{ x: 43.5, y: 11.3 }]);
      h.pass("officeA", SOUTH);
      h.pass("between", EAST);
      h.go([HIDES.darkOffice]);
    }),
  ],
  yard: [
    toAlley,
    leg("the gap, down the fence, the dark along the south wall", (h) => h.go([...GAP, { x: 5.9, y: 30.5 }, { x: 6.5, y: 37.5 }, HIDES.southLane])),
    leg("the dark lane, the front door while the lobby guard walks his round, the door behind his desk, the offices", (h) => {
      h.go([{ x: 26.5, y: 37.5 }, { x: 27.5, y: 31.5 }, { x: 31.5, y: 29.5 }, { x: 31.5, y: 19.8 }]);
      h.pass("front", NORTH);
      h.pass("reception", EAST);
      h.pass("between", EAST);
      h.go([HIDES.darkOffice]);
    }),
  ],
} as const satisfies Record<string, readonly Leg[]>;

/** From the dark office: the corridor, the safe room's lock; then the safe, and the loot out of it. */
export const theSafe = (n: Night): readonly Leg[] => [
  leg("the corridor, the safe room's lock", (h) => {
    h.pass("officeB", NORTH);
    h.go([{ x: 55.5, y: 11.25 }]);
    h.pass("safeRoom", SOUTH);
    h.go([DEPOT_SPOTS.atSafe]);
  }),
  leg("the safe, and the loot out of it", (h) => {
    h.work(EAST, () => n.st().objective !== HEIST_OBJECTIVE.Safe);
    h.work(EAST, () => n.st().objective === HEIST_OBJECTIVE.Out);
  }),
];

/** With the loot, from the safe's room: back to the dark office; then the back door, the back strip, the back gate, the lot. */
export const OUT: readonly Leg[] = [
  leg("back to the dark office", (h) => {
    h.pass("safeRoom", NORTH);
    h.go([{ x: 50.5, y: 11.25 }]);
    h.pass("officeB", SOUTH);
  }),
  leg("the back door, the back strip, the back gate, the lot", (h) => {
    h.pass("officeB", NORTH);
    h.go([{ x: 44.5, y: 10.75 }]);
    h.pass("back", NORTH);
    h.go([{ x: 46, y: 6.5 }]);
    h.pass("backGate", EAST);
    // In the way out the bag is secured; he stands there until they are away (sim/heist/score.ts LEAVE).
    h.go([DEPOT_SPOTS.wayOut]);
    h.idle(LEAVE + 0.2);
  }),
];
