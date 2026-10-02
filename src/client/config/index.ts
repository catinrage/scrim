/**
 * The game's settings, registered (client/config/registry.ts): one fixed
 * order whatever imports it first — the settings page's tabs, then the
 * match's own. Everything that reads or writes a setting imports from here.
 */
import { CONTROL_SETTINGS } from "./defs-controls";
import { ACCESS_SETTINGS, AUDIO_SETTINGS, GAME_SETTINGS, VIDEO_SETTINGS } from "./defs-page";
import { SANDBOX_SETTINGS } from "./defs-sandbox";
import { SETTINGS } from "./registry";

SETTINGS.add(...VIDEO_SETTINGS, ...AUDIO_SETTINGS, ...CONTROL_SETTINGS, ...GAME_SETTINGS, ...ACCESS_SETTINGS, ...SANDBOX_SETTINGS);

export * from "./registry";
export { bindId } from "./defs-controls";
export { FRAME_CAPS, QUALITY_SETTINGS, WINDOW_MODES, type WindowMode } from "./defs-page";
export { HOUR_PRESETS } from "./defs-sandbox";
