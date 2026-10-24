/**
 * Dust Yard (PLAN §3): the sandbox map. Team A spawns in the west, team B in
 * the east; three lanes join them, CS2D-style:
 *  - north: a covered arcade lit by hanging lanterns, pillars and canvas
 *    awnings on its courtyard side (the "into the shade" walk);
 *  - middle: the sunlit courtyard — a paved square round the well with a
 *    palm, more palms on the sand, a floodlight, an L wall, low walls, crates
 *    and barrels for cover;
 *  - south: a dark covered tunnel under the south buildings, four tired
 *    lamps hung beside its pillars so the pillars throw long shadows down
 *    it (dark stretches between the pools), with a covered passage up into
 *    the courtyard.
 * South of the tunnel, the training band: a firing range in the west (a plank
 * firing platform — the map's wood floor — and dummies at 5, 10, 20 and 35 m,
 * each in its own lane so none stands in front of another, a stone line and a
 * sign at each distance, a sandbag berm and a metal backstop; standing on the
 * platform, the camera reaches down the lane: a lookout) and a grenade yard in
 * the east (wall-height corners, crate stacks and low walls to bank grenades
 * off). Weapon racks stand in both spawns; bot waypoints cover every area.
 * Corridors are 2–4 tiles wide.
 */
import type { EntityPlacement } from "../sim/map-placements";
import type { MapDef } from "../sim/map-types";
import { BEACON_MODES, CTF_MODES, FIGHT_MODES, NIGHT_MODES, STRIKE_MODES, TUTORIAL_MODES } from "./modes";

/** The firing range: where to stand, and where the dummies are (metres along the lane, due east). */
export const RANGE = {
  /** Firing position in the middle of the plank platform (tile centre): every dummy is in the clear from here. */
  x: 4.5,
  y: 39.5,
  /** Distances of the dummies, due east of the platform's edge line (x). */
  distances: [5, 10, 20, 35] as const,
  /** Each dummy's lane (the y of its row, by distance): from (x, lane) it stands exactly its distance due east. */
  lanes: [37.5, 41.5, 38.5, 40.5] as const,
  /** The plank firing platform (tiles, x0/y0 inclusive, x1/y1 exclusive): its lookout. */
  platform: { x0: 1, y0: 37, x1: 5, y1: 43 },
} as const;

/** Spots the shot harness and tests use (tile centres). */
export const SPOTS = {
  well: { x: 31.5, y: 18.5 },
  /** The palm on the paved square, north-west of the well. */
  palm: { x: 28.5, y: 16.5 },
  /** Open courtyard sand between the arcade and the square. */
  courtyard: { x: 24.5, y: 13.5 },
  /** Sunlit courtyard sand just south of the arcade's awnings. */
  arcadeFront: { x: 30.5, y: 12.5 },
  /** Deep inside the arcade, between two lanterns. */
  arcadeInside: { x: 28.5, y: 6.5 },
  tunnel: { x: 24.5, y: 30.5 },
  floodlight: { x: 44.5, y: 12.5 },
  range: { x: 4.5, y: 39.5 },
  grenadeYard: { x: 54.5, y: 41.5 },
  spawnA: { x: 4.5, y: 17.5 },
  spawnB: { x: 59.5, y: 17.5 },
} as const;

/** A region of the yard (sim/map-regions.ts): a box `w` × `h` m round (x, y), its sides along the grid. */
const region = (kind: string, x: number, y: number, w: number, h: number, params: Readonly<Record<string, string | number>> = {}): EntityPlacement => ({ kind, x, y, angle: 0, params: { w, h, ...params } });

/**
 * What the yard marks out for a game of rounds (Strike, until its own map lands: docs/plan M6): each spawn room is its
 * side's buy zone — the west the attackers' (spawn group 0), the east the defenders' —, two sites on the defenders'
 * side of the middle (A in the east court under the floodlight, B at the tunnel's east end), and its places by name.
 */
