/**
 * The settings a player finds on the settings page (shell.md SH.4), tab by
 * tab — Video, Audio, Game, Accessibility; the Controls tab's are in
 * defs-controls.ts — in the order the page lists them. All are the player's
 * own and remembered, but the two rules of the match the old page had (the
 * fog of war, the sound pings): what is remembered of those is what a local
 * match is created with, and a change in a match is an action.
 */
import { GRAPHICS_QUALITIES, QUALITY_PARTS, type QualityParts } from "../quality";
import { TEAM_LOOKS } from "../looks/team-looks";
import { CROSSHAIR_COLORS, CROSSHAIR_STYLES, DETAILS, TEAM_PALETTES } from "../settings";
import { TEAMS } from "../../sim/content";
import { WINDOW_MODES, type WindowMode } from "../desktop-api";
import { PLAYER_NAME_MAX } from "../../net/protocol";
import { choice, named, pageRange, pageToggle, range, text, toggle, windowChoice } from "./build";
import { CUSTOM, type SettingDef, type SettingValue } from "./registry";

/** The quality's parts, by the field each is: the settings a preset sets. */
export const QUALITY_SETTINGS: Readonly<Record<keyof QualityParts, string>> = {
  renderScale: "video.scale",
  adaptiveResolution: "video.adaptive",
  bloomQuality: "video.bloom",
  filmGrain: "video.grain",
  lightQuality: "video.lights",
  particleQuality: "video.particles",
  weatherDetail: "video.weather",
};

const presetParts = (parts: QualityParts): Record<string, SettingValue> => Object.fromEntries((Object.keys(QUALITY_SETTINGS) as (keyof QualityParts)[]).map((k) => [QUALITY_SETTINGS[k], parts[k]]));

/** The frame rates a cap may name (0: the display's own). */
export const FRAME_CAPS = [0, 30, 60, 90, 120, 144, 165, 240] as const;

export { WINDOW_MODES, type WindowMode };

export const VIDEO_SETTINGS: readonly SettingDef[] = [
  choice("graphicsQuality", {
    id: "video.quality",
    tab: "video",
    group: "Quality",
    label: "Preset",
    help: "A preset for everything under it. High is the game as it was made.",
    choices: [...named(GRAPHICS_QUALITIES), { value: CUSTOM, label: "Custom" }],
    presets: { low: presetParts(QUALITY_PARTS.low), medium: presetParts(QUALITY_PARTS.medium), high: presetParts(QUALITY_PARTS.high) },
  }),
  range("renderScale", { id: "video.scale", tab: "video", group: "Quality", label: "Resolution", help: "The share of the window's pixels the world is drawn at, at most.", min: 0.5, max: 1, step: 0.05, format: "percent" }),
  toggle("adaptiveResolution", { id: "video.adaptive", tab: "video", group: "Quality", label: "Adaptive resolution", help: "Lowers the resolution while frames run long, and raises it again." }),
  choice("lightQuality", { id: "video.lights", tab: "video", group: "Quality", label: "Lights and shadows", help: "How many lights are drawn at once, each with its shadows.", choices: named(DETAILS) }),
  choice("particleQuality", { id: "video.particles", tab: "video", group: "Quality", label: "Particles", help: "Smoke, dust, sparks and debris alive at once.", choices: named(DETAILS) }),
  choice("weatherDetail", { id: "video.weather", tab: "video", group: "Quality", label: "Weather", help: "How dense the rain and the snow fall.", choices: named(DETAILS) }),
  choice("bloomQuality", { id: "video.bloom", tab: "video", group: "Quality", label: "Bloom", help: "The glow round lamps, fires and muzzle flashes, and how wide it reaches.", choices: named(["off", ...DETAILS]) }),
  toggle("filmGrain", { id: "video.grain", tab: "video", group: "Quality", label: "Film grain", help: "A fine grain over the picture." }),
  toggle("customShaders", { id: "video.custom_shaders", tab: "video", group: "Quality", label: "Custom shaders", help: "Allows custom game packages to run validated post-processing shaders." }),
  choice("fpsCap", {
    id: "video.fps",
    tab: "video",
    group: "Display",
    label: "Frame rate",
    help: "Frames a second at most. Display: as fast as the screen takes them.",
    choices: FRAME_CAPS.map((v) => ({ value: v, label: v === 0 ? "Display" : `${v} fps` })),
  }),
  choice("viewportMode", {
    id: "video.viewport",
    tab: "video",
    group: "Display",
    label: "Viewport",
    help: "How non-16:9 screens frame the 16:9 match arena. Fog-masked fill softly fades darkened static terrain into extra edges with no enemies or combat info outside 16:9; Fit 16:9 frames the 16:9 arena with matte bars.",
    choices: [
      { value: "fill", label: "Fog-masked fill" },
      { value: "fit", label: "Fit 16:9" },
    ],
  }),
  windowChoice({
    id: "video.window",
    tab: "video",
    group: "Display",
    label: "Window",
    help: "A window; the whole screen, without a frame; or the screen as the game's own, which steps aside when another window takes over.",
    value: "windowed",
    choices: named(WINDOW_MODES),
  }),
];

const volume = { min: 0, max: 1, step: 0.01, format: "percent" } as const;

export const AUDIO_SETTINGS: readonly SettingDef[] = [
  range("volumeMaster", { id: "audio.master", tab: "audio", label: "Master", help: "Everything.", preview: "master", ...volume }),
  range("volumeSfx", { id: "audio.effects", tab: "audio", label: "Effects", help: "Shots, steps, blasts and voices in the world.", preview: "sfx", ...volume }),
  range("volumeAmbience", { id: "audio.ambience", tab: "audio", label: "Ambience", help: "The wind, the rain and the air of a place.", preview: "ambience", ...volume }),
  range("volumeUi", { id: "audio.interface", tab: "audio", label: "Interface", help: "The menus' ticks and signals.", preview: "ui", ...volume }),
];

