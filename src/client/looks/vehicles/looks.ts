/**
 * The vehicles' looks (docs/tracks/vehicles.md; VEHICLE_LOOKS, by VEHICLES id: client/looks/vehicle-looks.ts): what
 * a vehicle is drawn with (its body and its wheels, life size), in what paint (a livery per team, or a civilian's
 * faded colour picked by the vehicle), how it rides (its springs), where its lamps and exhaust are, the dust and marks
 * its wheels leave, its mounts (the Humvee's M2: the emplacements' gun), its engine's and horn's voices, the camera
 * while it is driven, what the E hint calls getting in. Read by the vehicle renderer (client/renderers/vehicle.ts),
 * its effects (client/systems/vehicle-fx.ts), the audio's loops (audio/vehicle-loops.ts), the camera and the HUD.
 * APPEND ONLY.
 */
import type { WPoint } from "../../rig/holds";
import { MG_NEST_LOOK, type MountLook } from "../emplacements/looks";
import { QUAD_BARS, QUAD_GRIPS } from "./models-quad";
import type { IconDef, ModelId } from "../types";

type RGB = readonly [number, number, number];

/** An engine's voice (audio/vehicle-loops.ts): its firing rate from idle to the redline, its gears, its growl. */
export interface VehicleEngineVoice {
  /** Firing pulses a second at idle and at the redline (Hz: cylinders × rpm / 120). */
  readonly idle: number;
  readonly redline: number;
  /** Four-stroke cylinders; fixed exhaust resonances and intake band (Hz). */
  readonly cylinders: number;
  readonly exhaust: readonly [number, number];
  readonly intake: number;
  /** The speeds (m/s) it shifts up at: the new ratio lowers RPM on each shift. */
  readonly shifts: readonly number[];
  /** How dark its note is (a diesel's low grumble 0.35 .. a petrol's buzz 1), and its level at full revs. */
  readonly tone: number;
  readonly gain: number;
  // appended (the quad)
  /** A small engine's rasp: the extra share of mechanical clatter (0 or absent: none). */
  readonly rasp?: number;
}

/** A starter's whirr as its engine is switched on (audio/synth-vehicles.ts `starter`): its whine's pitch (Hz) and how long it cranks (s). */
export interface StarterVoice {
  readonly whine: number;
  readonly crank: number;
  readonly gain: number;
}

/**
 * A rider out in the open, astride its seat (a quad's: client/rides.ts, rig/ride.ts), in the vehicle's frame (m):
 * how high its pelvis sits, where its boots rest, its hands on the grips (or its own, a pillion's), how far it leans
 * forward over the bars and into a turn (rad a m/s² of the turn), how far its hips swivel on the saddle toward its
 * aim (rad either way).
 */
export interface RiderLook {
  readonly pelvis: number;
  readonly feet: readonly [WPoint, WPoint];
  readonly grips?: readonly [WPoint, WPoint];
  readonly hunch: number;
  readonly lean: number;
  readonly swivel: number;
}

/** A horn: its two notes (Hz) and its level. */
export interface HornVoice {
  readonly notes: readonly [number, number];
  readonly gain: number;
}

/** A lamp on a vehicle, and the light it throws (client/renderers/vehicle.ts): one light from each bulb. */
export interface LampLook {
  /**
   * "head": a headlamp — a shadowed spot light from its bulb ahead, lit at night while someone is aboard; "tail": a
   * tail lamp — a small red glow just behind its bulb, dim with the lights on, bright under the brakes.
   */
  readonly kind: "head" | "tail";
  /** Its bulb (its frame, m). */
  readonly at: WPoint;
  /** A headlamp's aim, turned in toward the vehicle's middle line (rad). */
  readonly toe?: number;
}

