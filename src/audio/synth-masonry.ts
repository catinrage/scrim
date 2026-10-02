/**
 * What sandbags and cast concrete sound like (Buildings, batch 3 — walls and ground): the two materials the `build`
 * cue takes beside steel, timber and cloth (audio/synth-build.ts reads them from here, by the cue's `surface`).
 *
 * - **sand** — a filled bag has no note in it: a dull thump, the burlap's slap, the sand shifting inside. Its tool is
 *   a shovel (the blade going into the heap, the sand thrown off it — taken down: a bag slit and emptied). A round
 *   stops dead in it, and sand runs out of the hole. Wrecked, its bags burst one after another and their sand pours
 *   out over the ground.
 * - **stone** — a cast block is hard and dead: a knock, a breath of grit, its weight under it when it is set down
 *   hard. Its tool is a trowel scraped along it (taken down: a bar prising it loose). A round cracks chips off it —
 *   nothing rings, nothing whines off —, and wrecked it cracks through and comes down block on block, the ground
 *   answering.
 *
 * A tile building's rounds are heard twice: the map's own `impact` where the round struck (a puff off sandbags, a
 * crack off concrete, by the wall's surface), and the `hit` here — what the wall does under it.
 */
import type { AudioCore } from "./engine";
import { between, wobble } from "./synth-kit";

/** One material's sounds, each at level `g` from time `t`. */
export interface Masonry {
  /** One knock on it — a hand's, a tool's, a piece of itself falling —; `hard` 0..1. */
  knock(c: AudioCore, out: AudioNode, t: number, g: number, hard: number): void;
  /** Its tool at work for `span` s: putting it up (`up`), or taking it down. */
  tool(c: AudioCore, out: AudioNode, t: number, g: number, span: number, up: boolean): void;
  /** A round into it; `hard` 0..1: how much it took. */
  hit(c: AudioCore, out: AudioNode, t: number, g: number, hard: number): void;
  /** It coming down; `much` 0.5..1: how much of it there was. */
  wreck(c: AudioCore, out: AudioNode, t: number, g: number, much: number): void;
}

const SAND: Masonry = {
  knock(c, out, t, g, hard) {
    const k = 0.5 + 0.5 * hard;
    c.burst(out, t, { type: "lowpass", freq: 320 * wobble(0.1), q: 0.7, attack: 0.004, decay: 0.065, gain: 0.46 * k * g });
    c.tone(out, t, { f0: 104 * wobble(0.07), f1: 56, decay: 0.07, gain: 0.24 * k * g });
    c.burst(out, t, { freq: between(800, 1000), q: 0.8, attack: 0.002, decay: 0.03, gain: 0.07 * k * g });
    // The sand shifting in the bag.
    c.burst(out, t + 0.008, { type: "highpass", freq: between(3000, 4200), q: 0.6, attack: 0.012, decay: 0.05 + 0.05 * hard, gain: 0.045 * k * g });
  },
  tool(c, out, t, g, span, up) {
    if (up) {
      // The blade going into the heap, and the sand thrown off it.
      c.burst(out, t, { freq: between(2000, 2600), freq1: 850, q: 0.9, attack: 0.012, decay: span * 0.45, gain: 0.1 * g });
      c.burst(out, t + span * 0.5, { type: "highpass", freq: 2800, q: 0.6, attack: span * 0.2, decay: span * 0.5, gain: 0.05 * g });
      return;
    }
    // A bag slit open, and its sand running out.
    c.burst(out, t, { freq: 1300, freq1: 2600, q: 2.2, attack: 0.004, decay: 0.05, gain: 0.12 * g });
    c.burst(out, t + 0.03, { freq: 2400, freq1: 1000, q: 0.8, attack: span * 0.3, decay: span * 0.9, gain: 0.09 * g });
  },
  hit(c, out, t, g, hard) {
    const w = wobble(0.1);
    // The round stopped dead in the bag,
    c.burst(out, t, { type: "lowpass", freq: 300 * w, q: 0.8, attack: 0.001, decay: 0.05, gain: 0.5 * g });
    c.tone(out, t, { f0: 110 * w, f1: 58, decay: 0.05, gain: 0.22 * g });
    // and sand running out of the hole it left: longer the harder it struck.
    c.burst(out, t + 0.02, { type: "highpass", freq: between(3000, 4300), q: 0.6, attack: 0.03, decay: 0.12 + 0.14 * hard, gain: 0.06 * g });
  },
  wreck(c, out, t, g, much) {
    // The berm giving way (a tile of bags: no great weight),
    c.tone(out, t, { f0: 84, f1: 44, decay: 0.2, gain: 0.36 * much * g });
    // its bags bursting one after another as they come down,
    for (let i = 0; i < 4; i++) {
      const at = t + i * between(0.05, 0.1);
      c.burst(out, at, { freq: between(1000, 1700), freq1: between(2000, 2800), q: 2.2, attack: 0.003, decay: 0.04, gain: (0.18 * much * g) / (1 + i * 0.25) });
      SAND.knock(c, out, at + 0.012, (g * much * 0.7) / (1 + i * 0.3), 0.7);
    }
    // and their sand pouring out over the ground.
    c.burst(out, t + 0.08, { freq: 2500, freq1: 950, q: 0.8, attack: 0.12, decay: 0.7, gain: 0.2 * much * g });
    c.burst(out, t + 0.12, { type: "highpass", freq: 4000, q: 0.6, attack: 0.16, decay: 0.55, gain: 0.07 * much * g });
  },
};

