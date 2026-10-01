/**
 * The doors' models (the model atlas, P7b; sim/doors/): a leaf and the frame it hangs in, built from the atlas's
 * existing materials (it holds its 64: nothing new).
 *
 * - **The leaf** (`…-leaf`): hinged on its model's z axis — the origin is the hinge at the floor, x runs across the
 *   leaf to its latch edge, y is its thickness, z up — so a yaw about the origin is its swing. Drawn standing: shut,
 *   across its doorway against the face of its tile (one each side: a door has two faces, and its tile is solid
 *   between them); open, swung in against the jamb (client/renderers/door.ts).
 * - **One side of the frame** (`…-frame`): origin at the tile's centre on the floor, x out of the face, y along the
 *   wall. Two jambs and a head stand proud of the wall's face round the doorway, and half the threshold lies in it;
 *   drawn twice, once each way.
 * - **Its top** (`…-top`, the same frame): what the camera sees of a shut door from straight above — the head of its
 *   frame from face to face over its tile, and the leaf's line across it, as a door is drawn on a plan. Drawn while
 *   it is shut; open, the doorway is clear to look into.
 *
 * Everything is a little larger than life: a door seen from above is its edge and a leaning face, and a part thinner
 * than three pixels is drawn as its footprint only (render/glsl/model.ts), so the leaf is 8 cm thick, its rails 10,
 * the frame 11 proud. They are fixtures (`ModelDef.fixture`): lit as the wall they are set in, with no rim light of
 * their own by night.
 */
import { ball, box, disc, P, tube } from "../model-parts";
import type { MaterialId, ModelDef, PartDef } from "../model-types";

/** A leaf: its width hinge to latch (m), where it starts over the threshold, its top, and half its thicknesses. */
export const LEAF = { width: 0.86, z0: 0.012, z1: 2.0, core: 0.04, rail: 0.05 } as const;
/** The frame: how far it stands proud of the wall's face (m), a jamb's half width, the head's height, the doorway's half width between the jambs. */
export const FRAME = { proud: 0.11, jamb: 0.035, head: 0.2, top: 2.2, opening: 0.43 } as const;

const BEVEL = 0.008;

/** A board standing across the leaf from x0 to x1, from z0 up to z1, `thick` its half thickness. */
const board = (x0: number, x1: number, z0: number, z1: number, thick: number, mat: MaterialId): PartDef => box(x0, x1, { mat, w: thick, h: (z1 - z0) / 2, z: (z0 + z1) / 2, bevel: BEVEL });

/** The three knuckles of its hinges, at the hinge edge. */
const hinges = (): PartDef[] => [0.32, 1.0, 1.7].map((z) => disc(P(-0.014, 0, z), { mat: "gunmetal", r: 0.022, h: 0.075, bevel: 0.004 }));

/**
 * A leaf's handle and lock: how far along the leaf from the hinge (m), how high, and how far its lever stands off the
 * leaf's middle past the leaf's own face (`reach`): where a hand takes it, and where a pick works its lock.
 */
export const HANDLE = { along: LEAF.width - 0.085, z: 1.0, proud: 0.04 } as const;

/** A lever handle each side at the latch edge (`reach`: how far its face is from the leaf's middle), on its rose. */
function handles(reach: number, mat: MaterialId): PartDef[] {
  const x = HANDLE.along;
  const out: PartDef[] = [];
  for (const side of [-1, 1]) {
    out.push(ball(P(x, side * (reach + 0.012), HANDLE.z), { mat, r: 0.028, ry: 0.016, rz: 0.028 }));
    out.push(tube(x - 0.115, x + 0.012, { mat, r: 0.015, solid: true, caps: "round", y: side * (reach + HANDLE.proud), z: HANDLE.z, bevel: 0.003 }));
  }
  return out;
}

/**
 * A panelled wooden door: a walnut core seen as four sunk panels between birch stiles, rails and mullions, a brass
 * lever each side, three hinge knuckles.
 */
const WOOD_LEAF: ModelDef = {
  id: "door-wood-leaf",
  fixture: true,
  parts: [
    board(0.004, LEAF.width - 0.004, LEAF.z0, LEAF.z1, LEAF.core, "wood"),
    // The stiles (hinge and latch edges), then the rails: top, lock, bottom.
    board(0, 0.11, LEAF.z0, LEAF.z1, LEAF.rail, "birch"),
    board(LEAF.width - 0.11, LEAF.width, LEAF.z0, LEAF.z1, LEAF.rail, "birch"),
    board(0.11, LEAF.width - 0.11, LEAF.z1 - 0.15, LEAF.z1, LEAF.rail, "birch"),
    board(0.11, LEAF.width - 0.11, 0.915, 1.085, LEAF.rail, "birch"),
    board(0.11, LEAF.width - 0.11, LEAF.z0, 0.25, LEAF.rail, "birch"),
    // The mullions: two panels above the lock rail, two below.
    board(LEAF.width / 2 - 0.04, LEAF.width / 2 + 0.04, 1.085, LEAF.z1 - 0.15, LEAF.rail, "birch"),
    board(LEAF.width / 2 - 0.04, LEAF.width / 2 + 0.04, 0.25, 0.915, LEAF.rail, "birch"),
    ...handles(LEAF.rail, "brass"),
    ...hinges(),
  ],
};

