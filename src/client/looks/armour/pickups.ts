/**
 * Each armour as it lies on the floor (dropped, or where the world puts one: client/renderers/pickup.ts draws it at
 * the soldiers' scale, on its lowest point): folded, or set down as a soldier would leave it — the light vest folded
 * with its radio on top, the carrier on its back plate with its pouches up, the heavy breastplate with its collar and
 * a pauldron on it, the juggernaut's helmet on its plates, the stealth suit folded under its visor, the ghillie a heap
 * of strips, the bomb suit's helmet beside its collar, the riot helmet and a shin guard, the thorns vest bristling, the
 * exo's spine and pack, the blast vest with its charges and its trigger. Lying, a piece is nobody's: no side's colour,
 * and the ghillie's strips in their own jute. They take a weapon's cool rim at night, as everything dropped does.
 *
 * Frame: x along its length, z up from the floor (m).
 */
import type { WeaponGeometry } from "../../rig/holds";
import { box, disc, P } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { seg, shell, spike } from "./kit";

/** A thing never held (worn in its slot): its anchors only say where its middle is. */
function lying(back: number, front: number, top: number): WeaponGeometry {
  return { butt: back, muzzle: front, bore: 0, support: null, port: P(0, 0, top), magWell: P(0, 0, 0), handle: P(0, 0, top), travel: 0, kick: 0 };
}

const pickup = (id: string, parts: PartDef[], length = 0.25): ModelDef => ({ id, anchors: lying(-length, length, 0.08), rest: { roll: 0 }, parts });

/** A vest folded over on itself: its back panel, its front folded on top, the neck cut showing the lining. */
function folded(mat: string, lining = "webbing-black"): PartDef[] {
  return [
    box(-0.21, 0.21, { mat, w: 0.17, h: 0.022, z: 0.022, round: 0.06, bevel: 0.014 }),
    box(-0.19, 0.13, { mat, w: 0.16, h: 0.018, z: 0.058, round: 0.05, bevel: 0.012, turn: { yaw: 0.06 } }),
    box(0.02, 0.1, { mat: lining, w: 0.05, h: 0.004, z: 0.077, round: 0.03 }),
  ];
}

const VEST_LIGHT = pickup("armour-pickup-vest-light", [
  ...folded("cordura-ranger"),
  seg(P(0.12, -0.11, 0.06), P(0.27, -0.17, 0.02), { mat: "cordura-ranger", w: 0.024, h: 0.007, round: 0.01 }),
  seg(P(0.12, 0.11, 0.06), P(0.26, 0.19, 0.02), { mat: "cordura-ranger", w: 0.024, h: 0.007, round: 0.01 }),
  box(-0.14, -0.04, { mat: "cordura-ranger", w: 0.032, h: 0.026, y: -0.07, z: 0.1, round: 0.012, bevel: 0.006 }),
  box(-0.13, -0.05, { mat: "polymer", w: 0.022, h: 0.008, y: -0.07, z: 0.128, round: 0.006 }),
  seg(P(-0.05, -0.07, 0.115), P(0.22, -0.01, 0.083), { mat: "black", w: 0.005, h: 0.005, round: 0.004 }),
  box(-0.06, 0.06, { mat: "webbing-black", w: 0.172, h: 0.012, z: 0.03, round: 0.02 }),
]);

const PLATE_CARRIER = pickup("armour-pickup-plate-carrier", [
  box(-0.2, 0.18, { mat: "cordura-coyote", w: 0.155, h: 0.035, z: 0.035, round: 0.045, bevel: 0.014 }),
  box(-0.18, 0.18, { mat: "cordura-coyote", w: 0.15, h: 0.035, z: 0.1, round: 0.045, bevel: 0.014, turn: { yaw: 0.05 } }),
  ...[-0.078, 0, 0.078].flatMap((y) => [
    box(-0.04, 0.11, { mat: "cordura-coyote", w: 0.034, h: 0.03, y, z: 0.165, round: 0.012, bevel: 0.006 }),
    box(0.07, 0.115, { mat: "webbing-coyote", w: 0.036, h: 0.034, y, z: 0.168, round: 0.012, bevel: 0.004 }),
  ]),
  seg(P(0.18, -0.1, 0.1), P(0.25, -0.1, 0.06), { mat: "webbing-coyote", w: 0.03, h: 0.01, round: 0.012 }),
  seg(P(0.18, 0.1, 0.1), P(0.25, 0.1, 0.06), { mat: "webbing-coyote", w: 0.03, h: 0.01, round: 0.012 }),
  seg(P(-0.21, -0.045, 0.06), P(-0.21, 0.045, 0.06), { mat: "rubber", w: 0.013, h: 0.011, round: 0.01 }),
]);