export interface VehicleLook {
  /** The vehicle it dresses (a VEHICLES id). */
  readonly id: string;
  /** Its body (rolled and pitched on its springs) and its wheels (level on the floor), life size. */
  readonly body: ModelId;
  /** A second single-page model of fittings that ride on the same springs. */
  readonly trim: ModelId;
  readonly wheels: ModelId;
  /** Its wheels' radius (m): how fast they turn for its speed. */
  readonly wheelRadius: number;
  /** Where its wheels touch the floor (its frame, x and y): dust, tyre marks, a skid's smoke. */
  readonly contacts: readonly WPoint[];
  /** Its paint by team look (TEAM_LOOKS id) — else a civilian's faded colour, picked by the vehicle's id. */
  readonly liveries: Readonly<Record<string, RGB>>;
  readonly civilian: readonly RGB[];
  /** How it rides: its body's bob (m) and how far it pitches and rolls (rad) for a m/s² of braking or turning. */
  readonly springs: { readonly bob: number; readonly pitch: number; readonly roll: number };
  /** Its headlamps' light (the cone's origin, its frame) and how far it reaches (m); its tail lamps (their red glow). */
  readonly headlight: { readonly at: WPoint; readonly reach: number };
  readonly tail: readonly WPoint[];
  /** Where its exhaust leaves (its frame) and which way (a unit direction in its frame). */
  readonly exhaust: { readonly at: WPoint; readonly dir: WPoint };
  /** Its mounts, by the definition's order (the Humvee's M2: the emplacements' gun, drawn `ahead` of its ring's centre). */
  readonly mounts: readonly MountLook[];
  /** Its sun shadow: capsules along it (its frame: from, to, radius), cast along the sun. */
  readonly shadow: readonly { readonly a: WPoint; readonly b: WPoint; readonly r: number }[];
  readonly engine: VehicleEngineVoice;
  readonly horn: HornVoice;
  /** The camera while driving it: its view's height (m) and how far it leads the way it goes (s of travel, capped m). */
  readonly view: { readonly height: number; readonly lead: number; readonly leadMax: number };
  /** What the E hint says ("Drive the pickup", "Get in the Humvee"). */
  readonly enter: string;
  /** How a round rings off its hull: 0 thin sheet metal (a pickup) .. 1 armour plate (a Humvee). */
  readonly plate: number;
  // appended (the playtest round: each bulb its own light)
  /**
   * Its lamps, each its own light: the headlamps' beams (reaching `headlight.reach`; `headlight.at` was the one
   * beam's origin before) and the tail lamps' glow (at `tail`'s bulbs).
   */
  readonly lamps: readonly LampLook[];
  // appended (the quad)
  /** Its riders astride their seats, by seat (null: one sits inside, hidden, or stands in a ring). Absent: none. */
  readonly riders?: readonly (RiderLook | null)[];
  /** Its handlebars' steering column (its frame): its model's "turret" parts turn about it with the steering. */
  readonly bars?: WPoint;
  /** It pops over bumps on loose ground: a jolt up to `height` m on its springs every `every` m or so at speed. */
  readonly bumps?: { readonly every: number; readonly height: number };
  /** A starter's whirr as its engine is switched on. */
  readonly starter?: StarterVoice;
  /** How much dust its wheels throw up, against a truck's (1 absent): its billows' size and how many (client/systems/vehicle-fx.ts). */
  readonly dust?: number;
}

const P = (x: number, y: number, z: number): WPoint => ({ x, y, z });

/** How far a headlamp's beam is turned in toward the middle line (rad): the pair's beams cross far down the road. */
const TOE = 0.035;

/** A pair of lamps of `kind`, either side of the middle line: bulbs at (x, ±y, z), a headlamp's toed in. */
const lampPair = (kind: LampLook["kind"], x: number, y: number, z: number): LampLook[] =>
  [-1, 1].map((side) => ({ kind, at: P(x, side * y, z), ...(kind === "head" ? { toe: TOE } : {}) }));

export const PICKUP_LOOK: VehicleLook = {
  id: "pickup",
  body: "pickup-body",
  trim: "pickup-trim",
  wheels: "pickup-wheels",
  wheelRadius: 0.38,
  contacts: [P(1.5, -0.8, 0), P(1.5, 0.8, 0), P(-1.6, -0.8, 0), P(-1.6, 0.8, 0)],
  // A raiders' technical in sun-faded khaki; the task force's in sand.
  liveries: { raiders: [0.42, 0.36, 0.25], taskforce: [0.5, 0.42, 0.29] },
  // Sun-bleached white, faded blue, a dull red, beige, a washed-out green, rust-brown.
  civilian: [
    [0.6, 0.6, 0.57],
    [0.17, 0.27, 0.38],
    [0.42, 0.1, 0.08],
    [0.55, 0.47, 0.34],
    [0.26, 0.33, 0.25],
    [0.4, 0.2, 0.1],
  ],
  springs: { bob: 0.035, pitch: 0.006, roll: 0.008 },
  headlight: { at: P(2.6, 0, 0.92), reach: 28 },
  tail: [P(-2.72, -0.86, 1.12), P(-2.72, 0.86, 1.12)],
  exhaust: { at: P(-2.72, 0.55, 0.4), dir: P(-1, 0.15, 0) },
  mounts: [],
  shadow: [
    { a: P(2.2, 0, 0.75), b: P(-2.3, 0, 0.75), r: 0.62 },
    { a: P(0.4, 0, 1.35), b: P(-0.6, 0, 1.35), r: 0.5 },
  ],
  // A four-cylinder petrol: a buzzing note, four gears.
  engine: { cylinders: 4, exhaust: [115, 430], intake: 820, idle: 28, redline: 190, shifts: [5, 9.5, 14], tone: 0.8, gain: 0.55 },
  // (Heard as its engine is switched on: audio/cues.ts `vehicleSwitch`.)
  starter: { whine: 400, crank: 0.8, gain: 0.55 },
  horn: { notes: [415, 520], gain: 0.5 },
  view: { height: 21, lead: 0.55, leadMax: 9 },
  enter: "Drive the pickup",
  plate: 0,
  // Its headlamps' lenses either side of the grille (models-pickup.ts), its tail lamps on the tailgate's corners.
  lamps: [...lampPair("head", 2.62, 0.68, 0.92), ...lampPair("tail", -2.76, 0.86, 1.12)],
};

