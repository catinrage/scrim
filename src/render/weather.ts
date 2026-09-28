/**
 * The weather's own pass (weather round): rain, its splashes (and snow) as
 * instanced quads over the lit particles, depth-tested against the scene
 * (hidden behind walls), blended premultiplied. The shaders make every drop
 * from its instance index (glsl/weather-precip.ts), so the CPU only says how
 * many: FrameView.weather.drops / splashes (0: nothing is drawn, nothing is
 * bound; flakes: glsl/weather-snow.ts). A render hook like the occlusion rows and the decal map: it queues
 * its programs on the renderer's parallel build.
 */
import type { WeatherView } from "./frame";
import { Program, type GL } from "./gl";
import type { ProgramRegistry } from "./renderer";
import { RAIN_FS, RAIN_VS, SPLASH_FS, SPLASH_VS } from "./glsl/weather-precip";
import { SNOW_FS, SNOW_VS } from "./glsl/weather-snow";

/** The air round the view the precipitation fills (m beyond the view on each side): drops blown in from off screen. */
const BOX_MARGIN = 4;

/**
 * Does the weather show (the ground's memory, blowing sand or snow, anything
 * in the air)? When it does not, the renderer draws the weather-free copies
 * of the scene, the entities and the particles (render/weather-free.ts), so
 * clear weather costs nothing. Every part reaches exactly 0 in clear weather
 * (the mix snaps to its target, the ground dries and melts linearly).
 */
export function weatherOnScene(w: WeatherView | undefined): boolean {
  if (!w) return false;
  return w.extinction > 0 || w.wet > 0 || w.puddles > 0 || w.snowCover > 0 || w.dust > 0 || w.blowingSnow > 0;
}

export class WeatherPass {
  private rain: Program | null = null;
  private splash: Program | null = null;
  private snow: Program | null = null;

  constructor(
    private readonly gl: GL,
    programs: ProgramRegistry,
  ) {
    programs.request("weather-rain", RAIN_VS, RAIN_FS, (p) => (this.rain = p));
    programs.request("weather-splash", SPLASH_VS, SPLASH_FS, (p) => (this.splash = p));
    programs.request("weather-snow", SNOW_VS, SNOW_FS, (p) => (this.snow = p));
  }

  /**
   * Draw this frame's precipitation. Expects the renderer's state after the lit
   * particles: premultiplied blending, depth test on (LEQUAL), no depth writes,
   * and a VAO with the quad's corners in attribute 0.
   */
  draw(w: WeatherView | undefined, viewW: number, viewH: number, quadVao: WebGLVertexArrayObject): void {
    if (!w || (w.drops <= 0 && w.splashes <= 0 && w.flakes <= 0)) return;
    const { gl } = this;
    gl.bindVertexArray(quadVao);
    const bx = viewW + BOX_MARGIN * 2;
    const by = viewH + BOX_MARGIN * 2;
    if (w.splashes > 0 && this.splash) {
      this.splash.use().f2("uBox", viewW + 2, viewH + 2);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.floor(w.splashes));
    }
    if (w.drops > 0 && this.rain) {
      this.rain.use().f2("uBox", bx, by);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.floor(w.drops));
    }
    if (w.flakes > 0 && this.snow) {
      this.snow.use().f2("uBox", bx, by);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.floor(w.flakes));
    }
  }
}
