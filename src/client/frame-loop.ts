/**
 * The page's frames for a game (client/game.ts): one `requestAnimationFrame` after another while it runs.
 *
 * - **Loading**: until a frame is drawn whole, each frame is a loading frame (`Game.loadFrame`: the world as it
 *   stands under the loading screen); the first whole one settles the resolution, marks the renderer booted and says
 *   the game is ready (`onReady`) — and a game on its own is shown at once (`enter`); one in a session, when the
 *   session shows it.
 * - **Then** the settings' frame-rate cap (client/frame-cap.ts) passes over a frame that comes before the next is
 *   due; the programs not built yet are pre-warmed in the background; and the game advances by the real time that
 *   passed, a hitch longer than `MAX_FRAME` dropped.
 * - **An error a frame threw** stops the game for good (`Game.haltOn`).
 */
import type { Renderer } from "../render/renderer";
import { FrameCap } from "./frame-cap";
import type { AdaptiveResolution } from "./perf";

/** Longest real frame the game catches up on (a longer hitch is dropped). */
const MAX_FRAME = 0.25;

/** The game, as far as its frames drive it. */
export interface LoopedGame {
  /** The page's session, which hosts the match; undefined: a game on its own. */
  readonly host: unknown;
  /** Called once, when every shader is built and the first frame is drawn (right after it). */
  onReady: () => void;
  loadFrame(): boolean;
  advance(realSeconds: number): void;
  haltOn(err: unknown): void;
  enter(): void;
}

export class FrameLoop {
  /** The settings' frame-rate cap. */
  readonly cap = new FrameCap();
  private running = false;
  private readyFired = false;
  private last = 0;

  constructor(
    private readonly game: LoopedGame,
    private readonly renderer: Pick<Renderer, "pump" | "markBooted">,
    private readonly perf: Pick<AdaptiveResolution, "update" | "settle">,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  /** No more frames (the match ended). */
  stop(): void {
    this.running = false;
  }

  private frame = (now: number): void => {
    if (!this.running) return;
    // The frame-rate cap (Settings › Video; client/frame-cap.ts): a frame that comes before the next is due is passed over.
    if (this.readyFired && !this.cap.take(now)) {
      requestAnimationFrame(this.frame);
      return;
    }
    const raw = Math.max(0, (now - this.last) / 1000);
    this.last = now;
    const game = this.game;
    try {
      if (!this.readyFired) {
        // Loading: the world as it stands is drawn under the loading screen until a frame is drawn whole.
        if (game.loadFrame()) {
          this.readyFired = true;
          this.perf.settle();
          this.renderer.markBooted();
          // The first frame is drawn (the boot timeline's; the loading screen goes).
          game.onReady();
          // (A game on its own is shown as it is ready; one in a session, when the session shows it.)
          if (!game.host) game.enter();
        }
        requestAnimationFrame(this.frame);
        return;
      }
      // The programs not built yet are pre-warmed in the background (render/program-builds.ts).
      this.renderer.pump();
      this.perf.update(raw, this.cap.fps);
      game.advance(Math.min(raw, MAX_FRAME));
    } catch (err) {
      game.haltOn(err);
      return;
    }
    requestAnimationFrame(this.frame);
  };
}
