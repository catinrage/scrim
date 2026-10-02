/**
 * What sound shows and sounds for an item (sound made visible — a wave that sweeps out and the echoes it leaves: the
 * sim's `pulse` and `echo`, sim/pulse.ts; a decoy that speaks: sim/decoys/decoy.ts): an item look's `sonic`, read by
 * the systems that draw it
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

/**
 * A decoy as it is seen (the sim's `decoy` entity, left by what was thrown: client/renderers/decoy.ts,
 * client/systems/arcana/decoy-fx.ts): what left it lies there — its item's model, at its thrown scale — and that is
 * all anyone who is not of its owner's side ever sees of it. Its owner's side, which is told what it does (the sim's
 * `decoy` events), sees it awake: motes rising off it as it begins, a breath of its light and a small ring off it at
 * every sound it makes — whose own false ring (the HUD's, marked) rings out where the sound seemed to come from —,
 * and dust as it falls silent.
 */
export interface DecoyLook {
  /** What it sounds like to its owner's side (the `whisper` cue, audio/synth-whisper.ts): a whisper as it wakes and as it fades. */
  readonly sound: "whisper";
  /** Its light (HDR): its motes, the glow and the ring off it as it speaks. */
  readonly color: RGB;
  /** Motes off it as it wakes, and one every so often while it goes on (a second). */
  readonly motes: number;
  readonly drift: number;
  /** As it speaks: how big its glow is drawn (m), and how far its ring runs (m). */
  readonly glow: number;
  readonly ring: number;
  /** Puffs of dust as it falls silent. */
  readonly dust: number;
}

/**
 * A scream as it is seen (client/systems/arcana/scream-fx.ts, on the sim's `scream`): the air torn in a fan — fronts
 * of pale light racing down its cone one after another, each an arc from edge to edge, broken where a wall stops the
 * scream, and threads of the same light racing down it among them —, streaks of air driven down it, the dust of the
 * floor lifted as the first front passes over it and thrown along, a pale light thrown down the cone, the picture
 * bent along rings that race down it and shimmering over it after, and the camera shaken: a little for whoever blew
 * it, hard for whoever stands in it. (What it throws is the sim's push, which the client's own loose things obey:
 * brass, chips, the fallen.)
 */
export interface ScreamLook {
  /** What it sounds like (the `scream` cue, audio/synth-scream.ts): a horn's blare under a banshee's shriek. */
  readonly sound: "banshee";
  /**
   * Its fronts: how many leave one after another while it holds, their halo's colour (HDR) and the white-hot line at
   * each one's heart (HDR), their half width at the mouth (m: twice that at the cone's end), and how fast they race
   * down the cone (m/s).
   */
  readonly fronts: number;
  readonly glow: RGB;
  readonly core: RGB;
  readonly width: number;
  readonly speed: number;
  /** Its tears: threads of the fronts' light racing down the cone among them — how many at once, and about how long each is (m). */
  readonly tears: number;
  readonly tear: number;
  /** Streaks of driven air: how many, their colour (lit albedo) and opacity. */
  readonly streaks: number;
  readonly color: RGB;
  readonly alpha: number;
  /** Puffs of dust lifted off the floor under the cone. */
  readonly dust: number;
  /** Its light: what it throws down the cone while it holds (HDR, by night: a quarter of it by day), and how big the flare at its mouth is drawn (m). */
  readonly light: RGB;
  readonly flare: number;
  /**
   * The ripple: rings of bent picture racing down the cone — how many, how hard each bends it at the mouth (as a
   * blast's ring: 0..1) and how wide it is (m) —, and the shimmer left over the cone (0..1) for `linger` s after.
   */
  readonly ripples: number;
  readonly warp: number;
  readonly bend: number;
  readonly haze: number;
  readonly linger: number;
  /** The camera: its kick back and shake for the local player who blew it, and its shake for one who stands in it (at the mouth). */
  readonly kick: number;
  readonly shake: number;
  readonly struck: number;
}

export interface SonicLooks {
  /** The wave it sends out (its `pulse` events), and the echoes that wave leaves (`echo`). */
  readonly pulse?: PulseLook;
  /** What it leaves where it lands is a decoy (the sim's `decoy` entity): how that lies, and what its owner's side sees of it. */
  readonly decoy?: DecoyLook;
  /** Its scream (its `scream` events): the air torn down its cone, the dust, the ripple. */
  readonly scream?: ScreamLook;
}
