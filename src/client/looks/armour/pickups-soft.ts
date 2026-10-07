/**
 * The cloth armours as they lie on the floor (pickups.ts; the words: pickup-kit.ts) — each a well-made thing set down
 * as a soldier would leave it, nobody's (no side's colour), its own jute and its lamps dark:
 *
 *  - the light vest folded in two, its shoulders past the neck, a pouch and a smaller one on its front, its side
 *    straps out with their buckles;
 *  - the plate carrier, its plate half drawn out of the front bag (grey ceramic, the shooter's cut), its magazine
 *    pouches, its admin pouch and blank patch, its shoulder straps over to the back bag, its cummerbund's flaps;
 *  - the stealth suit folded in three, its hex weave's sheen over it, its hood and dark visor on top, the gloves;
 *  - the ghillie a bundle of jute, its strips draped over it down to the floor and spread on it;
 *  - the bomb suit's jacket folded, quilted, its collar's opening dark; its helmet beside it on its rim, the face
 *    shield toward the eye; its gloves;
 *  - the thorns vest folded, its studs, its boss and its spiked shoulder caps on top;
 *  - the blast vest laid open: two rows of taped blocks, their wiring, the detonator, the trigger on its cord.
 */
import { box, disc, P, tube } from "../model-parts";
import type { MaterialId, ModelDef, PartDef } from "../model-types";
import { eodHelmet } from "./eod";
import { norm, ribbon, type V } from "./ghillie";
import { seg, shell, spike } from "./kit";
import { buckle, cord, molle, moved, panel, pickup, topPouch } from "./pickup-kit";

const VEST_LIGHT = pickup("armour-pickup-vest-light", [
  // The back panel, its shoulders running on past the neck (the gap between them), their tabs' hook-and-loop.
  ...panel(-0.22, 0.14, 0.17, 0.02, 0.02, "cordura-ranger", { bind: "webbing-black", round: 0.07 }),
  ...[-1, 1].flatMap((s) => panel(0.1, 0.27, 0.048, 0.02, 0.02, "cordura-ranger", { bind: "webbing-black", y: s * 0.112, round: 0.04 })),
  ...[-1, 1].map((s) => box(0.215, 0.262, { mat: "webbing-black", w: 0.036, h: 0.002, y: s * 0.112, z: 0.0215, round: 0.012 })),
  // The front folded over it, a little askew: its webbing, a pouch and a smaller one.
  ...panel(-0.2, 0.09, 0.16, 0.046, 0.024, "cordura-ranger", { bind: "webbing-black", yaw: 0.04, round: 0.06 }),
  ...molle(-0.02, 0.07, 0.13, 0.046, 4, "webbing-black"),
  ...topPouch(-0.17, -0.06, -0.07, 0.04, 0.046, 0.034, "cordura-ranger"),
  ...topPouch(-0.16, -0.08, 0.075, 0.03, 0.046, 0.028, "cordura-ranger"),
  // The side straps out either side, their buckles.
  ...[-1, 1].flatMap((s) => [seg(P(-0.06, s * 0.165, 0.012), P(-0.03, s * 0.3, 0.004), { mat: "cordura-ranger", w: 0.03, h: 0.004, round: 0.01 }), buckle(P(-0.026, s * 0.318, 0.007), Math.PI / 2 + 0.2 * s)]),
]);