/**
 * A plated steel door: grey painted plate in a gunmetal edge frame, two stiffening bands across it, a yellow hazard
 * band above them, a black lock case with a steel lever each side.
 */
const STEEL_LEAF: ModelDef = {
  id: "door-steel-leaf",
  fixture: true,
  parts: [
    board(0.004, LEAF.width - 0.004, LEAF.z0, LEAF.z1, LEAF.core, "paint-grey"),
    board(0, 0.06, LEAF.z0, LEAF.z1, LEAF.rail, "gunmetal"),
    board(LEAF.width - 0.06, LEAF.width, LEAF.z0, LEAF.z1, LEAF.rail, "gunmetal"),
    board(0.06, LEAF.width - 0.06, LEAF.z1 - 0.07, LEAF.z1, LEAF.rail, "gunmetal"),
    board(0.06, LEAF.width - 0.06, LEAF.z0, 0.08, LEAF.rail, "gunmetal"),
    board(0.06, LEAF.width - 0.06, 0.6, 0.67, LEAF.rail, "gunmetal"),
    board(0.06, LEAF.width - 0.06, 1.33, 1.4, LEAF.rail, "gunmetal"),
    // The hazard band, just proud of the plate.
    board(0.06, LEAF.width - 0.06, 1.52, 1.72, LEAF.core + 0.005, "paint-yellow"),
    // The lock case round the lever, through the leaf.
    box(LEAF.width - 0.23, LEAF.width - 0.06, { mat: "black", w: LEAF.rail + 0.012, h: 0.09, z: 1.0, bevel: 0.006 }),
    ...handles(LEAF.rail + 0.012, "steel"),
    ...hinges(),
  ],
};

/** One side of a frame in `mat`, its threshold in `sill`: two jambs, the head over them, half the threshold. */
function frame(id: string, mat: MaterialId, sill: MaterialId): ModelDef {
  const x0 = 0.5;
  const x1 = 0.5 + FRAME.proud;
  const jamb = (side: number): PartDef => box(x0, x1, { mat, w: FRAME.jamb, h: (FRAME.top - FRAME.head) / 2, y: side * (0.5 - FRAME.jamb), z: (FRAME.top - FRAME.head) / 2, bevel: BEVEL });
  return {
    id,
    fixture: true,
    parts: [
      jamb(-1),
      jamb(1),
      box(x0, x1 + 0.01, { mat, w: 0.5, h: FRAME.head / 2, z: FRAME.top - FRAME.head / 2, bevel: BEVEL }),
      // Half the threshold, lying in the doorway (flat: it is trodden on).
      box(0, 0.5, { mat: sill, w: FRAME.opening, z: 0.014, round: 0.01 }),
    ],
  };
}

/** How high a shut door's top lies (m): a hair over its tile's (the wall's height), so it covers it. */
const TOP_Z = FRAME.top + 0.006;

/** A shut door from above: its frame's head across its tile in `mat`, the leaf's line in `leaf` — with `marks` on it, if any. */
function top(id: string, mat: MaterialId, leaf: MaterialId, marks: MaterialId | null): ModelDef {
  const parts: PartDef[] = [
    box(-0.5, 0.5, { mat, w: 0.5, z: TOP_Z, round: 0.012 }),
    box(-LEAF.rail, LEAF.rail, { mat: leaf, w: FRAME.opening, z: TOP_Z + 0.006, round: 0.01 }),
  ];
  // A security door's hazard marks along its line.
  if (marks) for (const y of [-0.24, 0, 0.24]) parts.push(box(-LEAF.rail, LEAF.rail, { mat: marks, w: 0.05, y, z: TOP_Z + 0.01 }));
  return { id, fixture: true, parts };
}

export const DOOR_MODELS: readonly ModelDef[] = [
  WOOD_LEAF,
  frame("door-wood-frame", "wood", "wood"),
  STEEL_LEAF,
  frame("door-steel-frame", "gunmetal", "steel"),
  top("door-wood-top", "wood", "birch", null),
  top("door-steel-top", "gunmetal", "paint-grey", "paint-yellow"),
];
