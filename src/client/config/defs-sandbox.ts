/**
 * The settings that are a match's own (shell.md SH.4: "a rule of the match"):
 * its rules, its bots, its hour, its moon and its weather, the sandbox's
 * clock, and the debug views — what the sandbox panel lists (ui/sandbox-panel.ts
 * takes its rows from here) and the console will name. A change travels as
 * an action (client/match-settings.ts); most start afresh with every match,
 * so every session starts fair, and what is remembered — the weather, the
 * moon, no reloads — is only what a local match is created with.
 */
import { MAX_WIND, PRESET_WIND, WEATHER_KINDS } from "../weather";
import { TIME_PRESETS } from "../sky";
import { BOT_DIFFICULTIES } from "../../sim/content";
import { TEST_PREFIX } from "../../sim/registry";
import { WEATHER_NAME } from "../../ui/weather-format";
import { choice, named, range, toggle, type Row } from "./build";
import type { SettingDef } from "./registry";

const rule = (id: string, group: string, label: string, help: string, remembered = false): Row => ({ id, tab: "sandbox", group, label, help, scope: "match", remembered });
const debug = (id: string, label: string, help: string): Row => ({ id, tab: "debug", group: "Debug views", label, help, remembered: false });

/** The hours the panel's presets name. */
export const HOUR_PRESETS = TIME_PRESETS;

export const SANDBOX_SETTINGS: readonly SettingDef[] = [
  range("timeOfDay", { ...rule("env.hour", "Light", "Hour", "The hour of the day."), min: 0, max: 24, step: 0.25, format: "hour" }),
  range("moonlight", { ...rule("env.moonlight", "Light", "Moonlight", "The moon's light at night: none, and only lamps and fires show the world.", true), min: 0, max: 1, step: 0.05, format: "percent" }),
  choice("weather", {
    ...rule("env.weather", "Weather", "Weather", "The sky's preset; it brings its own wind.", true),
    choices: named(WEATHER_KINDS, WEATHER_NAME),
    sets: Object.fromEntries(WEATHER_KINDS.map((k) => [k, { "env.wind": PRESET_WIND[k] }])),
  }),
  range("weatherIntensity", { ...rule("env.weather_intensity", "Weather", "Intensity", "How much of the weather there is.", true), min: 0, max: 1, step: 0.05, format: "percent" }),
  range("windStrength", { ...rule("env.wind", "Weather", "Wind", "The wind's strength.", true), min: 0, max: MAX_WIND, step: 0.5, format: "speed" }),
  range("windFrom", { ...rule("env.wind_from", "Weather", "Wind from", "The compass bearing the wind comes from.", true), min: 0, max: 359, step: 1, format: "degrees" }),
  choice("slowMotion", {
    ...rule("sandbox.slow_motion", "World", "Slow motion", "The match's clock: whole, half or quarter speed."),
    choices: [
      { value: 1, label: "1×", name: "full" },
      { value: 0.5, label: "½×", name: "half" },
      { value: 0.25, label: "¼×", name: "quarter" },
    ],
  }),
  toggle("godMode", rule("rules.god", "Rules", "God mode", "Nothing hurts you.")),
  toggle("infiniteAmmo", rule("rules.infinite_ammo", "Rules", "Infinite ammo", "And grenades.")),
  toggle("noReloads", rule("rules.no_reloads", "Rules", "No reloads", "Magazines never run dry.", true)),
  toggle("armour", rule("rules.armour", "Rules", "Armour", "From the next spawn.")),
  toggle("friendlyFire", rule("rules.friendly_fire", "Rules", "Friendly fire", "Teammates can hurt each other.")),
  toggle("solidSoldiers", rule("rules.solid_soldiers", "Rules", "Solid soldiers", "Off: soldiers pass through each other.")),
  toggle("buildCaps", rule("rules.build_caps", "Rules", "Building caps", "Off: build as many of each as you like.")),
  choice("botDifficulty", {
    ...rule("bots.difficulty", "Bots", "Difficulty", "How well every bot fights."),
    choices: BOT_DIFFICULTIES.all.filter((d) => !d.id.startsWith(TEST_PREFIX)).map((d) => ({ value: d.id, label: d.name })),
  }),
  toggle("botsAi", rule("bots.think", "Bots", "Bots think", "Off: they stand still.")),
  toggle("botsFire", rule("bots.fire", "Bots", "Bots fire", "Off: they aim, never shoot.")),
  toggle("showHitboxes", debug("debug.hitboxes", "Hitboxes", "Every body's shapes.")),
  toggle("showBulletRays", debug("debug.rays", "Bullet rays", "Each round's line.")),
  toggle("showOcclusion", debug("debug.occlusion", "Occlusion rows", "Sight and lamp shadows.")),
  toggle("showStats", debug("debug.stats", "Frame stats", "Timings, lights, particles.")),
  toggle("showFoeTags", debug("debug.foe_tags", "Enemy tags", "A name and a health bar over enemies in sight, as friends have.")),
];