const STRIKE_REGIONS: readonly EntityPlacement[] = [
  region("buy-zone", 5.5, 18, 9, 14, { team: 0 }),
  region("buy-zone", 58.5, 18, 9, 14, { team: 1 }),
  region("site", 44, 14.5, 10, 7, { name: "A" }),
  region("site", 47, 30, 12, 3, { name: "B" }),
  region("callout", 5.5, 18, 9, 14, { name: "West spawn" }),
  region("callout", 58.5, 18, 9, 14, { name: "East spawn" }),
  region("callout", 32, 6.5, 32, 6, { name: "Arcade" }),
  region("callout", 32, 18.5, 40, 17, { name: "Court" }),
  region("callout", 32, 18.5, 10, 7, { name: "Well" }),
  region("callout", 32, 30, 44, 3.2, { name: "Tunnel" }),
  region("callout", 32, 28, 4, 2, { name: "Tunnel stairs" }),
  region("callout", 9.5, 6.5, 12, 7, { name: "North-west" }),
  region("callout", 54, 6.5, 12, 7, { name: "North-east" }),
  region("callout", 5.5, 30, 8, 10, { name: "South-west" }),
  region("callout", 56.5, 30, 6, 10, { name: "South-east" }),
  region("callout", 23, 39.5, 44, 9, { name: "Range" }),
  region("callout", 54.5, 40.5, 16, 12, { name: "Grenade yard" }),
];

/**
 * Where Beacon's light may stand on the yard (sim/beacon/map.ts): the court's middle north and south of the well — the
 * fair ground, as far from either spawn —, its west and east ends, and the range and the grenade yard, each a long way
 * round for one side.
 */
const BEACON_SPOTS: readonly EntityPlacement[] = [
  { kind: "beacon", x: 31.5, y: 11.5, angle: 0, params: { name: "Arcade front" } },
  { kind: "beacon", x: 31.5, y: 22.5, angle: 0, params: { name: "South court" } },
  { kind: "beacon", x: 21.5, y: 20.5, angle: 0, params: { name: "West court" } },
  { kind: "beacon", x: 42.5, y: 19.5, angle: 0, params: { name: "East court" } },
  { kind: "beacon", x: 22.5, y: 39.5, angle: 0, params: { name: "Range" } },
  { kind: "beacon", x: 53.5, y: 41.5, angle: 0, params: { name: "Grenade yard" } },
];

/**
 * What the yard marks out for Capture the Flag (sim/ctf/map.ts): a base in each spawn room — the raiders' (group 0) in
 * the west, the task force's (group 1) in the east —, its flag's stand at the room's north end by the passage up to the
 * north-west (north-east) yard and the arcade, six metres from the spawns, so that one who takes it is not standing
 * among those who come back. 55 m apart by the three lanes.
 */
const CTF_BASES: readonly EntityPlacement[] = [
  { kind: "flag", x: 4.5, y: 11.5, angle: Math.PI / 2, params: { team: 0 } },
  { kind: "flag", x: 59.5, y: 11.5, angle: Math.PI / 2, params: { team: 1 } },
];

