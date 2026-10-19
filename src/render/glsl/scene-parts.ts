/**
 * The scene's parts (load performance): the world pass is drawn by one program per part, each holding only its own
 * materials and discarding every pixel whose ray meets another part's surface (render/glsl/scene.ts scenePart):
 * ANGLE's D3D compiler (FXC) takes nearly the square of a program's size, and the whole scene in one program took
 * minutes on Windows. Every pixel is drawn by exactly one part, with the same code as before: the same picture, for
 * a ray cast per part (a few per cent of the pass).
 */
export const SCENE_PART = {
  /** Open floors of sand, earth, planks, concrete, gravel, grass and mud. */
  ground: 0,
  /** Open floors of asphalt, paving (slabs, setts), metal and brick: every other floor. */
  paved: 1,
  /** Stone buildings: sandstone and plaster faces, roofs and wall tops. */
  masonry: 2,
  /** Every other solid: crates, sandbags, metal, rock, concrete, a hedge, and the low solids' rubble. */
  works: 3,
} as const;

/** How many programs draw the scene. */
export const SCENE_PARTS = Object.keys(SCENE_PART).length;
