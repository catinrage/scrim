/**
 * The window's size, position and state between runs (desktop/main.ts): a small JSON in the app's profile, read at
 * start and written as the window closes. A window saved on a screen that is gone opens at the default place.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface WindowState extends Rect {
  readonly maximized: boolean;
  /** It fills the screen (window-mode.ts: borderless, or — `filled` says — as the screen's own). */
  readonly fullScreen: boolean;
  /** The mode it last filled the screen in, when that was not the plain borderless one (F11 goes back to it). */
  readonly filled?: "fullscreen";
}

/** The saved state's `filled`, as a state carries it: only when it says something. */
const filledOf = (v: unknown): { filled?: "fullscreen" } => (v === "fullscreen" ? { filled: v } : {});

export const MIN_WIDTH = 800;
export const MIN_HEIGHT = 450;
/** The first window: 16:9, this share of the work area's width (at most MAX_DEFAULT_WIDTH) and at most this share of its height. */
const DEFAULT_WIDTH_SHARE = 0.8;
const DEFAULT_HEIGHT_SHARE = 0.9;
const MAX_DEFAULT_WIDTH = 1600;
/** A saved window is still on a screen when at least this much of it (px, each way) is. */
const MIN_ON_SCREEN = 64;

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** The first window's place: 16:9, centred on the work area. */
export function defaultBounds(area: Rect): Rect {
  let width = Math.min(MAX_DEFAULT_WIDTH, Math.round(area.width * DEFAULT_WIDTH_SHARE));
  let height = Math.round((width * 9) / 16);
  const maxHeight = Math.round(area.height * DEFAULT_HEIGHT_SHARE);
  if (height > maxHeight) {
    height = maxHeight;
    width = Math.round((height * 16) / 9);
  }
  return { x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2), width, height };
}

/** A saved state, or null when the text is not one (a missing or broken file: the default window). */
export function parseWindowState(text: string): WindowState | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);
  const [x, y, width, height] = [num(r.x), num(r.y), num(r.width), num(r.height)];
  if (x === null || y === null || width === null || height === null || width <= 0 || height <= 0) return null;
  return { x, y, width, height, maximized: r.maximized === true, fullScreen: r.fullScreen === true, ...filledOf(r.filled) };
}

/** How much of `a` lies on `b` (px²; 0 unless at least MIN_ON_SCREEN each way). */
function onScreen(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w >= MIN_ON_SCREEN && h >= MIN_ON_SCREEN ? w * h : 0;
}

/**
 * Where the window opens: the saved state on the screen that shows most of it, brought within that screen (and no
 * smaller than the minimum); else the default place on the primary screen, neither maximized nor fullscreen.
 */
export function restoreWindow(saved: WindowState | null, areas: readonly Rect[], primary: Rect): WindowState {
  let best: Rect | null = null;
  let bestArea = 0;
  for (const area of saved ? areas : []) {
    const shown = onScreen(saved!, area);
    if (shown > bestArea) {
      best = area;
      bestArea = shown;
    }
  }
  if (!saved || !best) return { ...defaultBounds(primary), maximized: false, fullScreen: false, ...filledOf(saved?.filled) };
  const width = clamp(saved.width, MIN_WIDTH, best.width);
  const height = clamp(saved.height, MIN_HEIGHT, best.height);
  return {
    x: clamp(saved.x, best.x, best.x + best.width - width),
    y: clamp(saved.y, best.y, best.y + best.height - height),
    width,
    height,
    maximized: saved.maximized,
    fullScreen: saved.fullScreen,
    ...filledOf(saved.filled),
  };
}

/** The saved state, or null (no file, or not a state). */
export function loadWindowState(file: string): WindowState | null {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return null;
  }
  return parseWindowState(text);
}

/** Write the state (its folder made first); throws when the disk says no — the caller logs it. */
export function saveWindowState(file: string, state: WindowState): void {
  mkdirSync(dirname(file), { recursive: true });
  const { x, y, width, height, maximized, fullScreen } = state;
  writeFileSync(file, `${JSON.stringify({ x, y, width, height, maximized, fullScreen, ...filledOf(state.filled) }, null, 2)}\n`);
}