const PLATE_CARRIER = pickup("armour-pickup-plate-carrier", [
  // The back bag, flat; its plate half drawn out of the front bag's mouth (grey ceramic, the shooter's cut at its top
  // corners), tipping down to the floor past the bag.
  ...panel(-0.23, 0.19, 0.15, 0.03, 0.03, "cordura-coyote", { bind: "webbing-coyote" }),
  ...panel(0.0, 0.33, 0.128, 0.058, 0.024, "plate-grey", { bind: "plate-black", w1: 0.088, round: 0.035, pitch: -0.1 }),
  // The front bag over it: three magazine pouches, the admin pouch and its blank patch, webbing.
  ...panel(-0.21, 0.13, 0.148, 0.095, 0.036, "cordura-coyote", { bind: "webbing-coyote", yaw: -0.03 }),
  ...[-0.088, 0, 0.088].flatMap((y) => topPouch(-0.19, -0.07, y, 0.036, 0.095, 0.042, "cordura-coyote")),
  ...topPouch(-0.05, 0.06, 0, 0.11, 0.095, 0.018, "cordura-coyote", "webbing-coyote"),
  box(-0.03, 0.03, { mat: "velcro-coyote", w: 0.05, h: 0.0015, z: 0.1195, round: 0.006 }),
  ...molle(0.07, 0.12, 0.13, 0.095, 2, "webbing-coyote"),
  // Its shoulder straps over to the back bag and their buckles; its cummerbund's flaps out the sides; the drag handle.
  ...[-1, 1].flatMap((s) => [
    ...cord([P(0.11, s * 0.1, 0.1), P(0.2, s * 0.11, 0.07), P(0.235, s * 0.1, 0.035)], "cordura-coyote", 0.028, 0.009),
    buckle(P(0.165, s * 0.106, 0.096), 0.3 * s),
    box(-0.13, 0.0, { mat: "cordura-coyote", w: 0.05, h: 0.006, y: s * 0.2, z: 0.012, round: 0.02, bevel: 0.004, detail: "ribs", n: 5 }),
  ]),
  seg(P(0.21, -0.045, 0.04), P(0.21, 0.045, 0.04), { mat: "rubber", w: 0.012, h: 0.01, round: 0.01 }),
], 0.3);

const STEALTH = pickup("armour-pickup-stealth", [
  // Folded in three, each fold a little askew, soft-cornered, its rolled edges at the sides; a sleeve folded back
  // across the top; the yoke's graphite piping.
  ...panel(-0.18, 0.18, 0.135, 0.022, 0.022, "stealth-weave", { round: 0.055 }),
  ...panel(-0.172, 0.17, 0.13, 0.044, 0.022, "stealth-weave", { round: 0.055, yaw: 0.03 }),
  ...panel(-0.165, 0.165, 0.126, 0.066, 0.022, "stealth-weave", { round: 0.055, yaw: -0.025 }),
  ...[-1, 1].map((s) => tube(-0.15, 0.15, { mat: "stealth-weave", r: 0.02, solid: true, y: s * 0.122, z: 0.046, caps: "round" })),
  { ...tube(-0.13, 0.13, { mat: "stealth-weave", r: 0.022, r1: 0.018, solid: true, caps: "round", turn: { yaw: 1.35 } }), at: P(-0.1, 0.0, 0.085) },
  ...[-1, 1].map((s) => seg(P(-0.02, s * 0.06, 0.0665), P(0.16, s * 0.065, 0.0665), { mat: "stealth-shell", w: 0.0035, h: 0.0012 })),
  // The hood on top, its visor's dark mirror; the gloves by it; the suit's spine unit by the fold.
  shell(P(0.07, 0, 0.09), P(0.095, 0.085, 0.03), "stealth-weave"),
  shell(P(0.125, 0, 0.104), P(0.045, 0.07, 0.018), "stealth-visor", { pitch: 0.3 }),
  ...[-1, 1].map((s) => shell(P(-0.015, s * 0.092, 0.1), P(0.06, 0.03, 0.01), "stealth-shell", { yaw: s * 0.5 })),
  box(-0.07, 0.07, { mat: "stealth-shell", w: 0.03, h: 0.016, y: -0.18, z: 0.016, round: 0.012, bevel: 0.005 }),
]);

/**
 * The ghillie lying: rolled into a bundle — a loaf of netting in lumps, its strips draped across it, each from the top
 * down one side and spilling onto the floor by it, every which way; a dry leaf caught here and there.
 */
