/**
 * Bridges Scrim Tools Workshop Studio (`?tools`) with the page's `Session` (`src/main.ts`).
 *
 * Boots directly into a lightweight WebGL2 backdrop without ever showing the Main Menu,
 * mounts the standalone Workshop Studio once the first frame lands, and supports seamless
 * browser fallback Test Play (`F9` to return straight back into the Studio).
 */
import type { Game, GameOptions } from "../client/game";
import type { Session } from "../client/session/session";
import type { MatchPlan } from "../client/session/spec";
import type { KitToasts } from "../ui/kit/toast";
import { ToolsStudio } from "./studio";

export class ToolsHost {
  private studio: ToolsStudio | null = null;
  private session: Session | null = null;
  private toasts: KitToasts | null = null;
  private initialProjectId: string | null = null;
  private pendingShowAfterReady = false;
  private reopeningFromTestPlay = false;

  get isOpen(): boolean {
    return this.studio?.open === true;
  }

  /**
   * Prepare Scrim Tools before `Session.boot()` when launched via `?tools` or `?tools=<id>`.
   * Returns the lightweight WebGL2 backdrop spec for `Session` (never opens the Main Menu).
   */
  prepareBoot(projectId?: string | null): { readonly options: GameOptions; readonly prepare: (game: Game) => void } {
    const trimmed = (projectId ?? "").trim();
    this.initialProjectId = trimmed && trimmed !== "1" && trimmed.toLowerCase() !== "true" ? trimmed : null;
    const st = this.ensureStudio();
    this.pendingShowAfterReady = true;
    return st.bootWorldSpec();
  }

  /** Attach the live Session and Toasts once created. */
  attach(session: Session, toasts: KitToasts): void {
    this.session = session;
    this.toasts = toasts;
    this.studio?.attachSession(session);
  }

  /** Called by `Session.onReady(first)` once the first WebGL2 frame has landed. */
  onSessionReady(first: boolean): void {
    if (!first || !this.pendingShowAfterReady || !this.studio) return;
    this.pendingShowAfterReady = false;
    void this.studio.show(this.initialProjectId);
  }

  /** Notify when a new world starts (restores Scrim Tools cleanly after browser Test Play `F9`). */
  onMatch(game: Game): void {
    if (game.backdrop && this.reopeningFromTestPlay && this.studio) {
      this.reopeningFromTestPlay = false;
      void this.studio.show(null, false);
      return;
    }
    if (game.backdrop && this.studio?.inTestPlay) {
      this.studio.clearBrowserTestPlay();
    }
  }

  private ensureStudio(): ToolsStudio {
    if (this.studio) return this.studio;
    this.studio = new ToolsStudio({
      onTestPlay: (plan) => this.launchBrowserTestPlay(plan),
      onReturnFromTestPlay: (options, prepare) => this.returnFromBrowserTestPlay(options, prepare),
      onToast: (title, text) => this.toasts?.show({ title, text, seconds: 4 }),
    });
    if (this.session) this.studio.attachSession(this.session);
    return this.studio;
  }

  private launchBrowserTestPlay(plan: MatchPlan): void {
    this.session?.play(plan);
  }

  private returnFromBrowserTestPlay(options: GameOptions, prepare: (game: Game) => void): void {
    if (!this.session) return;
    this.reopeningFromTestPlay = true;
    if (!this.session.leaveToEditor(options, prepare)) {
      this.reopeningFromTestPlay = false;
      void this.studio?.show(null);
    }
  }
}
