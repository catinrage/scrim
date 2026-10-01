/**
 * Words for the sandbox panel's Weather group (weather round): the wind's
 * strength on the Beaufort scale, the compass point it comes from, and how
 * heavy a preset is at an intensity. Pure (tests/weather-ui.test.ts).
 */
import type { WeatherKind } from "../client/weather";

/** What each weather preset is called (the sandbox panel's Weather group, the main menu's setup). */
export const WEATHER_NAME: Readonly<Record<WeatherKind, string>> = {
  clear: "Clear",
  windy: "Windy",
  mist: "Mist",
  rain: "Rain",
  storm: "Storm",
  snow: "Snow",
  blizzard: "Blizzard",
};

/** Beaufort scale: the upper bound of each force (m/s) and its name. */
const BEAUFORT: readonly (readonly [number, string])[] = [
  [0.5, "calm"],
  [1.6, "light air"],
  [3.4, "light breeze"],
  [5.5, "gentle breeze"],
  [8, "moderate breeze"],
  [10.8, "fresh breeze"],
  [13.9, "strong breeze"],
  [17.2, "near gale"],
  [20.8, "gale"],
];

/** The Beaufort name of a wind speed (m/s). */
export function beaufort(speed: number): string {
  for (const [upTo, name] of BEAUFORT) if (speed < upTo) return name;
  return "strong gale";
}

const POINTS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"] as const;

/** The 16-point compass name of a bearing (degrees). */
export function compassPoint(bearing: number): string {
  const b = ((bearing % 360) + 360) % 360;
  return POINTS[Math.round(b / 22.5) % 16]!;
}

/** "3.5 m/s · light breeze". */
export const windText = (speed: number): string => `${speed.toFixed(1)} m/s · ${beaufort(speed)}`;

/** "WNW · 292°": where the wind comes from. */
export const windFromText = (bearing: number): string => `${compassPoint(bearing)} · ${Math.round(((bearing % 360) + 360) % 360)}°`;

/** How heavy a preset is at an intensity: "light", "moderate", "heavy" (mist: "thin" … "thick"; clear and windy: a percentage). */
export function intensityText(kind: WeatherKind, k: number): string {
  const pct = `${Math.round(k * 100)} %`;
  if (kind === "clear" || kind === "windy") return pct;
  const words = kind === "mist" ? (["thin", "patchy", "thick"] as const) : (["light", "moderate", "heavy"] as const);
  return `${pct} · ${k < 0.35 ? words[0] : k < 0.7 ? words[1] : words[2]}`;
}

/** The sky in two words, for print: "Light rain", "Thick mist", "Heavy snow"; a preset with no measure is its name ("Clear", "Storm"). */
export function skyText(kind: WeatherKind, k: number): string {
  if (kind !== "mist" && kind !== "rain" && kind !== "snow") return WEATHER_NAME[kind];
  const words = kind === "mist" ? (["Thin", "Patchy", "Thick"] as const) : (["Light", "Moderate", "Heavy"] as const);
  return `${k < 0.35 ? words[0] : k < 0.7 ? words[1] : words[2]} ${WEATHER_NAME[kind].toLowerCase()}`;
}
