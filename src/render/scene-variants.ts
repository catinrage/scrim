/**
 * Variants of the scene program, for perf experiments (`__scrim.ext.perf.sceneVariant`, client/perf-debug.ts): the
 * scene drawn with a patched copy of its fragment shader instead of the real one. A variant is built at once,
 * blocking, the first time its source is asked for, and kept for the next switch to the same source. Drivers may
 * optimise a new program in the background for seconds: let it run before timing it.
 */
import { Program, type GL } from "./gl";
import { FULLSCREEN_VS } from "./glsl/scene";

export class SceneVariants {
  private readonly built = new Map<string, Program>();

  constructor(
    private readonly gl: GL,
    /** Binds the world's samplers on a program just linked (the renderer's). */
    private readonly bindWorldSamplers: (p: Program) => void,
  ) {}

  /** The scene program with fragment shader `fs` (built now if it is new). */
  get(fs: string): Program {
    let p = this.built.get(fs);
    if (!p) {
      p = new Program(this.gl, FULLSCREEN_VS, fs, "scene-variant");
      p.finalize();
      this.bindWorldSamplers(p);
      this.built.set(fs, p);
    }
    return p;
  }
}
