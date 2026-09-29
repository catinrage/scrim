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
 * The copies are built with the others in the renderer's queue, before it
 * is ready: a driver that cannot really compile in the background (it says
 * it can, then blocks when asked how the link went) would otherwise freeze
 * the game for seconds when they come in.
 */
import type { Program } from "./gl";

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

export class WeatherFreePrograms {
  /** Each copy by its full program's label. */
  private readonly copies = new Map<string, Program>();
  /** Debug (perf proof): false always draws the full programs. */
  enabled = true;

  /** The weather-free copy of the program labelled `label`. */
  set(label: string, copy: Program): void {
    this.copies.set(label, copy);
  }

  /** The program to draw: `full`'s weather-free copy when the weather does not show, else `full`. */
  pick(full: Program, weatherShows: boolean): Program {
    if (weatherShows || !this.enabled) return full;
    return this.copies.get(full.label) ?? full;
  }

  /** How many copies there are (debug). */
  get count(): number {
    return this.copies.size;
  }
}