function bundle(): PartDef[] {
  const tones: readonly MaterialId[] = ["burlap", "burlap-pale", "burlap-olive", "burlap-torn", "burlap", "burlap-leaf", "burlap-olive", "burlap-pale"];
  const c = P(0, 0, 0.05);
  const r = P(0.25, 0.13, 0.05);
  const parts: PartDef[] = [shell(c, r, "burlap-olive"), shell(P(0.08, 0.02, 0.07), P(0.14, 0.09, 0.04), "burlap-torn"), shell(P(-0.1, -0.02, 0.068), P(0.13, 0.09, 0.04), "burlap")];
  const n = 28;
  for (let i = 0; i < n; i++) {
    const h = (k: number): number => {
      const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
      return v - Math.floor(v);
    };
    // Along the loaf, and down one side or the other (the sides in turn, a few across its ends).
    const x = (((i + 0.5) / n) * 2 - 1) * r.x * 0.9 + (h(1) - 0.5) * 0.04;
    const end = Math.abs(x) > r.x * 0.75 && h(2) < 0.5;
    const side = i % 2 === 0 ? 1 : -1;
    const tone = tones[Math.floor(h(3) * tones.length)]!;
    const w = 0.02 + 0.016 * h(4);
    const top: V = [x * 0.85, (h(5) - 0.5) * 0.08, c.z + r.z + 0.02];
    const a = end ? (x > 0 ? 0 : Math.PI) + (h(6) - 0.5) * 0.8 : (side * Math.PI) / 2 + (h(6) - 0.5) * 0.9;
    const reach = (end ? r.x - Math.abs(x) * 0.85 : r.y) + 0.02;
    const foot: V = [top[0] + Math.cos(a) * reach, top[1] + Math.sin(a) * reach, 0.016];
    const spill = 0.04 + 0.1 * h(7);
    const b = a + (h(8) - 0.5) * 1.2;
    const tip: V = [foot[0] + Math.cos(b) * spill, foot[1] + Math.sin(b) * spill, 0.003];
    parts.push(ribbon(P(top[0], top[1], top[2]), P(foot[0], foot[1], foot[2]), norm([Math.cos(a), Math.sin(a), 1.4]), w, w * 0.92, tone), ribbon(P(foot[0], foot[1], foot[2]), P(tip[0], tip[1], tip[2]), [0, 0, 1], w * 0.92, w * 0.6, tone));
  }
  return parts;
}

const GHILLIE = pickup("armour-pickup-ghillie", bundle(), 0.32);

const EOD = pickup("armour-pickup-eod", [
  // The jacket folded, quilted in channels; its blast collar at the end, the opening in it dark; its cooling hose.
  ...panel(-0.24, 0.12, 0.17, 0.05, 0.05, "quilt-olive", { round: 0.07, detail: "ribs", n: 7 }),
  ...panel(-0.22, 0.04, 0.16, 0.1, 0.05, "quilt-olive", { round: 0.065, yaw: 0.05, detail: "ribs", n: 5 }),
  disc(P(0.14, 0, 0.05), { mat: "quilt-olive", r: 0.12, h: 0.04, bevel: 0.03, detail: "ribs", n: 4 }),
  disc(P(0.14, 0, 0.0905), { mat: "cordura-black", r: 0.058, h: 0, bevel: 0.01 }),
  ...cord([P(-0.18, -0.12, 0.105), P(-0.26, -0.17, 0.06), P(-0.3, -0.1, 0.02), P(-0.29, 0.0, 0.012)], "rubber", 0.012),
  // Its gloves on the fold, thick.
  ...[-1, 1].map((s) => shell(P(-0.1, s * 0.06, 0.122), P(0.075, 0.045, 0.024), "quilt-olive", { yaw: s * 0.25 }, "ribs", 3)),
  // Its helmet beside it on its rim, the face shield turned out toward the eye.
  ...moved(eodHelmet(), 0.02, 0.36, 0.147, 1.2),
], 0.34);

