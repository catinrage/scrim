/**
 * The main menu's theme (Silent Breach): a loop on the interface's bus (audio/engine.ts `ui`) while the menu is up.
 *
 * Streams via HTMLAudioElement + MediaElementAudioSourceNode when available so the 4.4 MB MP3 is never expanded into
 * ~74.5 MB of pinned float32 PCM. Environments without HTMLAudioElement (headless tests, offline contexts) fall back to
 * decodeAudioData with a loopsWhole()-safe loop end, releasing the decoded buffer on stop. Subscribes to UiBus heals
 * so menu music seamlessly re-attaches if the interface chain is rebuilt.
 */
import { loopsWhole } from "../../audio/buffers";
import type { AudioCore } from "../../audio/engine";

// @ts-ignore
import themeUrl from "../../../assets/sounds/theme.mp3";

const THEME_GAIN = 0.4;

let themeBuffer: AudioBuffer | null = null;
let loadPromise: Promise<void> | null = null;
let loadAbort: AbortController | null = null;
let streamPending = false;
let currentSource: AudioBufferSourceNode | null = null;
let currentElement: HTMLAudioElement | null = null;
let currentMediaSource: MediaElementAudioSourceNode | null = null;
let currentGain: GainNode | null = null;
let activeCore: AudioCore | null = null;
let offHeal: (() => void) | null = null;
let stopFlag = false;
let playGen = 0;
/** A failed load was said in the console (once: the menus after it try again, quietly). */
let warned = false;

/** True while menu music is actively playing or loading. */
export function isThemeMusicActive(): boolean {
  return currentMediaSource !== null || currentSource !== null || loadPromise !== null || streamPending;
}

function isAutoplayError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: unknown }).name;
  return name === "NotAllowedError";
}

function clearStreamNodes(): void {
  if (currentElement) {
    currentElement.pause();
    currentElement.currentTime = 0;
    currentElement.src = "";
    currentElement.load?.();
    currentElement = null;
  }
  if (currentMediaSource) {
    try { currentMediaSource.disconnect(); } catch {}
    currentMediaSource = null;
  }
  if (currentGain) {
    try { currentGain.disconnect(); } catch {}
    currentGain = null;
  }
}

function canStream(ctx: BaseAudioContext): ctx is AudioContext {
  return typeof Audio === "function" && typeof (ctx as Partial<AudioContext>).createMediaElementSource === "function";
}

function attachHeal(core: AudioCore): void {
  offHeal?.();
  offHeal = core.onUiHeal(() => reattach(core));
}

function reattach(core: AudioCore): void {
  if (stopFlag || activeCore !== core || !core.ui) return;
  const ctx = core.ui.context;
  if (currentMediaSource && currentElement) {
    try { currentMediaSource.disconnect(); } catch {}
    try { currentGain?.disconnect(); } catch {}
    const gain = ctx.createGain();
    gain.gain.value = THEME_GAIN;
    currentMediaSource.connect(gain).connect(core.ui);
    currentGain = gain;
    if (currentElement.paused) void Promise.resolve(currentElement.play()).catch(() => {});
    return;
  }
  if (currentSource || themeBuffer) {
    if (currentSource) {
      try { currentSource.stop(); } catch {}
      try { currentSource.disconnect(); } catch {}
      currentSource = null;
    }
    try { currentGain?.disconnect(); } catch {}
    currentGain = null;
    if (themeBuffer) startBufferNode(core, themeBuffer);
  }
}

/** Play the theme on `core.ui`. Resolves once playback has started, or failed to. */
export function playThemeMusic(core: AudioCore): Promise<void> {
  if (!core.ui) return Promise.resolve();
  if (activeCore && activeCore !== core) stopThemeMusic();
  stopFlag = false;
  if (currentMediaSource || currentSource) return Promise.resolve(); // already playing
  activeCore = core;

  const ctx = core.ui.context;
  if (canStream(ctx)) return startStream(core, ctx);

  if (themeBuffer) {
    startBufferNode(core, themeBuffer);
    return Promise.resolve();
  }
  const gen = ++playGen;
  loadPromise ??= loadTheme(core, gen).catch((e: unknown) => {
    loadPromise = null; // the next menu tries again
    if (gen !== playGen || stopFlag) return;
    if (!warned) console.warn("Theme load failed", e);
    warned = true;
  });
  return loadPromise;
}

