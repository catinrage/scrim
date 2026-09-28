/**
 * The golden scripts' maps, frozen: the golden master guards the sim's code,
 * so its maps never change under it. The range is the golden master's own;
 * Dust Yard is a copy of src/maps/dust-yard.ts as it was when the logs were
 * first recorded (4b421fa), whatever the world track does to the real one.
 */
import { parseMap } from "../../src/sim/map-parser";
import type { MapDef } from "../../src/sim/map-types";

/**
 * 44 × 16 firing range with walls all round. Lanes (tile centres): dummies at
 * (13.5, 3.5) — 10 m east of (3.5, 3.5) — and (9.5, 8.5) — 6 m east of
 * (3.5, 8.5); crates (low) at (27, 3) and (25, 8) (a scattergun's pellets run
 * out over the second); a palm (a stem) at (20.5, 12.5) and sandbags at
 * x 31–34, y 12; a rack holding a Longshot at (2.5, 14.5). Spawns: team 0 at
 * (2.5, 6.5) and (2.5, 10.5), team 1 at (42.5, 1.5) and (42.5, 14.5).
 */
export const GOLDEN_RANGE_DEF: MapDef = {
  id: "golden-range",
  name: "Golden Range",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H.........................................BH",
    "H..........................................H",
    "H............D.............x...............H",
    "H..........................................H",
    "H..........................................H",
    "H.A........................................H",
    "H..........................................H",
    "H........D...............x.................H",
    "H..........................................H",
    "H.A........................................H",
    "H..........................................H",
    "H...................P.........ssss.........H",
    "H..........................................H",
    "H.r.......................................BH",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
  legend: { r: { marker: { kind: "prop", prop: "rack", weapon: "longshot", rot: 0 } } },
};
export const GOLDEN_RANGE = parseMap(GOLDEN_RANGE_DEF);

/** Dust Yard as it was (src/maps/dust-yard.ts at 4b421fa; its lookout left out: the sim never reads it). */
export const DUST_YARD_DEF: MapDef = {
  id: "dust-yard",
  name: "Dust Yard",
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
export const DUST_YARD = parseMap(DUST_YARD_DEF);
