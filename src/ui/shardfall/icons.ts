/**
 * Shardfall's glyphs (sim/content/shardfall.ts names them: each ability's, each item's, each role's): line drawings
 * on a 24-unit square in the colour of what wears them (`currentColor`), a filled accent where a shape needs mass.
 * Plain SVG markup, nothing fetched.
 */

/** The strokes and fills of each glyph, inside its `<svg>`. */
const GLYPHS: Readonly<Record<string, string>> = {
  // ---- abilities
  blink: `<path d="M4 18 9 13M7 20l5-5"/><circle cx="16" cy="8" r="4.2"/><circle cx="16" cy="8" r="1.6" class="f"/>`,
  veil: `<path d="M4 20c1-7 3-14 8-16 5 2 7 9 8 16-2-2-4-2-5 0-1-2-5-2-6 0-1-2-3-2-5 0Z"/><path d="M9.5 10h.01M14.5 10h.01" stroke-width="2.6"/>`,
  swap: `<path d="M5 8h12l-3-3M19 16H7l3 3"/><circle cx="5" cy="8" r="1.4" class="f"/><circle cx="19" cy="16" r="1.4" class="f"/>`,
  fang: `<path d="M6 3c0 9 2 15 6 18 4-3 6-9 6-18-2 3-4 4-6 4S8 6 6 3Z"/><path d="M12 7v9"/>`,
  flame: `<path d="M12 21c-4 0-6-3-6-6 0-4 4-6 4-11 3 2 4 4 4 6 1-1 2-2 2-4 2 2 2 5 2 9 0 3-2 6-6 6Z"/><path d="M12 21c-2 0-3-1-3-3 0-2 2-3 3-5 1 2 3 3 3 5s-1 3-3 3Z" class="f"/>`,
  flare: `<circle cx="12" cy="12" r="3.2" class="f"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.8 2.8M16.2 16.2 19 19M19 5l-2.8 2.8M7.8 16.2 5 19"/>`,
  dash: `<path d="M3 8h7M2 12h9M3 16h7"/><path d="M13 5c4 0 8 3 8 7s-4 7-8 7c2-2 3-4 3-7s-1-5-3-7Z" class="f"/>`,
  meteor: `<circle cx="15.5" cy="15.5" r="4.5" class="f"/><path d="M3 3l8.5 8.5M7 2l7 7M2 7l7 7"/>`,
  zap: `<path d="M13 2 5 13h6l-1 9 8-11h-6l1-9Z" class="f"/>`,
  probe: `<path d="M3 21 12 12"/><path d="M12 12l3-1 2-4M12 12l1 3 4 2"/><circle cx="18" cy="6" r="1.6" class="f"/><circle cx="18" cy="18" r="1.6" class="f"/>`,
  drop: `<path d="M12 3c3 4 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 3-7 6-11Z"/><path d="M9 15a3 3 0 0 0 3 3"/>`,
  storm: `<path d="M7 15a4 4 0 0 1 0-8 5 5 0 0 1 9.5-1.5A4 4 0 0 1 17 15Z"/><path d="M12 14l-2 4h3l-2 4" stroke-width="2"/>`,
  wisp: `<circle cx="14" cy="10" r="4" class="f"/><path d="M10.5 12.5C8 15 6 15 3 21M12 14c-1 3-1 5 0 7M8 9c-2 0-4 1-5 3"/>`,
  pulse: `<circle cx="12" cy="12" r="2" class="f"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2"/>`,
  flash: `<rect x="8" y="7" width="8" height="13" rx="2"/><path d="M10 7V4h4v3M12 11v5"/><path d="M4 4l2 2M20 4l-2 2" />`,
  moon: `<path d="M15 3a9 9 0 1 0 6 13A7 7 0 0 1 15 3Z" class="f"/><circle cx="9" cy="13" r="1.2"/>`,
  charge: `<circle cx="11" cy="14" r="6"/><path d="M15 9l3-3M17 4l3 3M11 11v3l2 2"/>`,
  gust: `<path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h8"/>`,
  vortex: `<path d="M12 12a2 2 0 1 1 2 2 4 4 0 1 1-4-4 6 6 0 1 1 6 6 8 8 0 1 1-8-8"/>`,
  scream: `<path d="M3 9h3l5-4v14l-5-4H3Z" class="f"/><path d="M15 8c1.5 1 1.5 7 0 8M18 5c3 2 3 12 0 14"/>`,
  lantern: `<path d="M9 5h6M12 2v3M8 8h8l-1 11H9L8 8Z"/><circle cx="12" cy="13.5" r="2.4" class="f"/>`,
  whisper: `<path d="M5 17c-1-4 1-9 6-10s8 2 8 6-4 6-8 6l-4 2Z"/><path d="M9 12h.01M12 12h.01M15 12h.01" stroke-width="2.4"/>`,
  step: `<path d="M8 3c2 0 3 2 3 5s-1 5-3 5-3-2-3-5 1-5 3-5ZM16 11c2 0 3 2 3 5s-1 5-3 5-3-2-3-5 1-5 3-5Z" class="f"/>`,
  eclipse: `<circle cx="12" cy="12" r="7" class="f"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/>`,
  smoke: `<path d="M5 17a3.5 3.5 0 0 1 1-6.9A5 5 0 0 1 15.6 8 4 4 0 0 1 19 17Z"/><path d="M8 20h8"/>`,
  ice: `<path d="M12 2l4 6-4 14-4-14 4-6Z"/><path d="M8 8h8M12 2v20"/>`,
  snowflake: `<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 2 3-2M9 20l3-2 3 2"/>`,
  blizzard: `<path d="M3 7h12a3 3 0 1 0-3-3M3 12h17M3 17h12a3 3 0 1 1-3 3"/><circle cx="19" cy="17" r="1.2" class="f"/><circle cx="20" cy="7" r="1.2" class="f"/>`,
  seed: `<path d="M12 21v-7"/><path d="M12 14c-5 0-7-4-7-8 4 0 7 2 7 8ZM12 12c0-5 3-8 7-8 0 4-2 8-7 8Z" class="f"/>`,
  snare: `<circle cx="12" cy="12" r="7"/><path d="M12 5v3M12 16v3M5 12h3M16 12h3M7 7l2 2M15 15l2 2M17 7l-2 2M9 15l-2 2"/><circle cx="12" cy="12" r="1.6" class="f"/>`,
  grove: `<path d="M12 21v-6M7 21h10"/><path d="M12 3c4 0 6 3 6 6 0 4-3 6-6 6s-6-2-6-6c0-3 2-6 6-6Z"/><path d="M12 7v5M9.5 9.5h5" stroke-width="2"/>`,
  vines: `<path d="M4 21c4-4 4-9 1-13M12 21c0-6 3-9 0-15M20 21c-4-4-4-9-1-13"/><path d="M5 12c2-1 3 0 3 2M12 10c2-1 3 0 3 2M19 12c-2-1-3 0-3 2"/>`,
  barricade: `<rect x="3" y="9" width="18" height="10" rx="1"/><path d="M3 14h18M9 9v5M15 14v5M12 9V4"/>`,
  gear: `<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/><circle cx="12" cy="12" r="7"/>`,
  shield: `<path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5l8-3Z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>`,
  fortress: `<path d="M3 21V9h3v2h3V9h3v2h3V9h3v2h3v10Z"/><path d="M10 21v-5h4v5"/>`,
  sun: `<circle cx="12" cy="12" r="4.2" class="f"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M19.4 4.6l-2.1 2.1M6.7 17.3l-2.1 2.1"/>`,
  heart: `<path d="M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11Z"/><path d="M12 9v6M9 12h6"/>`,
  lance: `<path d="M12 2v16" stroke-width="3.2"/><path d="M8 18h8l-4 4-4-4Z" class="f"/><path d="M7 5l-2-2M17 5l2-2"/>`,
  dawn: `<path d="M3 18h18M6 18a6 6 0 0 1 12 0"/><path d="M12 4v4M5.6 7.6l2 2M18.4 7.6l-2 2M12 14l-2 2h4Z"/>`,
  // ---- items
  rapid: `<path d="M4 7h10M4 12h14M4 17h10"/><path d="M15 5l4 2-4 2M17 15l4 2-4 2" class="f"/>`,
  steady: `<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.2" class="f"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>`,
  vampire: `<path d="M12 21c-3.5 0-6-2.5-6-6 0-4 6-12 6-12s6 8 6 12c0 3.5-2.5 6-6 6Z"/><path d="M9.5 13l1 3 1.5-2 1.5 2 1-3"/>`,
  hollow: `<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><path d="M12 4v4.5M12 15.5V20M4 12h4.5M15.5 12H20"/>`,
  crosshair: `<circle cx="12" cy="9" r="5"/><path d="M12 2v4M12 12v4M5 9h4M15 9h4"/><path d="M8 21l4-5 4 5" class="f"/>`,
  tesla: `<path d="M4 20 10 4l2 8 3-4 5 12" /><circle cx="10" cy="4" r="1.5" class="f"/><circle cx="20" cy="20" r="1.5" class="f"/>`,
  vigor: `<path d="M12 21s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6-8 11-8 11Z" class="f"/>`,
  boot: `<path d="M7 3h5v9l7 3v5H5V8"/><path d="M5 17h14"/><path d="M1 9h3M1 13h3" />`,
  wind: `<path d="M3 9h10a3 3 0 1 0-3-3M3 14h14a3 3 0 1 1-3 3"/><path d="M19 4v4M17 6h4" />`,
  bulwark: `<path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5l8-3Z" class="f"/><path d="M12 6v12" class="cut"/>`,
  colossus: `<circle cx="12" cy="5" r="2.6" class="f"/><path d="M5 10h14M12 10v5M8 21l4-6 4 6M5 10l-1 5M19 10l1 5" stroke-width="2.2"/>`,
  unbroken: `<path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5l8-3Z"/><path d="M8 7l8 10M16 7 8 17" class="cut"/><circle cx="12" cy="12" r="2.5" class="f"/>`,
  hourglass: `<path d="M6 2h12M6 22h12M7 2c0 6 10 6 10 10S7 16 7 22M17 2c0 6-10 6-10 10s10 4 10 10"/><path d="M9 20h6l-3-3Z" class="f"/>`,
  focus: `<path d="M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3Z" class="f"/>`,
  font: `<path d="M12 22a7 7 0 0 0 7-7c0-4-3-6-4-10-2 2-3 3-3 3s-1-1-3-3c-1 4-4 6-4 10a7 7 0 0 0 7 7Z"/><path d="M12 11v7M9 15l3 3 3-3"/>`,
  linger: `<circle cx="12" cy="13" r="8"/><path d="M12 8v5l3 2M9 2h6"/>`,
  archmage: `<path d="M12 2 6 18h12L12 2Z"/><path d="M4 18h16l-2 4H6Z" class="f"/><path d="M11 9l2 2-2 2" />`,
  overflow: `<path d="M5 14c0 4 3 7 7 7s7-3 7-7"/><path d="M5 14h14"/><path d="M8 10c0-2 2-2 2-4M12 9c0-3 2-3 2-6M16 10c0-2 2-2 2-4" />`,
  // ---- roles
  duelist: `<path d="M5 19 19 5M14 5h5v5M9 19l-4 0 0-4"/>`,
  initiator: `<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3" class="f"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/>`,
  controller: `<path d="M4 15a4 4 0 0 1 .6-8A6 6 0 0 1 16 6a4.5 4.5 0 0 1 3 9Z" class="f"/><path d="M6 19h12"/>`,
  sentinel: `<path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5l8-3Z"/><path d="M12 7v10M8 11h8"/>`,
  // ---- the shard
  shard: `<path d="M12 1 18 9l-6 14L6 9Z" class="f"/><path d="M6 9h12M12 1v22" class="cut"/>`,
};

/** Glyph `name` as an inline SVG (the shard's when there is no such glyph), `size` px square. */
export function glyph(name: string, size = 24): string {
  const inner = GLYPHS[name] ?? GLYPHS.shard!;
  return `<svg class="sf-glyph" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${inner}</svg>`;
}
export const hasGlyph = (name: string): boolean => name in GLYPHS;