export const DUST_YARD: MapDef = {
  id: "dust-yard",
  name: "Dust Yard",
  // A fighting ground, and Strike's stand-in until its own map lands; the Tutorial's course runs down to its range.
  modes: [...FIGHT_MODES, ...STRIKE_MODES, ...BEACON_MODES, ...NIGHT_MODES, ...CTF_MODES, ...TUTORIAL_MODES],
  entities: [...STRIKE_REGIONS, ...BEACON_SPOTS, ...CTF_BASES],
  // On the range's platform (and a step off it) the view reaches the 35 m dummy.
  lookouts: [{ x0: RANGE.platform.x0, y0: RANGE.platform.y0 - 1, x1: RANGE.platform.x1 + 1, y1: RANGE.platform.y1 + 1, reach: 30 }],
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "HHHHHHHHHHHHHHHHHTTTTTTTTTTHHHHHHHHTTTTTTTTTTHHHHHHHHHHHHHHHHHHH",
    "HHHHHHHHHHHH^HHHHTTTVTTTTTTHHH^HHHHTTTTTVTTTTHHHHH^HHHHHHHvHHHHH",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "HHHH,,,,,,,,,,,,-----Xx----------bb---------x---,,,,,,,,,,,,HHHH",
    "HHHH,,,,,,,,e,,,--------------------------------,,,,e,,,,,,,HHHH",
    "HHHH,,,,,,,,,,,,--l-c-l---l---l---l---l---l-c-l-,,,,,,,,,,,,HHHH",
    "HHHH,,,,,,,,,,,,------------c-------c-----------,,,,,,,,,,,,HHHH",
    "HHHH,e,,HHHHHHHH--------------------------------HHHHHHHH,,e,HHHH",
    "HHHH,,,,HHHHHHHH#aa#aa#aa#aa#aa#aa#aa#aa#aa#aa##HHHHHHHH,,,,HHHH",
    "HHHH,,,,HHHH.......#...........................TVTTTHHHH,,,,HHHH",
    "H.........HH.......#......o....................TTTTTHH.........H",
    "H.......w.HH...xx..#w.......................G..TTTTTHH.w.......H",
    "H1._____..HH...X.................w....##............HH.._____.4H",
    "H.._____..HH..........P................#w...........HH.._____..H",
    "H.._____..HH..w............__________..........ss...HH.._____..H",
    "H2._____..................._Y________..................._____.5H",
    "H.._@___....,,,,,,,,,,,,,,,__________,,,,,,nnn,,,,,,....___$_..H",
    "H..___@_....,,,,,,nnn,,,,,,____W_____,,,,,,,,,,,,,,,...._$___..H",
    "H3._@___....,,,,,,,,,,,,,,,__________,,,,,,,,,,,,,,,....___$_.6H",
    "H..___@_..HH..............w__________..........w....HH.._$___..H",
    "H.._@___..HH...............__________...............HH..___$_..H",
    "H..__p__..H..TTQTT.......................P..........HH..__p__..H",
    "H.........H..TTTTT......P.........w.............x...HH.........H",
    "H.........H..TTTTT.w.............nnn......#....xX...HH.........H",
    "HH,,,,HHHH............................oo..#.......w...HH,,,,HHHH",
    "HH,,,,HHHH.....................w..........#...........HH,,,,HHHH",
    "HH,,,,,,,,HHHHHHHHHHHHHHHHHHHH;;;;HHHHHHHHHHHHHHHHHHHH,,,,,,HHHH",
    "HH,e,,,,,,HHHHHHHHHHHHHHHHHHHH;;;;HHHHHHHHHHHHHHHHHHHH,,,e,,HHHH",
    "HH,,,,,,,,;;;;;;#;;;;;;;;;;;;;;u;;;;;;#;;;;;;;;;;;;;;;,,,,,,HHHH",
    "HH,,,,,,,,;u;;;t;;;;u;;;;;;t;;;;;;;;;;;t;;;;u;;;t;;;u;,,,,,,HHHH",
    "HH,,,,HHH;;;;;;;;;;;;;;;;;;;#;;;;;;;;;;;;;;;;;;#;;;;;;,,,,,,HHHH",
    "HH,,,,HHHHHHTTTTTTTTTTTHHHHHHHHHHHHTTTTTTTTTTTHHHHHHHHHH,,,,HHHH",
    "HH,e,,HHHHHHTTTTVTTTTTTH^HHHHHHHHHHTTTTTTTTTTTHHvHHHHHHH,e,,HHHH",
    "HH,,,,HHHHHHTTTTTTTTTTTHHHHHHHHHHHHTTTTTQTTTTTHHHHHHHHHH,,,,HHHH",
    "H,,,,,,HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHMH................H",
    "H,,,s,,,,f,,,,g,nnn,,,,,j,,,,,nnn,,,,,,y,,,ssMH..w.............H",
    "H====,,,,d,,,,:,,,,,,,,,:,,,,,,,,,,,,,,:,,,ssMH..nnn...#...Xx..H",
    "H====,,,,:,,,,:,,,,,,,,,d,,,,,,,,,,,,,,:,,,ssMH..n.....#.......H",
    "H====,,,,:,,,,:,,,,,e,,,:,,,,,,,,,,,,,,:,,,ssMH..n..####....o..H",
    "H====,,,,:,,,,:,,,,,,,,,:,,,,,,,,,,,,,,d,,,ssMH................H",
    "H====,,,,:,,,,d,,,,,,,,,:,,,,,,,,,,,,,,:,,,ssMH..o...w...nn.w..H",
    "H====,,,e:,,,,:,,,,,,,,,:,,,,,,,,,,,e,,:,,,ssMH............n...H",
    "H,,,s,,,,:,,,,:,nnn,,,,,:,,,,,nnn,,,,,,:,,,ssMH..ssss..XX......H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHMH........X....#..H",
    "HHHHHHHH^HHHHHHHHHHHHHHHHHHHHHHHH^HHHHHHHHHHHHH.w...........#..H",
    "HHHHHHHHHHHHHHHHHHHHvHHHHHHHHHHHHHHHHHHHHHHHHHH......nn.o...###H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
  legend: {
    // Tall plaster buildings (with parapet trim), and a dome / vent on a plaster roof.
    T: { tile: { solid: "tall", wall: "plaster", trim: true } },
    Q: { tile: { solid: "tall", wall: "plaster", trim: true }, marker: { kind: "prop", prop: "dome" } },
    V: { tile: { solid: "tall", wall: "plaster", trim: true }, marker: { kind: "prop", prop: "vent" } },
    // The yard's floodlight, on a pole in the north-east corner, aimed across the courtyard at the well.
    G: { marker: { kind: "prop", prop: "floodlight", rot: 2.7 } },
    // Corrugated metal backstop behind the range berm.
    M: { tile: { solid: "wall", wall: "metal" } },
    // Lanterns hanging in the arcade (covered paving) and in the tunnel (covered stone, dimmer and tired).
    l: { tile: { floor: "paving", covered: true }, marker: { kind: "prop", prop: "lantern" } },
    t: { tile: { floor: "stone", covered: true }, marker: { kind: "prop", prop: "lantern", scale: 0.8 } },
    b: { tile: { floor: "paving", covered: true }, marker: { kind: "prop", prop: "barrel" } },
    // The well and the palm on the paved square.
    W: { tile: { floor: "paving" }, marker: { kind: "prop", prop: "well" } },
    Y: { tile: { floor: "paving" }, marker: { kind: "prop", prop: "palm" } },
    // Range dummies stand on the earth lanes and face the platform (west).
    d: { tile: { floor: "earth" }, marker: { kind: "dummy", facing: Math.PI } },
    // Range signs at the north end of each distance line.
    f: { tile: { floor: "stone" }, marker: { kind: "prop", prop: "sign", label: "5", rot: Math.PI / 2 } },
    g: { tile: { floor: "stone" }, marker: { kind: "prop", prop: "sign", label: "10", rot: Math.PI / 2 } },
    j: { tile: { floor: "stone" }, marker: { kind: "prop", prop: "sign", label: "20", rot: Math.PI / 2 } },
    y: { tile: { floor: "stone" }, marker: { kind: "prop", prop: "sign", label: "35", rot: Math.PI / 2 } },
    // Weapon racks against the spawn walls, facing into the spawn (A faces east, B west).
    "1": { marker: { kind: "prop", prop: "rack", weapon: "carbine", rot: 0 } },
    "2": { marker: { kind: "prop", prop: "rack", weapon: "longshot", rot: 0 } },
    "3": { marker: { kind: "prop", prop: "rack", weapon: "scattergun", rot: 0 } },
    "4": { marker: { kind: "prop", prop: "rack", weapon: "carbine", rot: Math.PI } },
    "5": { marker: { kind: "prop", prop: "rack", weapon: "longshot", rot: Math.PI } },
    "6": { marker: { kind: "prop", prop: "rack", weapon: "scattergun", rot: Math.PI } },
    // Spawns on the paved spawn squares (the built-in A and B stand on sand, which would hole the paving).
    "@": { tile: { floor: "paving" }, marker: { kind: "spawn", team: 0 } },
    $: { tile: { floor: "paving" }, marker: { kind: "spawn", team: 1 } },
    // Bot waypoints on the floors that are not sand.
    e: { tile: { floor: "earth" }, marker: { kind: "waypoint" } },
    p: { tile: { floor: "paving" }, marker: { kind: "waypoint" } },
    c: { tile: { floor: "paving", covered: true }, marker: { kind: "waypoint" } },
    u: { tile: { floor: "stone", covered: true }, marker: { kind: "waypoint" } },
  },
};
