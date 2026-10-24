/**
 * The Depot's guards: nine posts (`guard-post` placements: where each stands
 * and faces as the heist begins, in the order the guards take them) and the
 * routes four of them walk once they think (`waypoint` placements, `params:
 * { route, order, wait?, look? }`: walked in ascending order, in a loop,
 * `wait` seconds at a point, facing `look`).
 *
 *  1. **The gate**: no route. He stands by the hut and watches the gateway,
 *     his back to the yard — and to the hut's back wall, where the yard
 *     lamp's switch is.
 *  2. **yard** (66 m; a loop of about 36 s at a walk, its waits counted):
 *     the passage's mouth, the office's front, round the forecourt's pool and
 *     back up the dark lane.
 *  3. **dock** (69 m, 39 s): the apron, the passage's mouth — where it
 *     crosses the yard patrol —, the walkway, through the warehouse's east
 *     door, the north aisle, down the west one and out by the dock.
 *  4. **office** (47 m, 33 s): the lobby — eight seconds watching the front
 *     door, his back to the corridor's door —, through that door (which he
 *     shuts behind him) to the corridor's far end, and back by the back
 *     door, which he stops to look at.
 *  5. **back** (126 m, about a minute): the fuse box, down the fence past
 *     the gap, along the warehouse's front, up the passage and east along the
 *     back strip to the back gate, then the whole strip back.
 *
 *  6. **The east gate**: no route; he stands by the booth and watches it.
 *  7. **garage**: the apron, in by a roller door, round the trucks and the
 *     store's door, out by the other, past the trailers.
 *  8. **bank**: the counting house's lobby — six seconds watching the front
 *     door —, through the guard room to the corridor's far end, and back by
 *     the back door.
 *  9. **park**: the truck park, up the dark strip along the east wall to the
 *     side door, down again, along the south wall by the gate and round the
 *     trailers.
 *
 * The windows these leave: at his post the lobby guard has his back to the
 * corridor's door and the lobby's north wall; on his round the lobby is
 * nobody's, and the door behind its desk leads on; the back strip sees its
 * guard twice a minute, and has a skip to stand behind; the passage's mouth,
 * where three routes meet, is the place to watch before crossing to the
 * office's front. (How long each lasts is the guards' pace: sim/guards/. The
 * level's tests find them, whatever it is: tests/depot-thief.ts.)
 */
import * as smath from "../../core/smath";
import type { MapBuilder } from "../builder";
import { DEPOT_SPOTS } from "./layout";

const EAST = 0;
const SOUTH = Math.PI / 2;
const WEST = Math.PI;
const NORTH = -Math.PI / 2;

/** A point of a route: where, how long he stands there (s) and which way he looks meanwhile. */
export interface RoutePoint {
  readonly x: number;
  readonly y: number;
  readonly wait?: number;
  readonly look?: number;
}

