/**
 * Fire-effect styles (docs/design/foundation.md §3.10): what an item's Fire
 * looks and sounds like beyond its own numbers, named by its look's `fire`.
 * Today's are parameter sets the effects and the audio read — a gun, a
 * shotgun (a gun whose rounds are pellets: short thin tracers, more sparks at
 * the muzzle, half the dust and chips and a smaller hole where each strikes,
 * quieter one by one, a spray of fine blood), a blade, a throw, and a gun
 * through a suppressor (no sparks, a faint tracer; a mode's look, ModeLook), a
 * launcher's round (its look's `launcher`). A style that
 * draws differently (a beam, a stream, a minigun's burr) comes with its own
 * module and a line here.
 */
import type { FireStyleId } from "./types";

export interface FireStyle {
  /** Sparks out of the muzzle with each shot. */
  readonly muzzleSparks: number;
  /** Its rounds are pellets (a shotgun's). */
  readonly pellets: boolean;
  /** What its blows sound like on bodies and walls: a round's, a blade's, or none of their own (a blast has its boom). */
  readonly strike: "round" | "blade" | "blunt" | "none";
  // appended (Phase 3: the suppressed style)
  /** How bright its tracers glow (× the tracer's colours; 1 when absent): a round through a suppressor barely shows. */
  readonly tracerGlow?: number;
  // appended (Phase 3: the minigun's stream)
  /**
   * A stream of rounds (the minigun, one a tick): its flash lights up every `light`-th round, a casing flies with
   * every `casing`-th, smoke puffs with every `puff`-th, and one round in `sound` is heard where it strikes (every
   * round's light, brass and crack would swamp the lights, the particles and the voices); only its bright rounds
   * (its tracers, every `tracerEvery`-th) draw a streak — sixty-four streaks a second would run into one beam.
   * Absent: every round.
   */
  readonly every?: { readonly light: number; readonly casing: number; readonly puff: number; readonly sound: number };
  // appended (Phase 4: the chainsaw)
  /**
   * Its blows come every pulse (a chainsaw's teeth): the effects and the audio show and sound them as a stream —
   * sparks, a spray, the engine bogging down (client/systems/melee-fx.ts, audio/engine-loops.ts) — not one by one.
   */
  readonly continuous?: boolean;
}

export const FIRE_STYLES: Readonly<Record<FireStyleId, FireStyle>> = {
  gun: { muzzleSparks: 3, pellets: false, strike: "round" },
  shotgun: { muzzleSparks: 7, pellets: true, strike: "round" },
  melee: { muzzleSparks: 0, pellets: false, strike: "blade" },
  throw: { muzzleSparks: 0, pellets: false, strike: "none" },
  // A gun through a can: no sparks, a faint tracer (its look gives it a small flash and no light).
  suppressed: { muzzleSparks: 0, pellets: false, strike: "round", tracerGlow: 0.4 },
  // The minigun's stream: a flame at the muzzle every round, its light every third, brass every second, a puff of
  // smoke every fourth, one strike in three heard.
  minigun: { muzzleSparks: 1, pellets: false, strike: "round", every: { light: 3, casing: 2, puff: 4, sound: 3 } },
  // An energy bolt's launcher (the portal gun): nothing out of its muzzle but the bolt, and it strikes nobody.
  energy: { muzzleSparks: 0, pellets: false, strike: "none" },
  // A launcher's round (its look's `launcher`: client/systems/effects-launchers.ts): what it strikes, its blast says.
  projectile: { muzzleSparks: 6, pellets: false, strike: "none" },
  // Phase 6: a consumable used up, a deployable put down, worn equipment — nothing out of a muzzle, nobody struck.
  consume: { muzzleSparks: 0, pellets: false, strike: "none" },
  deploy: { muzzleSparks: 0, pellets: false, strike: "none" },
  none: { muzzleSparks: 0, pellets: false, strike: "none" },
  // (Phase 4) A chainsaw: a blade that runs — it cuts as a blade, it never swings.
  saw: { muzzleSparks: 0, pellets: false, strike: "blade", continuous: true },
  // A riot shield's bash: a shove with the plate, a blunt blow.
  shield: { muzzleSparks: 0, pellets: false, strike: "blunt" },
  // (Phase 4) A laser rifle's beam: nothing out of its muzzle but the beam (client/systems/beams.ts draws it, its
  // light, its sparks and scorch); its pulses burn a body as a stream, without a slap or a tick each (its sizzle is the
  // beam's loop, audio/beam-loops.ts).
  beam: { muzzleSparks: 0, pellets: false, strike: "none", continuous: true },
  // (Phase 4) A flamethrower's stream of burning fuel: its look is its own (client/systems/stream-fx.ts), nothing out of
  // a muzzle, no blow's sound of its own (the fire's).
  stream: { muzzleSparks: 0, pellets: false, strike: "none" },
  // (Phase 4) A taser: its probes and their wires (client/systems/taser.ts draws them, the current's arcs, the confetti);
  // its jolt is heard as the taser's own clacks (audio/synth-taser.ts), no round's slap.
  taser: { muzzleSparks: 0, pellets: false, strike: "none" },
  // (Heist) Handcuffs put on over a channel: nothing out of a muzzle, nobody struck.
  restrain: { muzzleSparks: 0, pellets: false, strike: "none" },
  // (Arcana) A blade that is thrown and stabs with: in the hand it swings and strikes as a blade does.
  "thrown-blade": { muzzleSparks: 0, pellets: false, strike: "blade" },
  // (the elements) A fan's beat, a gust of wind: the rig swings it as a blade (rig/actions.ts), nothing leaves a
  // muzzle and nobody is struck; the wind is its look's (`elements.gust`, client/systems/arcana/gust-fx.ts).
  gust: { muzzleSparks: 0, pellets: false, strike: "none" },
  // (Buildings) A builder's kit: a site laid and built with a wrench — nothing out of a muzzle, nobody struck.
  build: { muzzleSparks: 0, pellets: false, strike: "none" },
  // (Arcana) Something called down out of the sky over a channel: nothing out of a muzzle; what it strikes, its blast says.
  call: { muzzleSparks: 0, pellets: false, strike: "none" },
  // (light and shadow) An area held up while Fire is held (a column of sunlight called down): nothing leaves a muzzle
  // and no blow is struck; what is seen is its area's look (client/systems/arcana/column-fx.ts), what burns, its dose.
  sustain: { muzzleSparks: 0, pellets: false, strike: "none", continuous: true },
  // (sound) A bell rung, a wave sent out: the rig swings it as a blade (rig/actions.ts), nothing leaves a muzzle and
  // nobody is struck; the wave is its look's (`sonic.pulse`, client/systems/arcana/pulse-fx.ts).
  pulse: { muzzleSparks: 0, pellets: false, strike: "none" },
  // (sound) A horn blown, a scream: nothing leaves a muzzle and no round strikes anybody; the air it tears is its
  // look's (`sonic.scream`, client/systems/arcana/scream-fx.ts).
  scream: { muzzleSparks: 0, pellets: false, strike: "none" },
  // (Arcana) The dead raised over a channel: nothing out of a muzzle, nobody struck — what was raised does the striking.
  raise: { muzzleSparks: 0, pellets: false, strike: "none" },
  // A blunt weapon swung as a blade is (a baton: the rig swings it, rig/actions.ts): its blows land blunt — a thud on a
  // body, a clack on armour and on a wall (audio/synth-baton.ts), no hole in the wall (client/systems/effects-impacts.ts).
  club: { muzzleSparks: 0, pellets: false, strike: "blunt" },
};
