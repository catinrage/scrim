/** Keep the engine's live buses in step with the profile without rewriting AudioParams every frame. */
import type { SandboxSettings } from "../client/settings";
import type { AudioCore, Volumes } from "./engine";

export function applyVolumes(core: AudioCore, previous: Volumes, s: Pick<SandboxSettings, "volumeMaster" | "volumeSfx" | "volumeAmbience" | "volumeUi">): void {
  if (previous.master === s.volumeMaster && previous.sfx === s.volumeSfx && previous.ambience === s.volumeAmbience && previous.ui === s.volumeUi) return;
  previous.master = s.volumeMaster;
  previous.sfx = s.volumeSfx;
  previous.ambience = s.volumeAmbience;
  previous.ui = s.volumeUi;
  core.setVolumes(previous);
}