/** A row for each team whose kit the player picks (client/looks/team-looks.ts: its `pick` field). */
const kits = (): SettingDef[] =>
  TEAM_LOOKS.all.flatMap((look) => {
    if (!look.pick) return [];
    const team = TEAMS.find(look.id)?.name ?? look.id;
    return [
      choice(look.pick, {
        id: `game.kit_${look.id}`,
        tab: "game",
        group: "Kit",
        label: team,
        help: `What you wear as one of the ${team}; the team's colour stays on every kit.`,
        choices: look.skins.map((s) => ({ value: s.id, label: s.name })),
        figure: "kit",
      }),
    ];
  });

export const GAME_SETTINGS: readonly SettingDef[] = [
  text("playerName", { id: "game.name", tab: "game", group: "Player", label: "Name", help: "The name you go by on a server. The join screen starts from it.", max: PLAYER_NAME_MAX }),
  range("viewHeight", { id: "game.view", tab: "game", group: "Camera", label: "View", help: "How much of the ground the screen shows, top to bottom of the 16:9 arena. Outside the sandbox (or with fog of war on), zoom-out is capped to the match's own view.", min: 9, max: 26, step: 0.5, format: "tiles" }),
  range("cameraHeight", { id: "game.camera_height", tab: "game", group: "Camera", label: "Height", help: "How high the camera hangs: lower, and walls lean further.", min: 12, max: 34, step: 0.2, format: "metres" }),
  toggle("screenShake", { id: "game.shake", tab: "game", group: "Camera", label: "Camera shake", help: "The camera kicks with shots and blasts." }),
  choice("crosshairStyle", { id: "game.crosshair", tab: "game", group: "Crosshair", label: "Shape", help: "Four ticks round a dot, the ticks alone, or the dot alone.", choices: named(CROSSHAIR_STYLES, { cross: "Cross", open: "Open cross", dot: "Dot" }), figure: "crosshair" }),
  choice("crosshairColor", { id: "game.crosshair_colour", tab: "game", group: "Crosshair", label: "Colour", help: "Its colour over the ground.", choices: named(CROSSHAIR_COLORS) }),
  range("crosshairSize", { id: "game.crosshair_size", tab: "game", group: "Crosshair", label: "Size", help: "How long and how thick its ticks are.", min: 0.75, max: 1.75, step: 0.05, format: "percent" }),
  pageRange("--hud-scale", { id: "game.hud_scale", tab: "game", group: "HUD", label: "HUD scale", help: "The size of everything printed over a match.", value: 1, min: 0.8, max: 1.3, step: 0.05, format: "percent" }),
  toggle("damageNumbers", { id: "game.damage_numbers", tab: "game", group: "HUD", label: "Damage numbers", help: "What a hit took, over the body it took it from." }),
  toggle("hitFlash", { id: "game.hit_flash", tab: "game", group: "HUD", label: "Hit flash", help: "The crosshair lights on a hit." }),
  toggle("netInfo", { id: "game.net_info", tab: "game", group: "HUD", label: "Network information", help: "Frames a second, the ping, and what is lost on the way in and out: small, in a corner." }),
  toggle("customUi", { id: "game.custom_ui", tab: "game", group: "HUD", label: "Custom game UI", help: "Show sandboxed custom game HUD panels shipped in custom packages (Shift+F8 toggles in-match)." }),
  toggle("fogOfWar", { id: "rules.fog", tab: "game", group: "Match", label: "Fog of war", help: "Walls hide what you cannot see. A rule of the match.", scope: "match", remembered: true }),
  toggle("sharedVision", { id: "rules.shared_vision", tab: "game", group: "Match", label: "Shared ally vision", help: "Living allies lift your fog of war and share live sight (Dota style). A rule of the match.", scope: "match", remembered: true }),
  toggle("soundPings", { id: "rules.sound_pings", tab: "game", group: "Match", label: "Sound pings", help: "Rings where unseen shots ring out. A rule of the match.", scope: "match", remembered: true }),
  range("replaysKept", { id: "game.replays_kept", tab: "game", group: "Replays", label: "Replays kept", help: "How many of your last matches are kept as replays; the oldest go. One you keep by hand stays.", min: 0, max: 100, step: 5, format: "number" }),
  ...kits(),
];

export const ACCESS_SETTINGS: readonly SettingDef[] = [
  pageRange("--ui-scale", { id: "access.ui_scale", tab: "access", label: "Interface scale", help: "The size of the menus and their print.", value: 1, min: 0.9, max: 1.15, step: 0.05, format: "percent" }),
  pageToggle("motion", { id: "access.reduce_motion", tab: "access", label: "Reduce motion", help: "Menus change at once and the menu's camera stands still. Off: as the system asks.", value: false }),
  toggle("reduceFlashes", { id: "access.reduce_flashes", tab: "access", label: "Weaker flashes", help: "A flashbang darkens the screen instead of whiting it out; lightning and blasts flash dimly." }),
  choice("teamColours", { id: "access.team_colours", tab: "access", label: "Team colours", help: "Standard, or a palette told apart without red and green.", choices: named(TEAM_PALETTES, { standard: "Standard", safe: "Colour-blind safe" }) }),
  toggle("holdToFire", { id: "access.hold_fire", tab: "access", label: "Hold to fire", help: "A weapon that fires once a press keeps firing while Fire is held." }),
];
