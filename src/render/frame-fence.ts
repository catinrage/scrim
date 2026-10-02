/**
 * Has the GPU drawn what it was asked to? (docs/plan/milestones/shell.md SH.3:
 * the curtain between two worlds lifts over a frame that is on the screen,
 * not one still in the driver.)
 *
 * A frame the game has drawn is only a list of commands handed over; a driver
 * may still finish a program at its first draw (Mesa over D3D12 takes seconds
 * for each, ANGLE's D3D11 compiles its pixel shader there), and until it has,
 * no later frame shows. `mark()` puts a sync object after everything asked
 * for so far; `passed` reads it — never a wait: a WebGL sync's status moves
 * only between tasks, so it is read once a frame.
 */
export class FrameFence {
  private sync: WebGLSync | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /** Everything asked of the GPU until now. A mark not yet passed is dropped for the new one. */
  mark(): void {
    this.drop();
    const gl = this.gl;
    // (A context without sync objects — the tests' — has nothing to wait for.)
    if (typeof gl.fenceSync !== "function" || gl.isContextLost()) return;
    this.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    // The fence must reach the GPU to be passed at all.
    gl.flush();
  }

  /** Has the GPU drawn everything up to the mark? True with no mark, and on a lost context (nothing more is drawn). */
  get passed(): boolean {
    const gl = this.gl;
    if (!this.sync) return true;
    if (!gl.isContextLost() && gl.getSyncParameter(this.sync, gl.SYNC_STATUS) !== gl.SIGNALED) return false;
    this.drop();
    return true;
  }

  private drop(): void {
    if (this.sync) this.gl.deleteSync(this.sync);
    this.sync = null;
  }
}
