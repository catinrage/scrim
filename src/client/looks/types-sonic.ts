/**
 * What sound shows and sounds for an item (sound made visible — a wave that sweeps out and the echoes it leaves: the
 * sim's `pulse` and `echo`, sim/pulse.ts): an item look's `sonic`, read by the systems that draw it
 * (client/systems/arcana/) and by the audio (audio/cues-sonic.ts). Its own file beside looks/types.ts, as the
 * elements' and nature's looks are (element-looks.ts, types-nature.ts): that one is long enough.
 *
 * APPEND ONLY.
 */
import type { RGB } from "../../core/math";

/**
 * A wave as it is seen (client/systems/arcana/pulse-fx.ts, on the sim's `pulse`): a ring of light running out at the
 * wave's own speed to its reach, drawn in short pieces each at the height of what is under it — on the floor in the
 * open, on top of a wall or a crate where it crosses one (its crest), so the ring bends over the walls it goes
 * through. Fainter rings follow it (`wake`), the picture bends a little along it (`warp`), and it carries a little
 * light. Where it left, motes are thrown off what rang.
 *
 * Each enemy it passes leaves an **echo** where it stood (the sim's `echo`, for its maker's side alone): a bright
 * point and rings going out from it one after another, for as long as its mark holds.
 */
export interface PulseLook {
  /** What it sounds like (the `bell` cue, audio/synth-bell.ts): a bell struck as it leaves, and a small clear note where each echo is left. */
  readonly sound: "bell";
  /** The ring's colour on the floor (HDR), and its crest's on top of what stands on the floor (HDR). */
  readonly color: RGB;
  readonly crest: RGB;
  /** The ring's half width (m). */
  readonly ridge: number;
  /** The rings that follow it: how many, how far apart (m), and how much fainter each is than the one before (0..1). */
  readonly wake: number;
  readonly gap: number;
  readonly fade: number;
  /** How hard the picture bends along the front (0..1; it eases off as the front spreads). */
  readonly warp: number;
  /** The light where it left (HDR), and how far that reaches (m). */
  readonly light: RGB;
  readonly reach: number;
  /** Motes thrown off what rang as it leaves. */
  readonly motes: number;
  /** An echo: where the front found an enemy. */
  readonly echo: EchoLook;
}

/** An echo (see `PulseLook`): a point of light and the rings that go out from it while its mark holds. */
export interface EchoLook {
  /** Its colour (HDR). */
  readonly color: RGB;
  /** The point: how big it is drawn (m). */
  readonly point: number;
  /** Its rings: one every `every` s, each running out to `ring` m over `life` s. */
  readonly every: number;
  readonly ring: number;
  readonly life: number;
}

export interface SonicLooks {
  /** The wave it sends out (its `pulse` events), and the echoes that wave leaves (`echo`). */
  readonly pulse?: PulseLook;
}
