/**
 * The cloth armours as they lie on the floor (pickups.ts; the words: pickup-kit.ts) — each a well-made thing set down
 * as a soldier would leave it, nobody's (no side's colour), its own jute and its lamps dark:
 *
 *  - the light vest folded in two, its shoulders past the neck, a pouch and a smaller one on its front, its side
 *    straps out with their buckles;
 *  - the plate carrier, its plate half drawn out of the front bag (grey ceramic, the shooter's cut), its magazine
 *    pouches, its admin pouch and blank patch, its shoulder straps over to the back bag, its cummerbund's flaps;
 *  - the stealth suit folded in three, its hex weave's sheen over it, its hood and dark visor on top, the gloves;
 *  - the ghillie folded in a soft mound, broad sheets of its jute slumped over it, a couple of strips trailing off;
 *  - the bomb suit's jacket folded, quilted, its collar's opening dark; its helmet beside it on its rim, the face
 *    shield toward the eye; its gloves;
 *  - the thorns vest folded, its studs, its boss and its spiked shoulder caps on top;
 *  - the blast vest laid open: two rows of taped blocks, their wiring, the detonator, the trigger on its cord.
 */
import { box, disc, P, tube } from "../model-parts";
import type { MaterialId, ModelDef, PartDef } from "../model-types";
import { eodHelmet } from "./eod";
import { ribbon } from "./ghillie";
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
 * The ghillie lying: folded in a soft mound — its netting rolled on the folded underlayer, a few broad sheets of jute
 * slumped over it from its top down each side and over each end to the floor (overlapping, each creased where it
 * leaves the top), one along its crown, a couple of strips trailing off the edge, a dry leaf caught in it.
 */
function bundle(): PartDef[] {
  /** A sheet's edge: square, its corners just softened, a thin hem (a strip's ends are rounded off). */
  const SHEET = { round: 0.012, bevel: 0.002 } as const;
  const h = (i: number, k: number): number => {
    const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const parts: PartDef[] = [shell(P(0, 0, 0.025), P(0.27, 0.17, 0.025), "burlap-torn"), shell(P(0, 0, 0.06), P(0.22, 0.13, 0.06), "burlap-olive")];
  // The sheets down its sides, in turn either side, overlapping: from its top, creased at its shoulder, slumped to the floor.
  const sides: readonly (readonly [number, number, MaterialId])[] = [
    [-0.1, -1, "burlap"],
    [-0.15, 1, "burlap-olive"],
    [0.0, -1, "burlap-pale"],
    [-0.05, 1, "burlap"],
    [0.1, -1, "burlap-olive"],
    [0.05, 1, "burlap-pale"],
    [0.15, 1, "burlap"],
  ];
  sides.forEach(([x, s, mat], i) => {
    const w = 0.055 + 0.015 * h(i, 1);
    const top = P(x + (h(i, 2) - 0.5) * 0.02, s * 0.02, 0.14);
    const shoulder = P(x + (h(i, 3) - 0.5) * 0.04, s * (0.11 + 0.02 * h(i, 4)), 0.095);
    const foot = P(shoulder.x + (h(i, 5) - 0.5) * 0.06, s * (0.18 + 0.06 * h(i, 6)), 0.008);
    parts.push(ribbon(top, shoulder, [0, s * 0.5, 1], w, w * 0.96, mat, SHEET), ribbon(shoulder, foot, [0, s, 0.6], w * 0.96, w * 0.88, mat, SHEET));
  });
  // Over each end, and one along its crown.
  for (const s of [-1, 1]) {
    const w = 0.06;
    parts.push(ribbon(P(s * 0.12, 0, 0.14), P(s * 0.22, s * 0.01, 0.08), [s * 0.5, 0, 1], w, w * 0.95, s > 0 ? "burlap-pale" : "burlap", SHEET), ribbon(P(s * 0.22, s * 0.01, 0.08), P(s * 0.29, s * 0.03, 0.008), [s, 0, 0.6], w * 0.95, w * 0.85, s > 0 ? "burlap-pale" : "burlap", SHEET));
  }
  parts.push(ribbon(P(-0.15, -0.005, 0.143), P(0.15, 0.01, 0.143), [0, 0, 1], 0.045, 0.04, "burlap-olive", SHEET));
  // A couple of strips trailing off its edge onto the floor.
  const trails: readonly (readonly [number, number])[] = [
    [0.12, 1],
    [-0.08, -1],
    [0.2, -1],
  ];
  trails.forEach(([x, s], i) => {
    const from = P(x, s * 0.2, 0.008);
    const mid = P(x + 0.05 + 0.03 * h(i, 7), s * (0.29 + 0.03 * h(i, 8)), 0.004);
    const end = P(mid.x + 0.07 + 0.04 * h(i, 9), s * (0.34 + 0.05 * h(i, 10)), 0.003);
    parts.push(ribbon(from, mid, [0, 0, 1], 0.017, 0.014, "burlap-torn"), ribbon(mid, end, [0, 0, 1], 0.014, 0.008, "burlap-torn"));
  });
  parts.push(shell(P(0.06, -0.05, 0.146), P(0.03, 0.019, 0.004), "burlap-leaf", { yaw: 0.7 }), shell(P(-0.19, 0.14, 0.05), P(0.026, 0.016, 0.004), "burlap-leaf", { yaw: -0.4, roll: 0.5 }));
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
  // The wiring: red along the top row, yellow along the bottom; the detonator, its lamp dark.
  ...cord([P(0.068, -0.15, 0.064), P(0.072, -0.04, 0.066), P(0.066, 0.06, 0.064), P(0.07, 0.15, 0.06)], "wire-red", 0.0055),
  ...cord([P(-0.062, -0.15, 0.064), P(-0.058, 0, 0.066), P(-0.064, 0.15, 0.062)], "wire-yellow", 0.0055),
  box(0.1, 0.16, { mat: "polymer", w: 0.03, h: 0.018, y: -0.17, z: 0.038, round: 0.008, bevel: 0.004 }),
  disc(P(0.13, -0.17, 0.0565), { mat: "wire-red", r: 0.007, h: 0.002 }),
  // The trigger on its cord, lying where it fell.
  ...cord([P(0.16, -0.19, 0.03), P(0.25, -0.23, 0.008), P(0.3, -0.12, 0.006), P(0.37, -0.09, 0.008)], "black", 0.004),
  { ...tube(-0.03, 0.03, { mat: "polymer", r: 0.017, solid: true, bevel: 0.005, turn: { yaw: -0.4 } }), at: P(0.4, -0.1, 0.017) },
  disc(P(0.425, -0.111, 0.035), { mat: "wire-red", r: 0.01, h: 0.003 }),
], 0.32);

export const SOFT_PICKUPS: readonly ModelDef[] = [VEST_LIGHT, PLATE_CARRIER, STEALTH, GHILLIE, EOD, THORNS, BLAST];