/** The patrol routes, each in the order it is walked. */
export const ROUTES = {
  yard: [
    { x: 33.5, y: 21.5, wait: 3, look: SOUTH },
    { x: 38.5, y: 20.5, wait: 2, look: NORTH },
    { x: 52.5, y: 20.5 },
    { x: 56.5, y: 28.5, wait: 3, look: WEST },
    { x: 50.5, y: 34.5 },
    { x: 42.5, y: 34.5, wait: 2, look: EAST },
    { x: 34.5, y: 31.5 },
  ],
  dock: [
    { x: 17.5, y: 27.5, wait: 4, look: SOUTH },
    { x: 26.5, y: 26.5 },
    { x: 31.5, y: 21.5 },
    { x: 31.5, y: 14.5, wait: 2, look: NORTH },
    { x: 25.5, y: 11.5 },
    { x: 12.5, y: 11.5, wait: 2, look: WEST },
    { x: 9.5, y: 16.5 },
    { x: 17.5, y: 20.5, wait: 3, look: NORTH },
  ],
  office: [
    { x: DEPOT_SPOTS.lobbyPost.x, y: DEPOT_SPOTS.lobbyPost.y, wait: 8, look: SOUTH },
    { x: 57.5, y: 10.5, wait: 4, look: WEST },
    // On his way back he tries the back door (and so his round is no half of the back guard's: the two drift apart).
    { x: 45.5, y: 10.8, wait: 2, look: NORTH },
  ],
  back: [
    { x: 11.5, y: 6.5, wait: 4, look: SOUTH },
    { x: 5.5, y: 22.5, wait: 2, look: WEST },
    { x: 9.5, y: 25.5 },
    { x: 27.5, y: 25.5 },
    { x: 30.5, y: 7.5 },
    { x: 51.5, y: 6.5, wait: 3, look: EAST },
  ],
  garage: [
    { x: 75.5, y: 26.5, wait: 3, look: SOUTH },
    { x: 71.5, y: 21.5 },
    { x: 68.5, y: 11.5, wait: 2, look: EAST },
    { x: 79.5, y: 12.5 },
    { x: 81.5, y: 21.5, wait: 2, look: SOUTH },
    { x: 88.5, y: 36.5 },
  ],
  bank: [
    { x: DEPOT_SPOTS.bankPost.x, y: DEPOT_SPOTS.bankPost.y, wait: 6, look: SOUTH },
    { x: 100.5, y: 13.5 },
    { x: 117.5, y: 10.8, wait: 3, look: WEST },
    { x: 109.5, y: 10.8, wait: 2, look: NORTH },
  ],
  park: [
    { x: 96.5, y: 27.5, wait: 3, look: SOUTH },
    { x: 115.5, y: 27.5 },
    { x: 121.5, y: 14.5, wait: 2, look: NORTH },
    { x: 121.5, y: 30.5 },
    { x: 101.5, y: 37.5, wait: 2, look: EAST },
    { x: 89.5, y: 30.5 },
  ],
} as const satisfies Record<string, readonly RoutePoint[]>;

export type RouteName = keyof typeof ROUTES;

/** The posts, in the order the guards take them: where, facing, and the route walked from there (none: he keeps his post). */
export const POSTS: readonly { readonly at: { readonly x: number; readonly y: number }; readonly angle: number; readonly route?: RouteName }[] = [
  // Toward the gateway's middle, from beside the hut.
  { at: DEPOT_SPOTS.gatePost, angle: smath.atan2(DEPOT_SPOTS.gate.y - DEPOT_SPOTS.gatePost.y, DEPOT_SPOTS.gate.x - DEPOT_SPOTS.gatePost.x) },
  { at: DEPOT_SPOTS.yardPost, angle: SOUTH, route: "yard" },
  { at: DEPOT_SPOTS.dockPost, angle: SOUTH, route: "dock" },
  { at: DEPOT_SPOTS.lobbyPost, angle: SOUTH, route: "office" },
  { at: DEPOT_SPOTS.backPost, angle: WEST, route: "back" },
  // The east yard's: the east gate's (toward its gateway's middle, from beside the booth), the garage's, the counting
  // house's (in its lobby, toward the front door), the truck park's.
  { at: DEPOT_SPOTS.eastGatePost, angle: smath.atan2(DEPOT_SPOTS.eastGate.y - DEPOT_SPOTS.eastGatePost.y, DEPOT_SPOTS.eastGate.x - DEPOT_SPOTS.eastGatePost.x) },
  { at: DEPOT_SPOTS.garagePost, angle: SOUTH, route: "garage" },
  { at: DEPOT_SPOTS.bankPost, angle: SOUTH, route: "bank" },
  { at: DEPOT_SPOTS.parkPost, angle: SOUTH, route: "park" },
];

export function guards(b: MapBuilder): void {
  for (const p of POSTS) b.entity("guard-post", p.at.x, p.at.y, p.angle, p.route ? { route: p.route } : undefined);
  for (const name of Object.keys(ROUTES) as RouteName[]) {
    ROUTES[name].forEach((p: RoutePoint, i) => {
      const params = { route: name, order: i + 1, ...(p.wait === undefined ? {} : { wait: p.wait }), ...(p.look === undefined ? {} : { look: p.look }) };
      b.entity("waypoint", p.x, p.y, p.look ?? 0, params);
    });
  }
}
