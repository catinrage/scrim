/**
 * A beam's and a stream's looks and voices (parts of an item's look and of its sound, client/looks/types.ts, which
 * names them too): what the laser rifle's beam and the flamethrower's stream show and sound like. Their own file:
 * that one is as long as a module may be.
 */
import type { RGB } from "../../core/math";

/**
 * A beam's loops (audio/beam-loops.ts), the director's while the beam is on: at the emitter a hum that charges up
 * from `hum.from` to `hum.to` Hz as it comes on, a crackling buzz of energy over it (noise in a band round
 * `crackle.freq`, broken up `crackle.rate` times a second); where it burns, a sizzle (hiss round `sizzle.freq`,
 * spitting) — louder on a body. Levels are each part's at full.
 */
export interface BeamVoice {
  readonly hum: { readonly from: number; readonly to: number; readonly gain: number };
  readonly crackle: { readonly freq: number; readonly rate: number; readonly gain: number };
  readonly sizzle: { readonly freq: number; readonly gain: number };
}

/**
 * A continuous beam (the `beam` fire style: client/systems/beams.ts on the sim's `beam`): a white-hot core in a
 * coloured glow, the light it throws along its length (a line light: render/glsl/common.ts `lightFrom`), its glow in
 * smoke, dust and mist, the emitter's glow, and where it strikes — sparks, a molten spot cooling into a scorch.
 */
export interface BeamLook {
  /** The glow's colour and the core's (linear HDR): the core runs white-hot. */
  readonly color: RGB;
  readonly core: RGB;
  /** Half widths (m): the core, and the glow round it. */
  readonly width: number;
  readonly glow: number;
  /** The light along it (HDR) and how far from it it reaches (m); the light where it strikes (HDR, m). */
  readonly light: RGB;
  readonly reach: number;
  readonly splash: RGB;
  readonly splashReach: number;
  /** How fast both fall off with distance (LightInput.falloff: higher keeps it closer to the beam). */
  readonly falloff: number;
  /** The emitter's glow at the muzzle (half size, m). */
  readonly muzzle: number;
  /** Sparks a second where it burns a wall; the molten spot's half size (m) and seconds to cool to a scorch. */
  readonly sparks: number;
  readonly spot: number;
  readonly cool: number;
  /** How much its glow thickens in smoke, dust and mist (× the medium's density). */
  readonly scatter: number;
  // appended (the laser's colours)
  /** The white heat of a spot it burns, tinged with its colour (HDR; hot metal's own white when absent). */
  readonly molten?: RGB;
}

/**
 * A flamethrower's loops (audio/stream-loops.ts): the pilot light's soft hiss and flutter while it is in hand; while
 * it pours, a roar — low rumbling noise and a breathy whoosh in a band, a crackle of burning fuel over it —, and as it
 * stops, the roar falling away into a sputter.
 */
export interface StreamVoice {
  /** The pilot's hiss: its band (Hz) and level. */
  readonly pilot: { readonly freq: number; readonly gain: number };
  /** The roar: its low rumble's cutoff (Hz), its whoosh's band (Hz, Q), its level. */
  readonly roar: { readonly low: number; readonly freq: number; readonly q: number; readonly gain: number };
  /** The crackle over it: pops a second and their level. */
  readonly crackle: { readonly rate: number; readonly gain: number };
}

/**
 * A flamethrower's stream as it is seen (client/systems/stream-fx.ts): blobs of burning fuel leaving the nozzle
 * along the sim's arc, turbulent, widening and cooling as they fly, splashing where they end — against a wall, on
 * the floor, on a body — and burning there a moment; its jet of unburnt fuel out of the nozzle; its flickering,
 * shadowed light; heat haze along it; black smoke rolling off it; burning drops falling from it; scorch where it
 * comes down and on the walls it strikes; and, while it is in hand, its pilot light.
 */
export interface StreamLook {
  /** Blobs a second, how fast they fly (m/s), and how long one burns on where it ended (s). */
  readonly rate: number;
  readonly speed: number;
  readonly linger: number;
  /** A blob's size (m) leaving the nozzle and at full range; how bright it burns (HDR). */
  readonly size: readonly [number, number];
  readonly bright: number;
  /** The jet of unburnt fuel: how far out of the nozzle it runs before it catches (m). */
  readonly jet: number;
  /** Its light: colour (HDR), reach (m), how much it flickers (0..1). */
  readonly light: RGB;
  readonly lightRadius: number;
  readonly flicker: number;
  /** Black smoke off it: puffs a second, colour (lit), opacity, size leaving and at its end (m), life (s), rise (m/s). */
  readonly smoke: { readonly rate: number; readonly color: RGB; readonly alpha: number; readonly size: readonly [number, number]; readonly life: readonly [number, number]; readonly rise: number };
  /** Burning drops falling off it, a second. */
  readonly drips: number;
  /** Heat haze along it (0: none). */
  readonly haze: number;
  /** The scorch it leaves where it comes down and on the walls it strikes (alpha). */
  readonly scorch: number;
  /** The pilot light at its nozzle while in hand with fuel: its flame (m, HDR colour) and its light (HDR, reach m). */
  readonly pilot: { readonly size: number; readonly color: RGB; readonly light: RGB; readonly reach: number };
}
