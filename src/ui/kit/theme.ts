import type { AudioCore } from "../../audio/engine";

// @ts-ignore
import themeUrl from "../../../assets/sounds/theme.mp3";

let themeBuffer: AudioBuffer | null = null;
let loadPromise: Promise<void> | null = null;
let currentSource: AudioBufferSourceNode | null = null;
let stopFlag = false;

export function playThemeMusic(core: AudioCore) {
  stopFlag = false;
  if (currentSource) return; // already playing
  
  if (themeBuffer) {
    startNode(core, themeBuffer);
  } else if (!loadPromise) {
    loadPromise = (async () => {
      try {
        const res = await fetch(themeUrl);
        if (!res.ok) throw new Error("Missing theme music");
        const ctx = core.ctx;
        if (!ctx) return;
        const arrayBuffer = await res.arrayBuffer();
        themeBuffer = await ctx.decodeAudioData(arrayBuffer);
        if (!stopFlag) startNode(core, themeBuffer);
      } catch (e) {
        console.warn("Theme load failed", e);
      }
    })();
  }
}

function startNode(core: AudioCore, buffer: AudioBuffer) {
  if (stopFlag || currentSource) return;
  const ctx = core.ctx;
  if (!ctx) return;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  
  const gain = ctx.createGain();
  gain.gain.value = 0.4; // Soft background volume
  
  src.connect(gain).connect(core.ui);
  src.start(core.uiStart);
  currentSource = src;
}

export function stopThemeMusic() {
  stopFlag = true;
  if (currentSource) {
    currentSource.stop();
    currentSource.disconnect();
    currentSource = null;
  }
}