const THORNS = pickup("armour-pickup-thorns", [
  // The vest folded: wolf-grey cordura under black leather, steel studs in rows along the fold, the boss and its spike.
  ...panel(-0.21, 0.17, 0.165, 0.022, 0.022, "cordura-wolf", { bind: "leather-black", round: 0.06 }),
  ...panel(-0.19, 0.1, 0.155, 0.05, 0.026, "leather-black", { bind: "cordura-wolf", yaw: -0.04, round: 0.055 }),
  ...[-0.16, -0.1, -0.04, 0.02, 0.07].flatMap((x) => [-1, 1].map((s) => shell(P(x, s * 0.133, 0.052), P(0.01, 0.01, 0.007), "armour-steel"))),
  disc(P(-0.06, 0, 0.051), { mat: "armour-steel", r: 0.038, h: 0.004, bevel: 0.003 }),
  ...[0.4, 2.5, 4.6].map((a) => spike(P(-0.06 + Math.cos(a) * 0.02, Math.sin(a) * 0.02, 0.056), P(Math.cos(a), Math.sin(a), 0.6), 0.06, 0.012, "armour-steel")),
  // Its shoulder caps unbuckled on top, bristling outward (from overhead, a crown of thorns round each).
  ...[-1, 1].flatMap((s) => [
    shell(P(0.15, s * 0.12, 0.05), P(0.075, 0.065, 0.035), "leather-black"),
    ...[0, 1.05, 2.1, 3.15, 4.2, 5.25].map((a) => spike(P(0.15 + Math.cos(a) * 0.05, s * 0.12 + Math.sin(a) * 0.043, 0.06), P(Math.cos(a), Math.sin(a), 0.45), 0.08, 0.013, "armour-steel")),
  ]),
]);

const BLAST = pickup("armour-pickup-blast", [
  // The vest laid open, its straps out past the neck.
  ...panel(-0.22, 0.17, 0.17, 0.02, 0.02, "cordura-olive", { bind: "webbing-black", round: 0.06 }),
  ...[-1, 1].map((s) => seg(P(0.15, s * 0.11, 0.015), P(0.28, s * 0.12, 0.008), { mat: "cordura-olive", w: 0.026, h: 0.006, round: 0.01 })),
  // Two rows of four charges, each in a turn of tape.
  ...[-0.1, 0.03].flatMap((x) =>
    [-0.12, -0.04, 0.04, 0.12].flatMap((y) => [
      box(x - 0.055, x + 0.055, { mat: "charge-putty", w: 0.034, h: 0.02, y, z: 0.04, round: 0.006, bevel: 0.005 }),
      box(x - 0.012, x + 0.012, { mat: "tape-grey", w: 0.037, h: 0.022, y, z: 0.04, round: 0.004, bevel: 0.002 }),
    ]),
  ),
  // The wiring: red along the top row, yellow along the bottom, blue to the detonator; the detonator, its lamp dark.
  ...cord([P(0.068, -0.15, 0.064), P(0.072, -0.04, 0.066), P(0.066, 0.06, 0.064), P(0.07, 0.15, 0.06)], "wire-red", 0.0055),
  ...cord([P(-0.062, -0.15, 0.064), P(-0.058, 0, 0.066), P(-0.064, 0.15, 0.062)], "wire-yellow", 0.0055),
  box(0.1, 0.16, { mat: "polymer", w: 0.03, h: 0.018, y: -0.17, z: 0.038, round: 0.008, bevel: 0.004 }),
  disc(P(0.13, -0.17, 0.0565), { mat: "wire-red", r: 0.007, h: 0.002 }),
  ...cord([P(0.11, -0.15, 0.05), P(0.04, -0.12, 0.064), P(-0.03, -0.13, 0.064)], "wire-blue", 0.0055),
  // The trigger on its cord, lying where it fell.
  ...cord([P(0.16, -0.19, 0.03), P(0.24, -0.23, 0.01), P(0.3, -0.17, 0.006), P(0.28, -0.09, 0.006), P(0.33, -0.05, 0.006), P(0.37, -0.09, 0.008)], "black", 0.004),
  { ...tube(-0.03, 0.03, { mat: "polymer", r: 0.017, solid: true, bevel: 0.005, turn: { yaw: -0.4 } }), at: P(0.4, -0.1, 0.017) },
  disc(P(0.425, -0.111, 0.035), { mat: "wire-red", r: 0.01, h: 0.003 }),
], 0.32);

export const SOFT_PICKUPS: readonly ModelDef[] = [VEST_LIGHT, PLATE_CARRIER, STEALTH, GHILLIE, EOD, THORNS, BLAST];