function startStream(core: AudioCore, ctx: AudioContext): Promise<void> {
  const gen = ++playGen;
  const el = new Audio(themeUrl);
  el.loop = true;
  el.preload = "auto";
  const media = ctx.createMediaElementSource(el);
  const gain = ctx.createGain();
  gain.gain.value = THEME_GAIN;
  media.connect(gain).connect(core.ui);
  currentElement = el;
  currentMediaSource = media;
  currentGain = gain;
  attachHeal(core);

  const fallback = (err: unknown): Promise<void> => {
    if (gen !== playGen || stopFlag) return Promise.resolve();
    clearStreamNodes();
    if (isAutoplayError(err)) {
      // Autoplay blocked outside a user gesture: leave stopFlag false so the next gesture retries cleanly.
      activeCore = null;
      return Promise.resolve();
    }
    // Streaming failed (e.g. custom protocol / media error): fall back seamlessly to fetch() + decodeAudioData().
    if (themeBuffer) {
      startBufferNode(core, themeBuffer);
      return Promise.resolve();
    }
    loadPromise ??= loadTheme(core, gen).catch((e: unknown) => {
      loadPromise = null;
      if (gen !== playGen || stopFlag) return;
      activeCore = null;
      if (!warned) console.warn("Theme load failed", e);
      warned = true;
    });
    return loadPromise;
  };

  if (typeof el.addEventListener === "function") {
    el.addEventListener(
      "error",
      () => {
        if (currentElement !== el || gen !== playGen || stopFlag) return;
        void fallback(new Error("Audio element media error"));
      },
      { once: true },
    );
  }

  try {
    const playing = el.play();
    if (playing && typeof playing.then === "function") {
      streamPending = true;
      return playing
        .then(
          () => {
            streamPending = false;
          },
          (e: unknown) => {
            streamPending = false;
            return fallback(e);
          },
        );
    }
  } catch (e: unknown) {
    streamPending = false;
    return fallback(e);
  }
  return Promise.resolve();
}

async function loadTheme(core: AudioCore, gen: number): Promise<void> {
  const abort = typeof AbortController === "function" ? new AbortController() : null;
  loadAbort = abort;
  try {
    const res = await fetch(themeUrl, abort ? { signal: abort.signal } : undefined);
    if (!res.ok) throw new Error(`Missing theme music (HTTP ${res.status})`);
    const arrayBuffer = await res.arrayBuffer();
    if (gen !== playGen || stopFlag) return;
    const decoded = await core.ui.context.decodeAudioData(arrayBuffer);
    if (gen !== playGen || stopFlag) return;
    themeBuffer = decoded;
    startBufferNode(core, decoded);
  } finally {
    if (loadAbort === abort) loadAbort = null;
  }
}

function startBufferNode(core: AudioCore, buffer: AudioBuffer) {
  if (stopFlag || currentSource) return;
  // The interface's own context, not the world's (`core.ctx`): the bus refuses a node of another context.
  const ctx = core.ui.context;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  // Only set native loop when the decoded length loops whole (audio/buffers.ts); otherwise re-trigger on ended so
  // Chromium never reads a frame past the end on wrap.
  const whole = buffer.length > 0 && buffer.sampleRate > 0 && loopsWhole(buffer.length, buffer.sampleRate);
  src.loop = whole;

  const gain = ctx.createGain();
  gain.gain.value = THEME_GAIN; // Soft background volume

  src.connect(gain).connect(core.ui);
  const startAt = core.uiStart;
  src.start(startAt);
  if (!whole) {
    src.stop(startAt + buffer.duration);
    src.addEventListener(
      "ended",
      () => {
        if (currentSource !== src) return;
        try { src.disconnect(); } catch {}
        try { gain.disconnect(); } catch {}
        currentSource = null;
        currentGain = null;
        if (!stopFlag && activeCore === core && themeBuffer) startBufferNode(core, themeBuffer);
      },
      { once: true },
    );
  }
  currentSource = src;
  currentGain = gain;
  attachHeal(core);
}

export function stopThemeMusic() {
  stopFlag = true;
  playGen++;
  streamPending = false;
  loadAbort?.abort();
  loadAbort = null;
  offHeal?.();
  offHeal = null;
  activeCore = null;
  loadPromise = null;
  if (currentElement) {
    currentElement.pause();
    currentElement.currentTime = 0;
    currentElement.src = "";
    currentElement.load?.();
    currentElement = null;
  }
  if (currentMediaSource) {
    try { currentMediaSource.disconnect(); } catch {}
    currentMediaSource = null;
  }
  if (currentSource) {
    try { currentSource.stop(); } catch {}
    try { currentSource.disconnect(); } catch {}
    currentSource = null;
  }
  // Off the bus too: nothing of the theme is left on it.
  if (currentGain) {
    try { currentGain.disconnect(); } catch {}
    currentGain = null;
  }
  // Release decoded fallback PCM buffer so ~74.5 MB is never pinned while in a match.
  themeBuffer = null;
}