/** The M2 on the Humvee: the emplacements' gun and its grips, drawn 0.36 m ahead of the ring's centre. */
const HUMVEE_M2: MountLook = { ...MG_NEST_LOOK.mounts[0]!, brass: [], ahead: 0.36 };

export const HUMVEE_LOOK: VehicleLook = {
  id: "humvee",
  body: "humvee-body",
  trim: "humvee-trim",
  wheels: "humvee-wheels",
  wheelRadius: 0.46,
  contacts: [P(1.65, -0.93, 0), P(1.65, 0.93, 0), P(-1.65, -0.93, 0), P(-1.65, 0.93, 0)],
  // Desert tan for the task force; a captured one in the raiders' hands keeps its paint.
  liveries: { raiders: [0.47, 0.4, 0.27], taskforce: [0.49, 0.41, 0.27] },
  civilian: [[0.49, 0.41, 0.27]],
  springs: { bob: 0.025, pitch: 0.004, roll: 0.005 },
  headlight: { at: P(2.34, 0, 1.02), reach: 26 },
  tail: [P(-2.5, -0.94, 1.16), P(-2.5, 0.94, 1.16)],
  exhaust: { at: P(-2.55, 0.7, 0.45), dir: P(-1, 0.2, 0) },
  mounts: [HUMVEE_M2],
  shadow: [
    { a: P(2.0, -0.38, 0.8), b: P(-2.1, -0.38, 0.8), r: 0.72 },
    { a: P(2.0, 0.38, 0.8), b: P(-2.1, 0.38, 0.8), r: 0.72 },
    { a: P(0.5, 0, 1.45), b: P(-1.3, 0, 1.45), r: 0.72 },
  ],
  // A V8 turbo-diesel: a low grumble, four gears.
  engine: { cylinders: 8, exhaust: [85, 290], intake: 520, idle: 650 * 8 / 120, redline: 3000 * 8 / 120, shifts: [4.5, 8.5, 12.5], tone: 0.4, gain: 0.65 },
  // A diesel's heavy starter, slower to catch.
  starter: { whine: 300, crank: 0.9, gain: 0.6 },
  horn: { notes: [330, 392], gain: 0.55 },
  view: { height: 22, lead: 0.55, leadMax: 8 },
  enter: "Get in the Humvee",
  plate: 1,
  // Its headlamps in the grille's corners (models-humvee.ts), its tail lamps on the rear deck's corners.
  lamps: [...lampPair("head", 2.39, 0.72, 1.02), ...lampPair("tail", -2.54, 0.94, 1.16)],
};

/**
 * The quad: a utility ATV in a farmer's bright plastics, a technical's tan or the task force's olive drab; its two
 * riders out in the open astride the saddle — the rider's hands on the grips, the pillion free to fight.
 */
