/**
 * The switches' models (the model atlas, P7b; sim/lamps/switch.ts): a box on a wall, in two states — its lamps on,
 * or off — built from the atlas's existing materials (it holds its 64: nothing new).
 *
 * The frame: origin where the switch hangs (a few centimetres off the wall's face, at its height), x out of the
 * wall, y along it, z up.
 *
 * - **Light switch**: a cream enamel box on a steel conduit, a steel toggle standing up (on) or down (off), and a
 *   pilot lamp that shows where it is in the dark: green while its lamps burn, red when they are off.
 * - **Fuse box**: a grey steel cabinet with a green door, a yellow hazard band round it, two conduits out of its
 *   top, a big throw lever on its side with a red knob — up, the power is on; down, cut — and its pilot lamp.
 *
 * Larger than life, like everything read from the camera's height (their looks' scale).
 */
import { ball, box, disc, P, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";

/** How far the toggle and the throw lever swing either side of level (rad). */
const TOGGLE = 0.7;
const THROW = 0.95;

function lightSwitch(on: boolean): ModelDef {
  const parts: PartDef[] = [
    // The conduit down from the roof, behind the box.
    disc(P(-0.015, 0, 0.46), { mat: "steel", r: 0.02, h: 0.34, bevel: 0.004 }),
    // The box, and the collar its toggle stands in.
    box(-0.04, 0.05, { mat: "paint-cream", w: 0.1, h: 0.14, bevel: 0.012, round: 0.012 }),
    box(0.05, 0.075, { mat: "gunmetal", w: 0.045, h: 0.06, z: -0.02, bevel: 0.006 }),
    // The toggle: up, on; down, off.
    tube(0.06, 0.17, { mat: "steel", r: 0.022, solid: true, caps: "round", z: -0.02, bevel: 0.004, turn: { pitch: on ? TOGGLE : -TOGGLE } }),
    // The pilot lamp over it.
    ball(P(0.052, 0, 0.095), { mat: on ? "glow-green" : "glow-red", r: 0.024 }),
  ];
  return { id: on ? "light-switch-on" : "light-switch-off", fixture: true, parts };
}

function fuseBox(on: boolean): ModelDef {
  const side = 0.3;
  const parts: PartDef[] = [
    // Two conduits out of its top.
    disc(P(0.0, -0.11, 0.6), { mat: "steel", r: 0.03, h: 0.26, bevel: 0.004 }),
    disc(P(0.0, 0.07, 0.6), { mat: "steel", r: 0.03, h: 0.26, bevel: 0.004 }),
    // The cabinet, its door, and the hazard band round both.
    box(-0.04, 0.09, { mat: "paint-grey", w: 0.25, h: 0.35, bevel: 0.012 }),
    box(0.09, 0.16, { mat: "paint-green", w: 0.21, h: 0.31, bevel: 0.01 }),
    box(-0.04, 0.166, { mat: "paint-yellow", w: 0.256, h: 0.035, z: 0.17, bevel: 0.004 }),
    // The door's handle.
    box(0.16, 0.2, { mat: "steel", w: 0.022, h: 0.07, y: 0.15, z: -0.04, bevel: 0.006 }),
    // The throw lever on its side, on its pivot: up, the power is on; down, cut. Its red knob.
    disc(P(0.03, side, 0.02), { mat: "gunmetal", r: 0.05, h: 0.04, bevel: 0.006 }),
    tube(-0.02, 0.26, { mat: "steel", r: 0.022, solid: true, caps: "round", y: side, z: 0.02 + (on ? 0.1 : -0.1), bevel: 0.004, turn: { pitch: on ? THROW : -THROW } }),
    ball(P(0.2, side, 0.02 + (on ? 0.2 : -0.2)), { mat: "paint-red", r: 0.045 }),
    // Its pilot lamp, on the door.
    ball(P(0.165, -0.12, 0.25), { mat: on ? "glow-green" : "glow-red", r: 0.03 }),
  ];
  return { id: on ? "fuse-box-on" : "fuse-box-off", fixture: true, parts };
}

export const SWITCH_MODELS: readonly ModelDef[] = [lightSwitch(true), lightSwitch(false), fuseBox(true), fuseBox(false)];
