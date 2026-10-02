/**
 * The bulkhead light's model (the `bulkhead` prop, sim/map-types.ts PROP_INFO; drawn by client/systems/props.ts):
 * a cast lamp body on a wall, an oval glass dome standing out of it in a wire cage, and the conduit that feeds it —
 * built from the atlas's existing materials.
 *
 * The frame is the fixtures' (switch-models.ts): origin where it hangs (on the wall's face, at its height), x out
 * of the wall, y along it, z up. Its glass is the one moving part: it glows by the draw's light (anim "light": the
 * lamp's power — dark when its switch is off or its fuse pulled, stuttering as it comes back on).
 *
 * It is read from above, so what shows is its top: the glass stands well out past the body (no hood over it — the
 * camera would see the hood and no light), and the cage's ribs run over it, dark lines across the glow.
 * Larger than life, like everything read from the camera's height (BULKHEAD_LOOK.scale).
 */
import { ball, box, disc, P } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";

/** Half the body's width along the wall and half its height (m). */
const W = 0.17;
const H = 0.1;
/** The glass: where its middle is out from the wall, and its radii out, along the wall and up. */
const GLASS = { x: 0.07, out: 0.1, along: 0.135, up: 0.08 } as const;
/** The cage stands this far off the glass (m). */
const CAGE = 0.008;

/** A rib of the cage over the glass, from the body out to its front, `y` along the wall. */
const rib = (y: number): PartDef => box(0.05, GLASS.x + GLASS.out + CAGE, { mat: "steel", w: 0.008, h: 0.008, y, z: GLASS.up * (1 - (y / GLASS.along) ** 2) ** 0.5 + CAGE, bevel: 0.003 });
/** A bar of the cage across the glass's front, `z` up from the middle. */
const bar = (z: number): PartDef => box(GLASS.x + GLASS.out, GLASS.x + GLASS.out + 2 * CAGE, { mat: "steel", w: GLASS.along - 0.02, h: 0.008, z, bevel: 0.003 });

const parts: PartDef[] = [
  // The conduit up the wall to the eaves, behind the body.
  disc(P(-0.012, 0, 0.36), { mat: "steel", r: 0.02, h: 0.26, bevel: 0.004 }),
  // The cast body against the wall, and the rim its glass sits in.
  box(-0.03, 0.035, { mat: "gunmetal", w: W, h: H, bevel: 0.016, round: 0.05 }),
  box(0.035, 0.055, { mat: "paint-grey", w: W - 0.015, h: H - 0.012, bevel: 0.01, round: 0.045 }),
  // The glass: an oval dome, lit from inside.
  ball(P(GLASS.x, 0, 0), { mat: "light", r: GLASS.out, ry: GLASS.along, rz: GLASS.up, anim: "light" }),
  // The cage: three ribs over it, two bars across its front.
  rib(-0.075),
  rib(0),
  rib(0.075),
  bar(-0.035),
  bar(0.035),
];

export const BULKHEAD_MODELS: readonly ModelDef[] = [{ id: "bulkhead", fixture: true, parts }];

/** How it is drawn: its model, its scale, and how hot its glass glows at full night (× the lamp's power). */
export const BULKHEAD_LOOK = { model: "bulkhead", scale: 1.5, glow: 1.5 } as const;