export const QUAD_LOOK: VehicleLook = {
  id: "quad",
  body: "quad-body",
  trim: "quad-trim",
  wheels: "quad-wheels",
  wheelRadius: 0.3,
  contacts: [P(0.62, -0.47, 0), P(0.62, 0.47, 0), P(-0.62, -0.47, 0), P(-0.62, 0.47, 0)],
  // A raiders' quad in faded tan; the task force's in olive drab.
  liveries: { raiders: [0.44, 0.35, 0.22], taskforce: [0.25, 0.28, 0.16] },
  // A farmer's red, a green, a faded blue, a dull yellow, an orange, a sun-bleached camo brown.
  civilian: [
    [0.52, 0.07, 0.05],
    [0.15, 0.3, 0.12],
    [0.13, 0.24, 0.42],
    [0.58, 0.44, 0.09],
    [0.62, 0.24, 0.05],
    [0.36, 0.27, 0.16],
  ],
  // Soft and short: it bobs, pitches and rolls more than a truck.
  springs: { bob: 0.03, pitch: 0.012, roll: 0.016 },
  headlight: { at: P(1.0, 0, 0.6), reach: 22 },
  tail: [P(-1.07, -0.38, 0.6), P(-1.07, 0.38, 0.6)],
  exhaust: { at: P(-1.06, 0.28, 0.59), dir: P(-1, 0.1, 0.05) },
  mounts: [],
  shadow: [
    { a: P(0.82, 0, 0.42), b: P(-0.82, 0, 0.42), r: 0.48 },
    { a: P(0.35, 0, 0.85), b: P(-0.75, 0, 0.85), r: 0.2 },
  ],
  // A single cylinder through a short pipe: a high buzz with a rasp; no gears (its belt drive winds up with the speed).
  engine: { cylinders: 1, exhaust: [165, 680], intake: 1250, idle: 1400 / 120, redline: 7800 / 120, shifts: [], tone: 1, gain: 0.42, rasp: 0.55 },
  horn: { notes: [470, 498], gain: 0.4 },
  view: { height: 20, lead: 0.5, leadMax: 8 },
  enter: "Ride the quad",
  plate: 0,
  // Its headlamps in its front guards' tips (models-quad.ts), its tail lamps in the rear guards'.
  lamps: [...lampPair("head", 1.005, 0.4, 0.6), ...lampPair("tail", -1.07, 0.38, 0.6)],
  riders: [
    // The rider: low over the tank, its boots on the footboards, its hands on the grips; it leans into a turn.
    { pelvis: 0.95, feet: [P(0.27, -0.33, 0.36), P(0.27, 0.33, 0.36)], grips: QUAD_GRIPS, hunch: 0.13, lean: 0.022, swivel: 0.2 },
    // The pillion: up on its step, its boots on the pegs, its hips free to turn a long way toward its aim.
    { pelvis: 1.0, feet: [P(-0.34, -0.37, 0.4), P(-0.34, 0.37, 0.4)], hunch: 0.02, lean: 0.012, swivel: 0.8 },
  ],
  bars: QUAD_BARS,
  bumps: { every: 2.4, height: 0.05 },
  starter: { whine: 520, crank: 0.55, gain: 0.5 },
  dust: 0.72,
};

/** A circle (a wheel) of radius r at (x, y), as a path. */
const wheelPath = (x: number, y: number, r: number): string => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

/**
 * Their icons (ICONS, by the vehicle's id: the kill feed's for a soldier run over or caught in one going up; the HUD's
 * while driving), side on, nose right, in the 64 × 20 frame.
 */
export const VEHICLE_ICONS: readonly IconDef[] = [
  {
    // The pickup: the open bed, the cab with its raked screen, the long bonnet, the bull bar.
    id: "pickup",
    path: ["M2 8.2H27.5V14.4H2Z", "M27.5 3.6L29.4 2.4H40.2L44.8 8H58.6L61.2 9.8V14.4H27.5Z", "M61.4 7.6H63V14H61.4Z", wheelPath(14.5, 15.2, 4.4), wheelPath(49.5, 15.2, 4.4)].join(""),
  },
  {
    // The Humvee: its wide square body, the armoured cab, the ring with the M2 and its shield over it.
    id: "humvee",
    path: ["M3 7.4H60.5L62 9.6V14.6H3Z", "M16 3.8H46L48.4 7.4H14Z", "M27 1.6H33V3.8H27Z", "M33 1.9H52.5V2.9H33Z", "M26.2 0.6H27.4V3.8H26.2Z", wheelPath(15.5, 15.4, 4.6), wheelPath(49, 15.4, 4.6)].join(""),
  },
  {
    // The quad: its fat wheels under the mudguards, the rack front and back, the saddle's step, the handlebars.
    id: "quad",
    path: [
      "M10 8.6H24.5L26 7.6H39L41.5 8.6H54V11.6H10Z",
      "M24 6.2H40.5V7.6H24Z",
      "M38 6.2H40.6L44.5 2.8H48.4V3.9H45.2L41.6 7H38Z",
      "M7.5 7H17.5V8H7.5Z",
      "M46 7H57V8H46Z",
      wheelPath(15, 14.4, 5.4),
      wheelPath(49.5, 14.4, 5.4),
    ].join(""),
  },
];

/** Every vehicle's look, in the registry's order (VEHICLE_LOOKS, client/looks/vehicle-looks.ts). */
export const VEHICLE_LOOK_DEFS: readonly VehicleLook[] = [PICKUP_LOOK, HUMVEE_LOOK, QUAD_LOOK];