const HEAVY = pickup("armour-pickup-heavy", [
  shell(P(0.0, 0, 0.035), P(0.2, 0.24, 0.07), "plate-grey"),
  shell(P(0.0, 0, 0.022), P(0.205, 0.245, 0.05), "armour-steel"),
  disc(P(0.24, 0.02, 0.03), { mat: "cordura-wolf", r: 0.12, h: 0.03, bevel: 0.016, detail: "ribs", n: 5 }),
  disc(P(0.24, 0.02, 0.062), { mat: "armour-steel", r: 0.095, h: 0.004 }),
  shell(P(-0.08, 0.1, 0.105), P(0.115, 0.1, 0.055), "plate-grey"),
  shell(P(-0.05, 0.16, 0.08), P(0.1, 0.07, 0.035), "plate-grey", { roll: 0.4 }),
], 0.3);

const JUGGERNAUT = pickup("armour-pickup-juggernaut", [
  box(-0.22, 0.22, { mat: "plate-black", w: 0.19, h: 0.04, z: 0.04, round: 0.05, bevel: 0.016 }),
  box(-0.22, 0.22, { mat: "armour-steel", w: 0.17, h: 0.006, z: 0.083, round: 0.04 }),
  shell(P(0.12, -0.16, 0.1), P(0.15, 0.13, 0.06), "plate-black"),
  shell(P(-0.04, 0.05, 0.19), P(0.17, 0.16, 0.13), "plate-black"),
  box(0.06, 0.2, { mat: "plate-black", w: 0.12, w1: 0.1, h: 0.085, z: 0.15, y: 0.05, round: 0.045, bevel: 0.016 }),
  box(0.195, 0.207, { mat: "stealth-visor", w: 0.075, h: 0.01, y: 0.05, z: 0.19, round: 0.006 }),
  seg(P(0.1, 0.05, 0.315), P(-0.15, 0.05, 0.31), { mat: "armour-steel", w: 0.018, h: 0.03, round: 0.014 }),
], 0.3);

const STEALTH = pickup("armour-pickup-stealth", [
  ...folded("cordura-black", "stealth-shell"),
  shell(P(-0.04, 0.0, 0.085), P(0.05, 0.088, 0.024), "stealth-shell"),
  shell(P(-0.036, 0.0, 0.092), P(0.044, 0.084, 0.018), "stealth-visor"),
  seg(P(0.04, -0.1, 0.082), P(0.2, -0.12, 0.078), { mat: "stealth-shell", w: 0.018, h: 0.01, round: 0.01 }),
]);

/** The ghillie: a heap of jute — its netting, and strips lying every way off it. */
const GHILLIE = pickup("armour-pickup-ghillie", (() => {
  const parts: PartDef[] = [shell(P(0, 0, 0.05), P(0.24, 0.2, 0.075), "burlap-olive"), shell(P(0.06, 0.04, 0.09), P(0.13, 0.11, 0.05), "burlap")];
  const tones = ["burlap", "burlap-pale", "burlap-olive", "burlap-torn"];
  for (let i = 0; i < 26; i++) {
    const a = i * 2.39996;
    const r0 = 0.06 + 0.12 * ((i * 37) % 10) / 10;
    const r1 = r0 + 0.12 + 0.08 * ((i * 53) % 10) / 10;
    parts.push(seg(P(Math.cos(a) * r0, Math.sin(a) * r0 * 0.85, 0.1 - r0 * 0.25), P(Math.cos(a) * r1, Math.sin(a) * r1 * 0.85, 0.012), { mat: tones[i % tones.length]!, w: 0.014, w1: 0.008, h: 0.004, round: 0.005, roll: (i % 3) * 0.3 }));
  }
  return parts;
})(), 0.32);

const EOD = pickup("armour-pickup-eod", [
  disc(P(0.18, 0.05, 0.05), { mat: "quilt-olive", r: 0.18, h: 0.05, bevel: 0.035, detail: "ribs", n: 4 }),
  shell(P(-0.1, -0.02, 0.17), P(0.175, 0.168, 0.168), "shell-olive"),
  shell(P(-0.02, -0.02, 0.15), P(0.115, 0.15, 0.135), "shell-olive"),
  shell(P(0.0, -0.02, 0.15), P(0.1, 0.142, 0.128), "visor-thick"),
  box(-0.3, -0.26, { mat: "polymer", w: 0.06, h: 0.045, y: -0.02, z: 0.2, round: 0.02 }),
], 0.32);

