/**
 * What the deployables keep sounding while they are out (ROADMAP Phase 5),
 * followed once a frame by the audio director (audio/director.ts):
 *
 * - **a tripwire's hum**: an armed tripwire's box whines faintly — a low mains
 *   buzz and a thin high whine — heard only close by, the nearest one's,
 *   panned toward it (one continuous graph on the sfx bus, its level eased);
 * - **a burning flare's sputter**: crackles now and then round every flare
 *   burning within earshot (in the air or where it lies), placed like any
 *   cue (distance, walls).
 */
import { AREA } from "../sim/areas/area";
import { PROJECTILES } from "../sim/content";
import { MINE } from "../sim/deployables/mine";
import { PROJECTILE } from "../sim/projectiles/projectile";
import type { ClientContext } from "../client/system";
import { BURN_LOOKS } from "../client/looks";
import { makeCue, type Cue } from "./cues";
import type { AudioCore } from "./engine";

/** The hum: full within `near` m of a beam's box, gone by `far`; its level on the bus. */
const HUM = { near: 1.2, far: 6, gain: 0.05, ease: 0.15 } as const;
/** Crackles: about `rate` a second from each burning flare within `far` m. */
const CRACKLE = { rate: 3.2, far: 32 } as const;

export class DeployableLoops {
  private out: GainNode | null = null;
  private pan: StereoPannerNode | null = null;
  /** The hum's oscillators, running from the first tripwire heard until `dispose`. */
  private sources: OscillatorNode[] = [];
  private level = -1;
  private readonly next = new Map<number, number>();

  constructor(private readonly core: AudioCore) {}

  /** Once a frame: the hum's level and pan for the listener at (lx, ly); crackles due from the flares burning. */
  update(game: ClientContext, lx: number, ly: number, play: (cue: Cue) => void): void {
    const ctx = this.core.ctx;
    if (!ctx || !this.core.ready) return;
    this.hum(game, lx, ly, ctx);
    this.crackle(game, lx, ly, play);
  }

  /** Silence (a restart, the page going). */
  stop(): void {
    const ctx = this.core.ctx;
    if (this.out && ctx) this.out.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    this.level = -1;
    this.next.clear();
  }

  /** The match ends: the hum's oscillators stop for good (a later tripwire builds them again). */
  dispose(): void {
    this.stop();
    const ctx = this.core.ctx;
    const at = (ctx?.currentTime ?? 0) + 0.2;
    for (const o of this.sources) o.stop(at);
    this.sources = [];
    this.out = null;
    this.pan = null;
  }

  private hum(game: ClientContext, lx: number, ly: number, ctx: BaseAudioContext): void {
    let best = Infinity;
    let bx = lx;
    for (const m of game.sim.world.all(MINE)) {
      if (m.beam <= 0 || m.armIn > 0) continue;
      const d = Math.hypot(m.x - lx, m.y - ly);
      if (d < best) {
        best = d;
        bx = m.x;
      }
    }
    const k = best >= HUM.far ? 0 : best <= HUM.near ? 1 : 1 - (best - HUM.near) / (HUM.far - HUM.near);
    const level = Math.round(k * k * 100) / 100;
    if (level === this.level) return;
    this.level = level;
    if (level > 0 && !this.out) this.build(ctx);
    if (!this.out || !this.pan) return;
    this.out.gain.setTargetAtTime(level * HUM.gain, ctx.currentTime, HUM.ease);
    this.pan.pan.setTargetAtTime(Math.max(-0.8, Math.min(0.8, (bx - lx) / HUM.far)), ctx.currentTime, HUM.ease);
  }

  /** A low buzz and a thin whine, always running once built (its gain at 0 when no tripwire is near). */
  private build(ctx: BaseAudioContext): void {
    const out = ctx.createGain();
    out.gain.value = 0;
    const pan = ctx.createStereoPanner();
    out.connect(pan).connect(this.core.sfx);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 5200;
    lp.connect(out);
    const parts: [OscillatorType, number, number][] = [
      ["sawtooth", 60, 0.35],
      ["sine", 120, 0.4],
      ["sine", 3400, 0.12],
      ["sine", 3417, 0.1],
    ];
    const at = ctx.currentTime;
    for (const [type, f, g] of parts) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const gain = ctx.createGain();
      gain.gain.value = g;
      o.connect(gain).connect(lp);
      o.start(at);
      this.sources.push(o);
    }
    this.out = out;
    this.pan = pan;
  }

  private crackle(game: ClientContext, lx: number, ly: number, play: (cue: Cue) => void): void {
    const sim = game.sim;
    const now = sim.state.time;
    for (const a of sim.world.all(AREA)) if (BURN_LOOKS.find(a.def)) this.maybe(a.id, a.originX, a.originY, 0.1, now, lx, ly, play);
    for (const p of sim.world.all(PROJECTILE)) {
      const payload = PROJECTILES.get(p.def).payload;
      if (payload.kind === "area" && BURN_LOOKS.find(payload.area)) this.maybe(p.id, p.x, p.y, p.z, now, lx, ly, play);
    }
    if (this.next.size > 64) this.next.clear();
  }

  /** A crackle from (x, y) when its next one is due (randomly spaced, about CRACKLE.rate a second). */
  private maybe(id: number, x: number, y: number, z: number, now: number, lx: number, ly: number, play: (cue: Cue) => void): void {
    if (Math.hypot(x - lx, y - ly) > CRACKLE.far) return;
    const due = this.next.get(id);
    if (due !== undefined && now < due) return;
    this.next.set(id, now + (-Math.log(1 - Math.random()) / CRACKLE.rate));
    if (due === undefined) return;
    play(makeCue("flare", x, y, { z, variant: "crackle", gain: 0.55 + Math.random() * 0.45 }));
  }
}
