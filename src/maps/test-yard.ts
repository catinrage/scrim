/**
 * M0 test map: a small sand yard with walls of all three heights (low walls
 * and crates, 2.2 m walls, 3 m blocks with a dome), a crate cluster, a paved
 * square, an earth path and a covered arcade strip lit by lanterns. M1 authors
 * the real map, Dust Yard.
 */
import type { MapDef } from "../sim/map-types";

export const TEST_YARD: MapDef = {
  id: "test-yard",
  name: "Test Yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H.................,,,,..................H",
    "H.................,,,,.....#######......H",
    "H.......HHHH......,,,,.....#.....#......H",
    "H.......HH^H......,,,,.....#..D..#...P..H",
    "H.......HHHH......,,,,.....#.....#......H",
    "H.......HHHH......,,,,.P.........#......H",
    "H.................,,,,.....#######......H",
    "H...............________................H",
    "H...............________...xxX......o...H",
    "H...............___1____...xXx..........H",
    "H....o..........________....xx.......B..H",
    "H.....w.........________................H",
    "H..........nnnnn........................H",
    "H..................sss.......w......D...H",
    "H#-#-#-#-#-#-#-#-#......................H",
    "H--l-------b---l--.........nnn..........H",
    "H-----------------.........n.......D....H",
    "H#-#-#-#-#-#-#-#-#.........n............H",
    "H.......................................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
  legend: {
    "1": { tile: { floor: "paving" }, marker: { kind: "spawn", team: 0, angle: 0 } },
    l: { tile: { floor: "paving", covered: true }, marker: { kind: "prop", prop: "lantern" } },
    b: { tile: { floor: "paving", covered: true }, marker: { kind: "prop", prop: "barrel" } },
  },
};
