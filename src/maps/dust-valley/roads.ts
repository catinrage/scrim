/**
 * Dust Valley's roads, laid before the districts (which build round them):
 * the highway from the base's east gate through the checkpoint (one 6 m
 * lane between its barriers) and the crossroads to the town gate (10 m,
 * paved, earth shoulders), the north road
 * from the base's north gate to the village (8 m of packed earth), the
 * crossroads' road north to it and south to the compound, the town's main
 * streets, the base's inner roads and two desert tracks (6 m) to the
 * compound's side gates. Every stretch is an edge of the road graph, every
 * width at least the tank's 3.6 m with a lane to spare.
 */
import { road, type MapBuilder, type RoadOpts } from "../builder";
import { NODES, type NodeName } from "./layout";

const HIGHWAY: RoadOpts = { width: 10, floor: "stone", kind: "highway", shoulder: { floor: "earth", width: 1 } };
const STREET: RoadOpts = { width: 10, floor: "stone", kind: "street" };
const SIDE_STREET: RoadOpts = { width: 8, floor: "stone", kind: "street" };
const ROAD: RoadOpts = { width: 8, floor: "earth", kind: "road" };
const TRACK: RoadOpts = { width: 6, floor: "earth", kind: "track" };
const DRIVE: RoadOpts = { width: 6, floor: "paving", kind: "road" };

/** Every stretch: from, to, how it is built. */
const STRETCHES: readonly (readonly [NodeName, NodeName, RoadOpts])[] = [
  // Minor roads first, so the bigger road through a junction paves it.
  // North: the road to the village, the crossroads' road up to it, the village road down into town.
  ["baseNorthGate", "northBend", ROAD],
  ["northBend", "northJunction", ROAD],
  ["northJunction", "villageSquare", ROAD],
  ["crossroads", "northJunction", ROAD],
  ["villageSquare", "townNorth", ROAD],
  // South: the crossroads' road to the compound gate and its drive, the tracks to its side gates.
  ["crossroads", "compoundGate", ROAD],
  ["compoundGate", "villa", DRIVE],
  ["baseSouthGate", "southBend", TRACK],
  ["southBend", "compoundWest", TRACK],
  ["townSouth", "compoundEast", TRACK],
  // The base's inner roads (its walls and gates come later).
  ["baseNorthGate", "baseYard", ROAD],
  ["baseYard", "baseSouthGate", ROAD],
  ["baseYard", "baseGate", { ...ROAD, floor: "stone" }],
  // The town's streets.
  ["townNorth", "plaza", SIDE_STREET],
  ["plaza", "townSouth", SIDE_STREET],
  ["townGate", "plaza", STREET],
  // The highway.
  ["baseGate", "checkpointWest", HIGHWAY],
  // Through the checkpoint the barriers leave one lane.
  ["checkpointWest", "checkpointEast", { ...HIGHWAY, lane: 6 }],
  ["checkpointEast", "crossroads", HIGHWAY],
  ["crossroads", "townGate", HIGHWAY],
];

export function roads(b: MapBuilder): void {
  for (const [name, [x, y]] of Object.entries(NODES)) b.roadNode(name, x, y);
  for (const [from, to, opts] of STRETCHES) road(b, from, to, opts);
}
