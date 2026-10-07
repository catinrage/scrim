/**
 * The stealth suit: a close charcoal suit of fine hexagonal weave (suits.ts `suit-stealth`: the body's own cloth, its
 * smooth hood the face), and on it only what a suit like it needs — a dark mirrored visor across the eyes, a slim
 * graphite emitter down the spine with its fins, two thin plates over the shoulder blades. Its cloak (the look's
 * `stealth`): to an enemy a glassy trace of itself — about a fifth of it standing still, two fifths on the move, all
 * of it a while after it fires —, its edges catching the light, the air over it bending, a ripple as it moves or is
 * hit (render/glsl/entity-soldier-common.ts `gCloak`, client/systems/armour-fx.ts); to its own side solid, a sheen
 * running over its weave.
 */
import type { ModelDef } from "../model-types";
import { box } from "../model-parts";
import { P, seg, shell } from "./kit";
import type { ArmourLook } from "./types";

const VISOR: ModelDef = {
  id: "armour-stealth-visor",
  dressed: true,
  parts: [
    // The visor's band round the front of the hood, its rim, a sensor at the brow.
    shell(P(0.052, 0, 0.014), P(0.05, 0.088, 0.026), "stealth-shell"),
    shell(P(0.058, 0, 0.014), P(0.047, 0.085, 0.019), "stealth-visor"),
    shell(P(0.075, 0, 0.065), P(0.012, 0.014, 0.008), "stealth-shell"),
  ],
};

const SPINE: ModelDef = {
  id: "armour-stealth-spine",
  dressed: true,
  parts: [
    // The emitter down the spine: a slim graphite rib, its fins.
    seg(P(-0.188, 0, -0.2), P(-0.185, 0, 0.2), { mat: "stealth-shell", w: 0.02, h: 0.012, round: 0.012 }),
    { ...box(-0.13, 0.13, { mat: "stealth-shell", w: 0.03, h: 0.01, round: 0.008, detail: "ribs", n: 9, turn: { pitch: Math.PI / 2 } }), at: P(-0.2, 0, 0.02) },
    // Thin plates over the shoulder blades.
    shell(P(-0.13, 0.1, 0.13), P(0.06, 0.075, 0.03), "stealth-shell", { pitch: 0.5 }),
    shell(P(-0.13, -0.1, 0.13), P(0.06, 0.075, 0.03), "stealth-shell", { pitch: 0.5 }),
  ],
};

export const STEALTH_MODELS: readonly ModelDef[] = [VISOR, SPINE];

export const STEALTH_LOOK: ArmourLook = {
  id: "stealth-suit",
  suit: "suit-stealth",
  hood: true,
  pieces: [
    { model: "armour-stealth-spine", on: "chest" },
    { model: "armour-stealth-visor", on: "head" },
  ],
  stealth: { still: 0.2, moving: 0.4, rate: 7, bend: 0.045, lens: 0.42, ripple: { reach: 1.6, bend: 0.05, life: 0.55, every: 1.4 } },
};
