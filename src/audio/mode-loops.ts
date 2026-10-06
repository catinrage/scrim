/**
 * What the game mode in play keeps sounding (audio/mode-sounds.ts MODE_SOUNDS), followed once a frame by the audio
 * director:
 *
 * - **its bed**, while it is night: built when the mode has one, its level the night's (less under a roof) and the
 *   mode's own (`swell`: Nightfall's dread thickening toward midnight);
 * - **its siren**, while its alarm is up: started as the alarm is raised, placed at the nearest of its horns
 *   (distance, air, walls, pan), wound down when the alarm ends. Its level is how fresh the alarm is (`sirenLevel`:
 *   forward at first, back as it wears on) and what else is sounding: every sound the director plays pushes it back
 *   for a moment (`heard`), so a door's latch, a step or a guard's handset is never fought by it.
 *
 * Nothing is allocated per frame: the loops are continuous graphs, and only their params move.
 */
import type { ClientContext } from "../client/system";
import { clamp } from "../core/math";
import { daylight } from "./ambience-mix";
import type { AudioCore } from "./engine";
import { MODE_SOUNDS, sirenLevel, type ModeSound } from "./mode-sounds";
import { NightBed } from "./night-bed";
import { Siren } from "./siren";
import { emptyPlacement, place } from "./spatial";

/**
 * How the siren steps back under other sounds: a sound heard at level `g` pushes it back by `per` × g (at most all
 * the way: `most` of its level gone), and it comes forward again over `back` s.
 */
export const DUCK = { per: 1.6, most: 0.6, back: 0.45 } as const;
/** The bed under a roof: a wall's worth quieter. */
const SHELTERED_BED = 0.6;

export class ModeLoops {
  private bed: NightBed | null = null;
  private bedOf = "";
  private siren: Siren | null = null;
  private ducked = 0;
  private readonly placement = emptyPlacement();

  constructor(private readonly core: AudioCore) {}

  /** A sound was just heard at level `gain` (the director's `play`): the siren steps back under it. */
  heard(gain: number): void {
    if (this.siren) this.ducked = Math.max(this.ducked, clamp(gain * DUCK.per, 0, 1));
  }

  /** How far back the siren stands now (0: forward .. 1: all the way), and whether it sounds (tests, the debug stats). */
  get duck(): number {
    return this.ducked;
  }

  get sounding(): boolean {
    return this.siren !== null;
  }

  /** One frame of `dt` real s: the listener at (lx, ly), `viewWidth` m across the screen; `blocked` says a wall stands in between. */
  follow(game: ClientContext, lx: number, ly: number, viewWidth: number, blocked: (x: number, y: number) => boolean, dt: number, sheltered: boolean): void {
    if (!this.core.ready) return;
    const sound = MODE_SOUNDS[game.sim.state.mode.id];
    const swell = sound?.swell ? sound.swell(game.sim.state) : 1;
    this.followBed(sound, (1 - daylight(game.settings.timeOfDay)) * (sheltered ? SHELTERED_BED : 1) * swell);
    this.followSiren(game, sound, lx, ly, viewWidth, blocked, dt);
  }

  /** The alarm is over, or the match is (a restart): the siren winds down. The bed goes on. */
  quiet(): void {
    this.siren?.stop();
    this.siren = null;
    this.ducked = 0;
  }

  /** Everything stops (the director's end). */
  stopAll(): void {
    this.quiet();
    this.bed?.stop();
    this.bed = null;
    this.bedOf = "";
  }

  private followBed(sound: ModeSound | undefined, level: number): void {
    const id = sound?.bed ? sound.id : "";
    if (id !== this.bedOf) {
      this.bed?.stop();
      this.bed = sound?.bed ? new NightBed(this.core, sound.bed) : null;
      this.bedOf = id;
    }
    if (!this.bed) return;
    if (!this.bed.active) this.bed.start();
    this.bed.update(level);
  }

  private followSiren(game: ClientContext, sound: ModeSound | undefined, lx: number, ly: number, viewWidth: number, blocked: (x: number, y: number) => boolean, dt: number): void {
    const def = sound?.siren;
    const since = def ? def.since(game.sim.state) : -1;
    if (!def || since < 0) {
      if (this.siren) this.quiet();
      return;
    }
    // The nearest horn (none on the map: it sounds from where the listener stands).
    let x = lx;
    let y = ly;
    let best = Infinity;
    for (const h of def.horns(game.sim)) {
      const d = Math.hypot(h.x - lx, h.y - ly);
      if (d >= best) continue;
      best = d;
      x = h.x;
      y = h.y;
    }
    const p = this.placement;
    if (!place(p, x, y, lx, ly, viewWidth, def.reach, best < Infinity && blocked(x, y))) p.gain = 0;
    this.ducked *= Math.exp(-dt / DUCK.back);
    const t = this.core.start;
    this.siren ??= new Siren(this.core, def.voice, t);
    this.siren.follow(t, sirenLevel(def, since) * (1 - DUCK.most * this.ducked), p);
  }
}
