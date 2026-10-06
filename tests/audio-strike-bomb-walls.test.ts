/**
 * The bomb's beep through walls (the owner: "completely muted when I'm one block away behind a high wall"): as CS's C4
 * is — muffled and quieter, clearly heard, fading with distance and with each wall. The server sends a beep to an ear
 * behind a wall (walls never cut what a client is sent: sim/interest/ear.ts), and the audio plays it there well above
 * silence: a narrow 2.7 kHz tone keeps its pitch through what stands between (CUE_INFO `through`), and loses as much as
 * the hearing rule says the walls take (sim/perception/hearing.ts `soundThrough`) — not the one muffle of any wall,
 * whose 750 Hz low-pass would erase it whole.
 */
import { describe, expect, test } from "bun:test";
import { AudioDirector } from "../src/audio/director";
import { CUE_INFO } from "../src/audio/cues";
import { distanceCutoff, distanceGain, NEAR_CUTOFF, WALL_CUTOFF, WALL_GAIN } from "../src/audio/spatial";
import type { ClientContext } from "../src/client/system";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { STRIKE_MODE } from "../src/sim/strike/types";
import { fakeCore, type FakeNode } from "./audio-fake";
import { got, serve } from "./interest-fixtures";
import { addAt, letGo } from "./sim-fixtures";
import { bombOf, carrierOf, plant, stand, ticks } from "./strike-bomb-fixtures";
import { goLive, QUICK, SPOT, STRIKE_YARD_DEF } from "./strike-fixtures";

/** The beep's pitch (Hz: audio/synth-strike.ts), and the voice's low-pass Q (audio/engine.ts). */
const BEEP_HZ = 2730;
const LOWPASS_Q = 0.5;

/** How much of a tone at `hz` a voice's low-pass at `cutoff` lets through (a second-order low-pass of Q 0.5). */
function lowpass(hz: number, cutoff: number): number {
  const r = hz / cutoff;
  return 1 / Math.hypot(1 - r * r, r / LOWPASS_Q);
}

/**
 * The Strike yard with a high wall one tile thick down x 27 (just east of site A, whose middle is x 24.5) and another
 * down x 29: an ear at x 28.5 is one tile behind one wall from a bomb planted in the site; at x 30.5, behind two.
 */
const WALLED = parseMap({
  ...STRIKE_YARD_DEF,
  id: "test-strike-walled",
  map: STRIKE_YARD_DEF.map.map((row, y) => (y === 0 || y === STRIKE_YARD_DEF.map.length - 1 ? row : `${row.slice(0, 27)}#.#${row.slice(30)}`)),
});
const ONE = { x: 28.5, y: SPOT.site.y };
const TWO = { x: 30.5, y: SPOT.site.y };

/** A live round on the walled yard: the bomb planted in site A, a defender one tile behind the wall. */
function planted() {
  const sim = new Sim(WALLED, { seed: 5, mode: STRIKE_MODE, modeOptions: QUICK, rules: { botsAi: false } });
  addAt(sim, 3.5, 2.5, { team: 0, name: "a" });
  const d = addAt(sim, 31.5, 8.5, { team: 1, name: "d", aim: Math.PI });
  goLive(sim);
  const carrier = carrierOf(sim);
  stand(sim, carrier, SPOT.site.x, SPOT.site.y);
  plant(sim, carrier);
  stand(sim, d, ONE.x, ONE.y);
  // The planter out of the way (out west, his own beeps nothing to this ear).
  stand(sim, carrier, 3.5, 2.5);
  return { sim, d, bomb: bombOf(sim) };
}

describe("the bomb's beep behind a high wall", () => {
  test("is sent to the player one tile behind the wall — and two walls behind: heard, not seen (a `heard` of the noise)", () => {
    const { sim, d } = planted();
    const served = serve(sim, [d.id]);
    const beepsAt = (ear: { x: number; y: number }): number => {
      stand(sim, d, ear.x, ear.y);
      let n = 0;
      for (let i = 0; i < ticks(2.5); i++) {
        served.step();
        const f = served.frame(d.id);
        n += got(f, "noise").filter((e) => e.source === "c4").length;
        n += got(f, "heard").filter((h) => h.of === "noise" && (h.event as { source?: string }).source === "c4").length;
      }
      return n;
    };
    expect(beepsAt(ONE)).toBeGreaterThanOrEqual(2);
    expect(beepsAt(TWO)).toBeGreaterThanOrEqual(2);
  });

  test("is played there muffled and quieter, but clearly above silence — and quieter still behind a second wall", () => {
    const { sim, d, bomb } = planted();
    const { core, ctx } = fakeCore();
    const director = new AudioDirector(core);
    director.attach({ localId: d.id, sim, settings: { slowMotion: 1 }, weather: { ground: null } } as unknown as ClientContext);
    const ears = director as unknown as { lx: number; ly: number };
    const heard: { cutoff: number; gain: number }[] = [];
    const play = director.play.bind(director);
    director.play = (cue) => {
      const v = play(cue);
      if (v && cue.name === "bomb" && cue.variant === "beep") {
        const lp = (v.input as unknown as FakeNode).to[0] as FakeNode;
        heard.push({ cutoff: lp.param("frequency").value, gain: (v.out as unknown as FakeNode).param("gain").value });
      }
      return v;
    };
    /** The level of the beep's tone as it is played at `ear` (its voice's gain, through its low-pass). */
    const levelAt = (ear: { x: number; y: number }): { level: number; cutoff: number } => {
      ears.lx = ear.x;
      ears.ly = ear.y;
      heard.length = 0;
      for (let i = 0; i < ticks(2.5); i++) {
        sim.step(letGo(sim, new Map()));
        ctx.currentTime = sim.state.time;
      }
      expect(heard.length).toBeGreaterThanOrEqual(2);
      const last = heard.at(-1)!;
      return { level: last.gain * lowpass(BEEP_HZ, last.cutoff), cutoff: last.cutoff };
    };
    const one = levelAt(ONE);
    const two = levelAt(TWO);
    director.detach();
    // In the open at the same distance, for the measure.
    const open = (ear: { x: number; y: number }): number => {
      const dist = Math.hypot(bomb.x - ear.x, bomb.y - ear.y);
      return distanceGain(dist, CUE_INFO.bomb.reach.half, CUE_INFO.bomb.reach.max) * lowpass(BEEP_HZ, distanceCutoff(dist));
    };
    // Muffled (a wall's low-pass, above the tone) and quieter — a quarter of the open's level or more: clearly heard.
    expect(one.cutoff).toBeLessThan(NEAR_CUTOFF);
    expect(one.cutoff).toBeGreaterThan(BEEP_HZ);
    expect(one.level).toBeLessThan(open(ONE) * 0.8);
    expect(one.level).toBeGreaterThan(open(ONE) * 0.25);
    // What the one muffle of any wall would have left of it: a fortieth — silence under the mix.
    expect(open(ONE) * WALL_GAIN * lowpass(BEEP_HZ, WALL_CUTOFF) / lowpass(BEEP_HZ, distanceCutoff(3.5))).toBeLessThan(open(ONE) * 0.04);
    expect(one.level).toBeGreaterThan(0.1);
    // A second wall takes more of it; still heard.
    expect(two.level).toBeLessThan(one.level * 0.75);
    expect(two.level).toBeGreaterThan(0.03);
  });
});
