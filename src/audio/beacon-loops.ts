/**
 * What Beacon's light keeps sounding (sim/beacon/), followed once a frame by the audio director (audio/director.ts):
 *
 * - **its hum**, while it burns: a pressure lantern's — a soft roar of the mantle (band-passed noise, its flicker a
 *   slow wobble in the band's level) over a warm low note of the glass — heard only near it, placed all round the
 *   head toward the lantern (audio/around.ts: an HRTF panner, ahead and behind as well as left and right), its level
 *   and its air by the placement every sound has (audio/spatial.ts: distance, a wall between). One continuous graph on
 *   the effects bus, built once and eased; its noise is the engine's own (made to loop whole: audio/guard.ts, G12),
 *   the rest oscillators.
 * - **the last ticks**: a dry tick in the head each second of the last TICKS.from before the light moves (while a
 *   match is played and the light burns), a little higher as the move nears.
 */
import type { ClientContext } from "../client/system";
import { beaconOf, moveIn } from "../sim/beacon/state";
import { BEACON } from "../sim/beacon/beacon";
import { LANTERN, type BeaconEntity } from "../sim/beacon/types";
import type { Known } from "../sim/known";
import { MATCH } from "../sim/teams/match";
import { aroundPanner } from "./around";
import { makeCue, type Cue } from "./cue-table";
import type { AudioCore } from "./engine";
import { emptyPlacement, place, type Reach } from "./spatial";

/** How far the hum carries (half as loud at `half` m, gone at `max`), its level, and how quickly it follows (s). */
const HUM: { readonly reach: Reach; readonly gain: number; readonly ease: number } = { reach: { half: 4, max: 20 }, gain: 0.32, ease: 0.15 };
/** The ticks: the last this many seconds before a move. */
const TICKS = { from: 10 } as const;

export class BeaconLoops {
  private out: GainNode | null = null;
  private lp: BiquadFilterNode | null = null;
  private panner: PannerNode | null = null;
  private sources: AudioScheduledSourceNode[] = [];
  private level = -1;
  /** The whole second of the move's countdown last ticked (−1: none yet), and the lighting it was of. */
  private ticked = -1;
  private tickedFor = -1;
  private readonly placement = emptyPlacement();

  constructor(private readonly core: AudioCore) {}

  /** One frame: the hum for the listener at (lx, ly) (`viewWidth` m across the screen; `blocked`: a wall between), and a tick due. */
  follow(game: ClientContext, lx: number, ly: number, viewWidth: number, blocked: (x: number, y: number) => boolean, play: (cue: Cue) => void): void {
    const ctx = this.core.ctx;
    if (!ctx || !this.core.ready) return;
    const st = beaconOf(game.sim.state);
    let lit: Known<BeaconEntity> | null = null;
    if (st && st.phase === MATCH.Play && st.spot >= 0) for (const e of game.sim.world.all(BEACON)) if (e.state === LANTERN.Lit) lit = e;
    this.tick(game, play);
    const heard = lit !== null && place(this.placement, lit.x, lit.y, lx, ly, viewWidth, HUM.reach, blocked(lit.x, lit.y));
    const level = heard ? Math.round(this.placement.gain * HUM.gain * 1000) / 1000 : 0;
    if (level > 0 && !this.out) this.build(ctx);
    if (!this.out || !this.lp || !this.panner) return;
    const at = ctx.currentTime;
    if (heard) {
      this.lp.frequency.setTargetAtTime(this.placement.cutoff, at, HUM.ease);
      const p = this.panner;
      // (A browser without the position params: its setter, at once.)
      if (p.positionX) {
        p.positionX.setTargetAtTime(this.placement.dirX ?? 0, at, HUM.ease);
        p.positionZ.setTargetAtTime(this.placement.dirY ?? 0, at, HUM.ease);
      } else p.setPosition?.(this.placement.dirX ?? 0, 0, this.placement.dirY ?? 0);
    }
    if (level === this.level) return;
    this.level = level;
    this.out.gain.setTargetAtTime(level, at, HUM.ease);
  }

  /** A tick in the head for each whole second of the last TICKS.from before the light moves. */
  private tick(game: ClientContext, play: (cue: Cue) => void): void {
    const st = beaconOf(game.sim.state);
    if (!st || st.phase !== MATCH.Play || st.spot < 0) return;
    const left = moveIn(game.sim.state.time, st);
    if (!(left <= TICKS.from) || left <= 0) return;
    const second = Math.ceil(left - 1e-6);
    if (second === this.ticked && st.lights === this.tickedFor) return;
    this.ticked = second;
    this.tickedFor = st.lights;
    play(makeCue("beacon", 0, 0, { positional: false, local: true, variant: "tick", amount: 1 - second / TICKS.from }));
  }

  /** Silence (a restart, the match changing hands). */
  stopAll(): void {
    const ctx = this.core.ctx;
    if (this.out && ctx) this.out.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    this.level = -1;
    this.ticked = -1;
    this.tickedFor = -1;
  }

  /** The match ends, or the mix it was made into is gone: its sources stop for good (a later light builds them again). */
  dispose(): void {
    this.stopAll();
    const at = (this.core.ctx?.currentTime ?? 0) + 0.2;
    for (const s of this.sources) s.stop(at);
    this.sources = [];
    this.out = null;
    this.lp = null;
    this.panner = null;
  }

  /** The mantle's roar and the glass's note, always running once built (its level 0 when no light is near). */
  private build(ctx: BaseAudioContext): void {
    const out = ctx.createGain();
    out.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 6000;
    const panner = aroundPanner(ctx, 0, -1);
    lp.connect(out).connect(panner).connect(this.core.sfx);
    const at = ctx.currentTime;
    // The mantle: noise in a band, its level wobbling slowly (a flame's flicker).
    const noise = ctx.createBufferSource();
    noise.buffer = this.core.noise;
    noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 2400;
    band.Q.value = 0.8;
    const roar = ctx.createGain();
    roar.gain.value = 0.22;
    noise.connect(band).connect(roar).connect(lp);
    const flicker = ctx.createOscillator();
    flicker.frequency.value = 5.3;
    const depth = ctx.createGain();
    depth.gain.value = 0.06;
    flicker.connect(depth).connect(roar.gain);
    // The glass: a warm low note and its octave, faint.
    const note = (f: number, g: number): OscillatorNode => {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const gain = ctx.createGain();
      gain.gain.value = g;
      o.connect(gain).connect(lp);
      return o;
    };
    const low = note(118, 0.3);
    const high = note(236.5, 0.08);
    for (const s of [noise, flicker, low, high]) {
      s.start(at);
      this.sources.push(s);
    }
    this.out = out;
    this.lp = lp;
    this.panner = panner;
  }
}
