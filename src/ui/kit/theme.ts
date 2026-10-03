/**
 * The main menu's theme (Silent Breach): a loop on the interface's bus (audio/engine.ts `ui`) while the menu is up.
 *
 * The interface's bus lives in an audio context of its own (audio/ui-bus.ts), not the world's (`core.ctx`), and a node
 * can only be connected to nodes of its own context: the theme is decoded and made in the bus's (`core.ui.context`),
 * and started on its clock (`core.uiStart`).
 */
import type { AudioCore } from "../../audio/engine";

// @ts-ignore
import themeUrl from "../../../assets/sounds/theme.mp3";

let themeBuffer: AudioBuffer | null = null;
let loadPromise: Promise<void> | null = null;
let currentSource: AudioBufferSourceNode | null = null;
let currentGain: GainNode | null = null;
let stopFlag = false;
/** A failed load was said in the console (once: the menus after it try again, quietly). */
let warned = false;

/** Play the theme (fetched and decoded the first time). Resolves once it has started, or failed to. */
export function playThemeMusic(core: AudioCore): Promise<void> {
  stopFlag = false;
  if (currentSource) return Promise.resolve(); // already playing

  if (themeBuffer) {
    startNode(core, themeBuffer);
    return Promise.resolve();
  }
  loadPromise ??= loadTheme(core).catch((e: unknown) => {
    loadPromise = null; // the next menu tries again
    if (!warned) console.warn("Theme load failed", e);
    warned = true;
  });
  return loadPromise;
}

async function loadTheme(core: AudioCore): Promise<void> {
  const res = await fetch(themeUrl);
  if (!res.ok) throw new Error(`Missing theme music (HTTP ${res.status})`);
  const arrayBuffer = await res.arrayBuffer();
  themeBuffer = await core.ui.context.decodeAudioData(arrayBuffer);
  if (!stopFlag) startNode(core, themeBuffer);
}

function startNode(core: AudioCore, buffer: AudioBuffer) {
  if (stopFlag || currentSource) return;
  // The interface's own context, not the world's (`core.ctx`): the bus refuses a node of another context.
  const ctx = core.ui.context;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;

  const gain = ctx.createGain();
  gain.gain.value = 0.4; // Soft background volume

  src.connect(gain).connect(core.ui);
  src.start(core.uiStart);
  currentSource = src;
  currentGain = gain;
}

export function stopThemeMusic() {
  stopFlag = true;
  if (currentSource) {
    currentSource.stop();
    currentSource.disconnect();
    currentSource = null;
  }
  // Off the bus too: nothing of the theme is left on it.
  currentGain?.disconnect();
  currentGain = null;
}