const RIOT = pickup("armour-pickup-riot", [
  shell(P(-0.05, 0, 0.13), P(0.15, 0.14, 0.13), "shell-black"),
  shell(P(-0.05, 0, 0.1), P(0.154, 0.144, 0.08), "rubber"),
  shell(P(0.04, 0, 0.2), P(0.115, 0.152, 0.06), "visor-smoke", { pitch: -0.38 }),
  shell(P(0.2, -0.12, 0.05), P(0.19, 0.07, 0.05), "shell-black", { yaw: 0.3 }),
  shell(P(0.06, -0.17, 0.06), P(0.07, 0.075, 0.055), "shell-black"),
], 0.3);

const THORNS = pickup("armour-pickup-thorns", [
  ...folded("leather-black", "cordura-wolf"),
  ...[-0.12, 0.12].flatMap((y) => [
    shell(P(-0.08, y, 0.09), P(0.09, 0.08, 0.04), "leather-black"),
    spike(P(-0.08, y, 0.12), P(0, y * 2, 1), 0.12, 0.018),
    spike(P(-0.02, y, 0.11), P(0.6, y * 2, 1), 0.1, 0.016),
    spike(P(-0.14, y, 0.11), P(-0.6, y * 2, 1), 0.1, 0.016),
  ]),
  ...[-0.05, 0.05].map((y) => spike(P(0.08, y, 0.08), P(0.4, y, 1), 0.09, 0.015)),
]);

const EXO = pickup("armour-pickup-exo", [
  seg(P(-0.3, 0, 0.03), P(0.25, 0, 0.03), { mat: "exo-chrome", w: 0.009, h: 0.009, round: 0.008 }),
  ...[-0.22, -0.1, 0.02, 0.14].map((x) => box(x - 0.025, x + 0.025, { mat: "exo-alloy", w: 0.04, h: 0.025, z: 0.03, round: 0.01, bevel: 0.005 })),
  box(-0.06, 0.06, { mat: "exo-carbon", w: 0.1, h: 0.055, z: 0.11, round: 0.025, bevel: 0.01 }),
  box(-0.05, 0.05, { mat: "exo-orange", w: 0.085, h: 0.008, z: 0.168, round: 0.02 }),
  disc(P(0.03, 0.06, 0.177), { mat: "lamp-green", r: 0.008, h: 0.002 }),
  seg(P(-0.25, 0.16, 0.02), P(0.2, 0.2, 0.02), { mat: "exo-alloy", w: 0.016, h: 0.008, round: 0.008 }),
  seg(P(-0.25, -0.16, 0.02), P(0.2, -0.2, 0.02), { mat: "exo-alloy", w: 0.016, h: 0.008, round: 0.008 }),
  ...[-0.17, 0.17].map((y) => disc(P(-0.02, y * 1.06, 0.03), { mat: "exo-orange", r: 0.03, h: 0.012 })),
], 0.32);

const BLAST = pickup("armour-pickup-blast", [
  ...folded("cordura-olive"),
  ...[-0.11, -0.037, 0.037, 0.11].flatMap((y) => [
    box(-0.06, 0.07, { mat: "charge-putty", w: 0.033, h: 0.03, y, z: 0.105, round: 0.006, bevel: 0.005 }),
    box(-0.03, -0.012, { mat: "tape-grey", w: 0.035, h: 0.032, y, z: 0.106, round: 0.004 }),
    box(0.03, 0.048, { mat: "tape-grey", w: 0.035, h: 0.032, y, z: 0.106, round: 0.004 }),
  ]),
  seg(P(0.075, -0.13, 0.12), P(0.075, 0.12, 0.13), { mat: "wire-red", w: 0.0045, h: 0.0045 }),
  seg(P(-0.065, -0.12, 0.11), P(-0.065, 0.13, 0.12), { mat: "wire-yellow", w: 0.0045, h: 0.0045 }),
  box(-0.17, -0.11, { mat: "polymer", w: 0.032, h: 0.03, y: -0.08, z: 0.1, round: 0.008 }),
  seg(P(0.16, 0.12, 0.08), P(0.28, 0.2, 0.025), { mat: "black", w: 0.004, h: 0.004 }),
  seg(P(0.27, 0.19, 0.022), P(0.33, 0.24, 0.022), { mat: "polymer", w: 0.018, h: 0.017, round: 0.016 }),
  disc(P(0.34, 0.25, 0.03), { mat: "wire-red", r: 0.01, h: 0.004 }),
], 0.32);

export const PICKUP_MODELS: readonly ModelDef[] = [VEST_LIGHT, PLATE_CARRIER, HEAVY, JUGGERNAUT, STEALTH, GHILLIE, EOD, RIOT, THORNS, EXO, BLAST];
