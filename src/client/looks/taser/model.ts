/**
 * The taser's models (the model atlas, P7b): an X26-style conducted-energy weapon in safety yellow and black, and the
 * pair of probes it fires. In the weapon frame: the firing hand's grip at the origin, x along the bore, y right, z up
 * (the probes' axis 4.4 cm over the grip).
 *
 * From the back: the CID's little screen on the top of the rear, the ambidextrous safety across it, the notch; the
 * yellow housing with a black spine down its top to the front sight; the raked yellow grip (stippled) over its black
 * power magazine at the foot; the big yellow trigger guard and the black trigger; the lower front block with the red
 * laser's and the white LED's lenses; the black bezel round the bay; and the CARTRIDGE in it (anim "mag": pulled off
 * the front in a reload) — black and ribbed, its yellow band, its release buttons, the drive stun's two steel contacts
 * at its face. Solid parts: it reads from above in the hands and on its side on the floor. The materials are the
 * atlas's own (no new one: the atlas holds 64).
 */
import { grip } from "../model-kit";
import { ball, box, P, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { anchors, ON_SIDE, trigger, triggerGuard, W } from "../arsenal/pistol-kit";

const YELLOW = "paint-yellow";
/** The probes' axis over the grip, and the housing's top. */
const BORE = 0.044;
const TOP = 0.0595;
/** The grip: where it meets the housing, how long and how raked. */
const GRIP = { top: 0.031, len: 0.074, rake: 0.32 } as const;
/** The cartridge: from the bay to its face, its centre height and half height. */
const CART = { x0: 0.1, x1: 0.137, z: 0.0355, h: 0.0215 } as const;

/** The power magazine at the grip's foot: a black block along the grip's rake, just under its end. */
function powerMagazine(): PartDef {
  const d = GRIP.len + 0.009;
  const cx = -Math.sin(GRIP.rake) * d;
  const cz = GRIP.top - Math.cos(GRIP.rake) * d;
  return box(cx - 0.0205, cx + 0.0205, { mat: "polymer", w: 0.0149, h: 0.009, z: cz, bevel: 0.004, turn: { pitch: -GRIP.rake } });
}

export const TASER_MODEL: ModelDef = {
  id: "taser",
  anchors: anchors({
    butt: -0.038,
    muzzle: CART.x1 + 0.001,
    bore: BORE,
    // Both hands round the grip, the pistol's way.
    support: W(-0.004, -0.036, -0.016),
    // No brass: the port is the laser's window on the right (nothing leaves it).
    port: W(0.07, 0.015, 0.02),
    // The cartridge's bay is at the front: the spent one comes off forward, the fresh one goes on from the front.
    magWell: W((CART.x0 + CART.x1) / 2, 0, CART.z),
    handle: W(-0.002, 0, TOP),
    travel: 0.001,
    kick: 0.012,
  }),
  rest: ON_SIDE,
  // A fresh cartridge in the off hand: black.
  held: { len: 0.019, color: [0.03, 0.03, 0.033] },
  parts: [
    // The housing, the lower front block under it (the laser's and the LED's), the black bezel round the bay.
    box(-0.036, 0.098, { mat: YELLOW, w: 0.0155, w1: 0.0151, h: 0.0145, z: TOP - 0.0145, bevel: 0.006 }),
    box(0.062, 0.098, { mat: YELLOW, w: 0.0145, h: 0.0115, z: 0.0195, bevel: 0.005 }),
    box(0.094, 0.1, { mat: "polymer", w: 0.0161, h: 0.0245, z: CART.z, bevel: 0.002 }),
    // The grip (stippled), its power magazine, the trigger guard and the trigger.
    ...grip(0, { top: GRIP.top, len: GRIP.len, rake: GRIP.rake, w: 0.0142, depth: 0.0195, mat: YELLOW, detail: true }),
    powerMagazine(),
    ...triggerGuard(0.014, 0.066, { top: 0.031, bottom: -0.004, w: 0.0072, mat: YELLOW, rake: 0.18 }),
    trigger(0.03, { top: 0.0305, len: 0.02, mat: "polymer" }),
    // On top: the black spine to the front sight, the CID's screen at the rear, the safety across, the notch.
    box(-0.02, 0.09, { mat: "polymer", w: 0.0058, h: 0.0011, z: TOP + 0.0004, bevel: 0.0008 }),
    box(-0.0345, -0.0235, { mat: "screen", w: 0.0086, h: 0.0009, z: TOP + 0.0003, bevel: 0.0008 }),
    box(-0.011, 0.0, { mat: "polymer", w: 0.0166, h: 0.0028, z: TOP - 0.0045, bevel: 0.0014 }),
    box(-0.02, -0.014, { mat: "polymer", w: 0.0064, h: 0.0022, z: TOP + 0.0022, bevel: 0.001 }),
    box(0.085, 0.091, { mat: "polymer", w: 0.0019, h: 0.0022, z: TOP + 0.0022, bevel: 0.0008 }),
    // The laser's red lens and the LED's white one, on the front of the lower block.
    ball(P(0.0983, 0.0055, 0.0205), { mat: "lens-red", r: 0.0016, ry: 0.0032, rz: 0.0032 }),
    ball(P(0.0983, -0.0055, 0.0205), { mat: "glass", r: 0.0016, ry: 0.0036, rz: 0.0036 }),
    // The cartridge: black and ribbed, its yellow band, the release buttons, the drive stun's contacts at its face.
    box(CART.x0, CART.x1, { mat: "paint-black", w: 0.0151, h: CART.h, z: CART.z, bevel: 0.0035, detail: "ribs", n: 5, anim: "mag" }),
    box(0.123, 0.129, { mat: YELLOW, w: 0.0155, h: CART.h + 0.0004, z: CART.z, bevel: 0.0015, anim: "mag" }),
    box(0.104, 0.11, { mat: "grey", w: 0.0157, h: 0.0052, z: CART.z, bevel: 0.0015, anim: "mag" }),
    box(0.134, 0.1395, { mat: "steel", w: 0.0026, y: 0.0105, h: 0.0026, z: CART.z, bevel: 0.0009, anim: "mag" }),
    box(0.134, 0.1395, { mat: "steel", w: 0.0026, y: -0.0105, h: 0.0026, z: CART.z, bevel: 0.0009, anim: "mag" }),
  ],
};

/** How far apart the two darts fly (m, across their flight): where the wires end (client/systems/taser.ts). */
export const PROBE_GAP = 0.04;

/** One dart at y: its plastic tail, its brass body, its barbed needle. */
function dart(y: number): PartDef[] {
  return [
    tube(-0.017, -0.009, { mat: YELLOW, r: 0.0036, r1: 0.0027, y, solid: true, bevel: 0.001 }),
    tube(-0.009, 0.006, { mat: "brass", r: 0.0026, y, solid: true, bevel: 0.0008 }),
    tube(0.006, 0.016, { mat: "steel", r: 0.0012, r1: 0.0004, y, solid: true, bevel: 0.0003 }),
  ];
}

/** The probes in flight (x along it), side by side PROBE_GAP apart; lying spent where their wire dropped them. */
export const TASER_PROBES_MODEL: ModelDef = {
  id: "taser-probes",
  rest: { roll: 0 },
  parts: [...dart(-PROBE_GAP / 2), ...dart(PROBE_GAP / 2)],
};

export const TASER_MODELS: readonly ModelDef[] = [TASER_MODEL, TASER_PROBES_MODEL];
