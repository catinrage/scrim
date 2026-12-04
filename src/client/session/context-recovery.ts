/**
 * Recoverable WebGL context loss handling for the page's canvas: prevents permanent fatal halts on transient GPU
 * driver resets (TDR), pauses rendering with a lightweight "Restoring graphics…" notice while keeping the active match
 * and network connection alive, rebuilds every GL resource on `webglcontextrestored`, and falls back to the fatal
 * error screen if restoration fails or never completes within a timeout.
 */
import { ContextLostError } from "../../render/gl-errors";
import type { ContextRecoveryHooks } from "../../render/renderer";

/** Shown while the WebGL context is lost or rebuilding shaders after restoration. */
export const RESTORING_MESSAGE = "Restoring graphics…";
/** Fallback timeout (ms) before giving up on restoration and showing the fatal context-lost screen. */
export const DEFAULT_RESTORE_TIMEOUT_MS = 15_000;

export interface ContextLostEventLike {
  preventDefault(): void;
}

export interface ContextCanvasLike {
  addEventListener(type: string, listener: (event: ContextLostEventLike) => void): void;
  removeEventListener(type: string, listener: (event: ContextLostEventLike) => void): void;
}

export interface ContextRendererLike {
  readonly contextLost: boolean;
  readonly restoring: boolean;
  enableContextRecovery(hooks: ContextRecoveryHooks | null): void;
  enterContextLost(): void;
  restore(): void;
}

export interface ContextSessionLike {
  readonly screen: string;
  readonly started: boolean;
  setContextLost(lost: boolean): void;
  haltOn(err: unknown): void;
}

/** Transient UI notice port (defaults to a lightweight non-blocking overlay on `root`). */
export interface ContextNoticePort {
  show(message: string): void;
  hide(): void;
  dispose?(): void;
}

export interface ContextRecoveryOptions {
  readonly canvas: ContextCanvasLike;
  readonly renderer: ContextRendererLike;
  readonly session: ContextSessionLike;
  /** Container for the default transient notice overlay (e.g. `document.body`). */
  readonly root?: ParentNode | null;
  /** Custom notice port (tests). */
  readonly notice?: ContextNoticePort;
  /** Still/manual page: no live rAF loop drives restored frames after `webglcontextrestored`. */
  readonly manual?: boolean;
  /** Optional callback to render one restored frame on a manual/still page. */
  readonly onRestoredManual?: () => void;
  /** Milliseconds to wait for `webglcontextrestored` (and again for the first rebuilt frame) before halting. */
  readonly timeoutMs?: number;
  readonly setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  readonly clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
  readonly log?: (message: string) => void;
}

export interface ContextRecoveryHandle {
  /** True while the WebGL context is lost or rebuilding shaders before the first restored frame. */
  readonly active: boolean;
  /** Detach listeners, cancel any pending timeout, remove the notice, and disable renderer recovery hooks. */
  dispose(): void;
}

/** Lightweight inline-styled notice shown only during transient GPU context recovery. */
function domNotice(root: ParentNode | null | undefined): ContextNoticePort {
  const doc = root && "ownerDocument" in root ? (root as Node).ownerDocument : null;
  let el: HTMLElement | null = null;
  return {
    show(message: string): void {
      if (!root || !doc) return;
      if (!el) {
        el = doc.createElement("div");
        el.setAttribute("data-ui", "context-restoring");
        el.setAttribute("role", "status");
        el.setAttribute("aria-live", "polite");
        Object.assign(el.style, {
          position: "fixed",
          inset: "0",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "rgba(8, 10, 14, 0.55)",
          color: "#e8ecf2",
          font: "600 15px/1.4 system-ui, -apple-system, sans-serif",
          letterSpacing: "0.03em",
          zIndex: "9000",
          pointerEvents: "none",
        });
        root.appendChild(el);
      }
      el.textContent = message;
      el.hidden = false;
    },
    hide(): void {
      if (el) el.hidden = true;
    },
    dispose(): void {
      el?.remove();
      el = null;
    },
  };
}

/**
 * Attach `webglcontextlost` / `webglcontextrestored` recovery to `canvas`, `renderer`, and `session`.
 * Calls `event.preventDefault()` on loss so the browser can restore the context; rebuilds GL resources on restore;
 * halts cleanly with `ContextLostError` (or the restore error) if restoration fails or times out.
 */
export function attachContextRecovery(opts: ContextRecoveryOptions): ContextRecoveryHandle {
  const { canvas, renderer, session } = opts;
  const notice = opts.notice ?? domNotice(opts.root);
  const timeoutMs = opts.timeoutMs ?? DEFAULT_RESTORE_TIMEOUT_MS;
  const setTimer = opts.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((id: ReturnType<typeof setTimeout>) => clearTimeout(id));
  let timer: ReturnType<typeof setTimeout> | null = null;
  let active = false;
  let disposed = false;

  const stopTimer = (): void => {
    if (timer === null) return;
    clearTimer(timer);
    timer = null;
  };

  const armTimer = (): void => {
    stopTimer();
    if (timeoutMs <= 0 || !Number.isFinite(timeoutMs)) return;
    timer = setTimer(() => {
      timer = null;
      fail(new ContextLostError());
    }, timeoutMs);
  };

  const finishRestored = (): void => {
    if (!active) return;
    active = false;
    stopTimer();
    notice.hide();
    session.setContextLost(false);
    opts.log?.("WebGL graphics restored.");
  };

  const fail = (err: unknown): void => {
    if (disposed) return;
    active = false;
    dispose();
    session.setContextLost(false);
    session.haltOn(err);
  };

  const onLostHook = (): void => {
    if (disposed || session.screen === "halted") return;
    if (!active) {
      active = true;
      session.setContextLost(true);
      notice.show(RESTORING_MESSAGE);
      opts.log?.("WebGL context lost; pausing rendering until restored.");
    }
    armTimer();
  };

  const onRestoredHook = (): void => {
    if (disposed || session.screen === "halted") return;
    finishRestored();
  };

  const onCanvasLost = (event: ContextLostEventLike): void => {
    if (disposed || session.screen === "halted") return;
    // Always call preventDefault() so the browser schedules webglcontextrestored even if pump() noticed the loss first.
    event.preventDefault();
    renderer.enterContextLost();
  };

  const onCanvasRestored = (): void => {
    if (disposed || session.screen === "halted") return;
    if (!active) {
      active = true;
      session.setContextLost(true);
      notice.show(RESTORING_MESSAGE);
    }
    armTimer();
    try {
      renderer.restore();
    } catch (err) {
      fail(err);
      return;
    }
    opts.log?.("WebGL context restored; rebuilding graphics resources.");
    if (!session.started || opts.manual) {
      try {
        opts.onRestoredManual?.();
      } catch (err) {
        fail(err);
        return;
      }
      if (!renderer.restoring || !session.started || opts.manual) finishRestored();
    }
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    active = false;
    stopTimer();
    notice.hide();
    notice.dispose?.();
    canvas.removeEventListener("webglcontextlost", onCanvasLost);
    canvas.removeEventListener("webglcontextrestored", onCanvasRestored);
    renderer.enableContextRecovery(null);
  };

  renderer.enableContextRecovery({ onLost: onLostHook, onRestored: onRestoredHook });
  canvas.addEventListener("webglcontextlost", onCanvasLost);
  canvas.addEventListener("webglcontextrestored", onCanvasRestored);

  return {
    get active(): boolean {
      return active;
    },
    dispose,
  };
}