const STONE: Masonry = {
  knock(c, out, t, g, hard) {
    const k = 0.5 + 0.5 * hard;
    c.click(out, t, 1450 * wobble(0.07), 0.4 * k * g, 0.014, 2.5);
    c.tone(out, t, { f0: 175 * wobble(0.05), f1: 90, decay: 0.045, gain: 0.25 * k * g });
    c.ring(out, t + 0.001, between(620, 740), [1, 2.31], 0.03 + 0.02 * hard, 0.06 * k * g);
    // Its weight, when it is set down hard; grit under it.
    c.tone(out, t, { f0: 86, f1: 46, decay: 0.09, gain: 0.3 * hard * hard * g });
    c.burst(out, t + 0.008, { type: "highpass", freq: 4200, q: 0.6, attack: 0.004, decay: 0.04, gain: 0.035 * k * g });
  },
  tool(c, out, t, g, span, up) {
    if (up) {
      // Two strokes of the trowel's steel along the block, a tick as it lifts off each.
      const stroke = span / 2;
      for (let i = 0; i < 2; i++) {
        const at = t + i * stroke;
        const f = between(1700, 2300);
        c.burst(out, at, { freq: f, freq1: f * 1.35, q: 5, attack: stroke * 0.3, decay: stroke * 0.6, gain: 0.07 * g });
        c.click(out, at + stroke * 0.85, 3300, 0.07 * g, 0.006, 5);
      }
      return;
    }
    // A bar worked into the joint, and the block prised loose.
    c.burst(out, t, { freq: 2300, freq1: 1250, q: 5, attack: span * 0.25, decay: span * 0.7, gain: 0.08 * g });
    c.click(out, t + span * 0.9, 1900, 0.2 * g, 0.012, 3);
  },
  hit(c, out, t, g, hard) {
    const w = wobble(0.08);
    // A hard crack and the slab's dead knock under it: it does not ring,
    c.burst(out, t, { type: "highpass", freq: 1700 * w, q: 0.7, attack: 0.0005, decay: 0.012, gain: 0.3 * g });
    c.click(out, t, 1250 * w, 0.36 * g, 0.02, 2);
    c.tone(out, t, { f0: 230 * w, f1: 115, decay: 0.035, gain: 0.2 * g });
    // and chips come off it, pattering down.
    const chips = 2 + Math.round(2 * hard);
    for (let i = 0; i < chips; i++) c.click(out, t + between(0.03, 0.17), between(2400, 4600), between(0.04, 0.09) * g, 0.006, 3);
  },
  wreck(c, out, t, g, much) {
    // It cracks through,
    c.burst(out, t, { type: "highpass", freq: 1500, q: 0.7, attack: 0.0005, decay: 0.03, gain: 0.5 * much * g });
    c.click(out, t, 900 * wobble(0.06), 0.45 * much * g, 0.03, 2);
    c.tone(out, t, { f0: 82, f1: 36, decay: 0.34, gain: 0.6 * much * g });
    // comes down block on block,
    for (let i = 0; i < 5; i++) STONE.knock(c, out, t + 0.07 + i * between(0.07, 0.13), (g * much) / (1 + i * 0.35), 0.8);
    // and the ground answers: a rumble with a short tail, grit settling after it.
    c.burst(out, t + 0.04, { type: "lowpass", freq: 240, freq1: 70, q: 0.6, attack: 0.05, decay: 0.75, gain: 0.34 * much * g, brown: true });
    c.burst(out, t + 0.3, { type: "highpass", freq: 3600, q: 0.6, attack: 0.1, decay: 0.45, gain: 0.05 * much * g });
  },
};

/** The masonry a building may be made of, by the cue's surface. */
export const MASONRY: Readonly<Record<"sand" | "stone", Masonry>> = { sand: SAND, stone: STONE };
