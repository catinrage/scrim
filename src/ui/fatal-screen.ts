/**
 * The error screen: what the page shows once the game has stopped for good (`Game.halt`), over everything. It says
 * what happened in a line, what to do, and — when there is more — the detail (a shader's log, a stack):
 *
 *  - the WebGL context was lost (defect E4): "The graphics context was lost", press F5 — nothing else to read;
 *  - a shader program the game cannot draw without failed to build or to draw (defects E1, E2): the program and the
 *    graphics backend by name, then its log;
 *  - anything else thrown by a frame: its message, then where it was thrown.
 *
 * `fatalView` and `fatalScreenHtml` are pure (escaped: a backend's name and a shader log come from the driver); the
 * element (`#fatal` in src/index.html, hidden until then) only shows them. Tools read its text (tools/scenarios/common.ts).
 */
import { ContextLostError } from "../render/gl-errors";
import { ProgramFailedError } from "../render/program-builds";
import { escapeHtml } from "./dom";

export interface FatalView {
  /** What happened, in a line. */
  readonly title: string;
  /** What it was about (the program and backend, an error's message); "" when the title says it all. */
  readonly note: string;
  /** The key that reloads the page. */
  readonly hint: string;
  /** The rest (a shader log, a stack); "" when there is none. */
  readonly detail: string;
}

const RELOAD_KEY = "F5";

/** What the screen says for `message`, the text the game stopped with, and `cause`, the error it stopped on (if any). */
export function fatalView(message: string, cause?: unknown): FatalView {
  if (cause instanceof ContextLostError) {
    return { title: "The graphics context was lost", note: "The GPU was reset or its driver restarted. The game cannot go on from here.", hint: RELOAD_KEY, detail: "" };
  }
  if (cause instanceof ProgramFailedError) {
    return { title: "A shader program failed", note: `"${cause.label}" could not be used on ${cause.backend || "this graphics backend"}`, hint: RELOAD_KEY, detail: cause.detail.trim() };
  }
  const [first = "", ...rest] = message.split("\n");
  return { title: "Scrim stopped on an error", note: first.trim(), hint: RELOAD_KEY, detail: rest.join("\n").trim() };
}

/** The screen's markup for a view (everything escaped). */
export function fatalScreenHtml(view: FatalView): string {
  return [
    `<div class="fatal-card">`,
    `<p class="fatal-eyebrow">Scrim stopped</p>`,
    `<h1 class="fatal-title">${escapeHtml(view.title)}</h1>`,
    view.note ? `<p class="fatal-note">${escapeHtml(view.note)}</p>` : "",
    `<p class="fatal-hint">Press <kbd>${escapeHtml(view.hint)}</kbd> to reload</p>`,
    view.detail ? `<pre class="fatal-detail">${escapeHtml(view.detail)}</pre>` : "",
    `</div>`,
  ].join("");
}

/** Show the screen in `root` (the page's `#fatal`). */
export function showFatalScreen(root: HTMLElement | null, view: FatalView): void {
  if (!root) return;
  root.innerHTML = fatalScreenHtml(view);
  root.hidden = false;
}
