/**
 * Pure GPU telemetry data structures shared between the WebGL2 renderer (`render/gpu-memory.ts`,
 * `render/renderer-programs.ts`, `render/renderer.ts`) and the client boot timeline (`client/boot/timeline.ts`).
 */

/** One shader program's build, as the renderer's program builds record it (`render/program-builds.ts`). */
export interface ProgramTiming {
  readonly label: string;
  /** When its compile and link were handed to the driver (`performance.now()` ms), −1 while it waits its turn. */
  readonly submittedAt: number;
  /** JS time spent handing it over (`shaderSource`, `compileShader`, `linkProgram`). */
  readonly submitMs: number;
  /** When the driver first said it was done (`COMPLETION_STATUS_KHR`), −1 until then. */
  readonly completedAt: number;
  /** When it was checked and set up and could draw, −1 until then; and how long that took. */
  readonly readyAt: number;
  readonly finalizeMs: number;
  /** What its first draw took (`render/program-probe.ts`), 0 or absent without one. */
  readonly probeMs?: number;
  /** When it failed to build or to draw and was given up (`render/program-builds.ts`), −1 or absent when it did not. */
  readonly failedAt?: number;
  /** Wanted by the first frame (`true`), or pre-warmed in the background after it. */
  readonly firstFrame: boolean;
}

/** Bytes of GPU memory the renderer allocated (`render/gpu-memory.ts`). */
export interface GpuBytes {
  readonly textures: number;
  readonly renderbuffers: number;
  readonly buffers: number;
  readonly total: number;
  readonly peak: number;
}
