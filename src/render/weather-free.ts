/**
 * Weather-free copies of the programs the weather reaches (weather round):
 * the scene, every entity look and both particle batches, built again with
 * NO_WEATHER defined — their mist, wet streaks, snow and blowing sand
 * compiled out (the scene's copy is glsl/scene.ts SCENE_CLEAR_FS) — and drawn
 * instead of the full ones whenever the weather does not show
 * (render/weather.ts weatherOnScene). A uniform test inside the full
 * programs keeps their work away in clear weather, but not their size: the
 * copies take the larger programs' register pressure away too, so clear
 * weather costs nothing.
 *
 * The copies also leave out the light that crosses smoke (NO_SMOKE_LIGHT,
 * smoke-lights round: glsl/smoke-light.ts): the full programs are drawn
 * while the weather shows or a light's reach touches a smoke cloud
 * (`lightsCrossSmoke`), so a frame with neither costs what it did before.
 *
 * Load performance: each copy and each full program is built when first
 * wanted (the first frame builds the ones it draws: in clear weather, the
 * copies) and the rest are pre-warmed in the background right after it
 * (render/program-builds.ts), so the weather's own come in before it is
 * first picked. Until then the weather waits, whole (the renderer's
 * weatherReady): never some programs with it and some without.
 *
 * A program of a pair that failed to build or to draw (render/program-builds.ts) is never waited for: the other one
 * draws instead — the full program for a failed copy (the same picture, at the full program's cost), the copy for a
 * failed full program (that program's weather and smoke light are skipped; the rest of the frame keeps them).
 */
/** The same GLSL with NO_WEATHER and NO_SMOKE_LIGHT defined (right after its #version line). */
export function withoutWeather(src: string): string {
  const nl = src.indexOf("\n");
  if (!src.startsWith("#version") || nl < 0) throw new Error("withoutWeather: the source must start with a #version line");
  return `${src.slice(0, nl + 1)}#define NO_WEATHER\n#define NO_SMOKE_LIGHT\n${src.slice(nl + 1)}`;
}

/** Does any light of the frame cross smoke (FrameView.lights' smokeMask)? Then the full programs are drawn. */
export function lightsCrossSmoke(lights: readonly { smokeMask?: number }[]): boolean {
  for (let i = 0; i < lights.length; i++) if (lights[i]!.smokeMask) return true;
  return false;
}

/** The label a weather-free copy is built under. */
export const clearLabel = (label: string): string => `${label}:clear`;

/** A program being built on demand (render/program-builds.ts ProgramBuild). */
export interface VariantBuild<P> {
  readonly ready: boolean;
  /** It failed to build or to draw and was given up (render/program-builds.ts): never waited for. */
  readonly failed: boolean;
  /** The program when built; else null, and it is wanted now (a failed one: null for good, not wanted). */
  get(): P | null;
}

/** A program and its weather-free copy, each built when first wanted or pre-warmed (load performance). */
export interface WeatherPair<P> {
  readonly full: VariantBuild<P>;
  readonly clear: VariantBuild<P>;
}

export class WeatherFreePrograms {
  private pairs = 0;
  /** Debug (perf proof): false always draws the full programs. */
  enabled = true;

  /** Count a pair (debug: `count`). */
  add<P>(pair: WeatherPair<P>): WeatherPair<P> {
    this.pairs++;
    return pair;
  }

  /** Would `pick` draw the pair's full program, as its builds stand (nothing is asked for)? */
  picksFull<P>(pair: WeatherPair<P>, weatherShows: boolean): boolean {
    const { full, clear } = pair;
    if (weatherShows || !this.enabled) return !full.failed;
    return clear.failed || (!clear.ready && full.ready);
  }

  /** The pairs in use are `n` (the renderer's, as it assembles the programs of a match: render/renderer-programs.ts). */
  counted(n: number): void {
    this.pairs = n;
  }

  /**
   * The program to draw: the full one while the weather shows (or the copies are off); in clear weather the lean copy
   * — or, while the copy is still building, the full program if it is built (the same picture: its weather code is
   * switched off by the uniforms when nothing shows, the copies only save its cost). null when the one needed is not
   * built (it is wanted now). The one of the two that failed is never picked: the other draws instead.
   */
  pick<P>(pair: WeatherPair<P>, weatherShows: boolean): P | null {
    const { full, clear } = pair;
    if (weatherShows || !this.enabled) return full.failed ? clear.get() : full.get();
    if (clear.failed) return full.get();
    if (clear.ready || !full.ready) return clear.get();
    return full.get();
  }

  /** How many programs have a copy (debug). */
  get count(): number {
    return this.pairs;
  }
}
