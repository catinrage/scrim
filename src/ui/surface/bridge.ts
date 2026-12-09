/**
 * Pure protocol, CSP/document builder, replica-safe state extractors, projection math, and rate limiter
 * for Scrim Surface (`src/ui/surface/`).
 *
 * Strictly zero DOM dependencies so every security boundary (CSP, asset URL rewriting, fog-of-war
 * isolation, SyncTable scoping, worldToScreen projection, rate limits) is directly unit-tested.
 */
import type { VisibilityQuery } from "../../client/visibility";
import { resolveUiRelativePath } from "../../packages/ui";
import { rosterOf } from "../../sim/interest/roster";
import { held } from "../../sim/items/inventory";
import { hpMax } from "../../sim/scripts/tune";
import type { Json } from "../../sim/scripts/types";
import type { SimView } from "../../sim/view";
import type { SurfaceHudSnapshot, SurfaceRadarMap } from "./hud-bridge";

/** Strict Content Security Policy injected at the top of every sandboxed Surface iframe document. */
export const SURFACE_CSP =
  "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline' blob:; img-src blob: data:; font-src blob: data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';";

/** Maximum outgoing client -> server UI events per second and burst. */
export const SURFACE_OUT_RATE = 15;
export const SURFACE_OUT_BURST = 30;
/** Maximum serialized UTF-8 payload size for client -> server events (4 KB). */
export const SURFACE_OUT_PAYLOAD_MAX = 4096;
/** Maximum interactive hit regions tracked simultaneously. */
export const SURFACE_HIT_REGIONS_MAX = 64;
/** Valid custom UI event name shape. */
export const SURFACE_EVENT_RE = /^[a-zA-Z0-9_.:-]{1,64}$/;

export interface SurfaceHitRegion {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface SurfaceSelfSnapshot {
  readonly id: number;
  readonly name: string;
  readonly team: number;
  readonly alive: boolean;
  readonly hp: number;
  readonly hpMax: number;
  readonly armour: number;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly held: string | null;
  readonly ammo: number;
  readonly reserve: number;
  readonly money: number;
  readonly kills: number;
  readonly deaths: number;
}

export interface SurfaceMatchSnapshot {
  readonly mode: string;
  readonly map: string;
  readonly phase: string;
  readonly round: number;
  readonly time: number;
  readonly scores: readonly number[];
}

export interface SurfaceRosterEntry {
  readonly id: number;
  readonly name: string;
  readonly team: number;
  readonly alive: boolean;
  readonly kills: number;
  readonly deaths: number;
  readonly assists: number;
  readonly ping?: number;
  readonly x?: number;
  readonly y?: number;
}

export interface SurfaceCameraState {
  readonly x: number;
  readonly y: number;
  readonly viewHeight: number;
  readonly height: number;
  readonly aspect: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
}

export interface SurfaceScreenPoint {
  readonly x: number;
  readonly y: number;
  readonly visible: boolean;
}

export interface SurfaceUiEvent {
  readonly seq: number;
  readonly tick: number;
  readonly event: string;
  readonly payload: Json;
}

export type HostToFrameMessage =
  | {
      readonly t: "init";
      readonly assets: Readonly<Record<string, string>>;
      readonly tables: Readonly<Record<string, Readonly<Record<string, Json>>>>;
      readonly self: SurfaceSelfSnapshot | null;
      readonly match: SurfaceMatchSnapshot;
      readonly roster: readonly SurfaceRosterEntry[];
      readonly camera: SurfaceCameraState;
      readonly hud?: SurfaceHudSnapshot | null;
      readonly radarMap?: SurfaceRadarMap | null;
      readonly keys?: Readonly<Record<string, string>>;
    }
  | {
      readonly t: "frame";
      readonly self: SurfaceSelfSnapshot | null;
      readonly match: SurfaceMatchSnapshot;
      readonly roster: readonly SurfaceRosterEntry[];
      readonly camera: SurfaceCameraState;
      readonly hud?: SurfaceHudSnapshot | null;
      readonly keys?: Readonly<Record<string, string>>;
    }
  | { readonly t: "table"; readonly table: string; readonly data: Readonly<Record<string, Json>> | null }
  | { readonly t: "event"; readonly event: string; readonly payload: Json }
  | { readonly t: "ping"; readonly id: number };

export type FrameToHostMessage =
  | { readonly t: "ready" }
  | { readonly t: "send"; readonly event: string; readonly payload?: Json }
  | { readonly t: "interactive"; readonly on: boolean }
  | { readonly t: "hitRegions"; readonly rects: readonly SurfaceHitRegion[] }
  | { readonly t: "pointerOut" }
  | { readonly t: "releaseFocus" }
  | { readonly t: "escape" }
  | { readonly t: "pong"; readonly id: number }
  | { readonly t: "error"; readonly message: string };

/** Project a world coordinate (meters) into viewport CSS pixels using the exact Scrim camera formula. */
export function worldToScreenPx(cam: SurfaceCameraState, x: number, y: number, z = 0): SurfaceScreenPoint {
  const height = Math.max(0.2, cam.height);
  const clampedZ = Math.max(0, Math.min(Number.isFinite(z) ? z : 0, height - 0.1));
  const k = height / (height - clampedZ);
  const px = cam.x + (x - cam.x) * k;
  const py = cam.y + (y - cam.y) * k;
  const vh = Math.max(1e-4, cam.viewHeight);
  const vw = Math.max(1e-4, vh * Math.max(1e-4, cam.aspect));
  const u = 0.5 + (px - cam.x) / vw;
  const v = 0.5 + (py - cam.y) / vh;
  return {
    x: u * cam.viewportWidth,
    y: v * cam.viewportHeight,
    visible: Number.isFinite(u) && Number.isFinite(v) && u >= 0 && u <= 1 && v >= 0 && v <= 1,
  };
}

/** Build a replica-safe snapshot of the local player (null when spectating or absent). */
export function buildSelfSnapshot(sim: SimView, localId: number): SurfaceSelfSnapshot | null {
  if (localId < 0) return null;
  const s = sim.soldier(localId);
  if (!s) return null;
  const item = held(s);
  return {
    id: s.id,
    name: s.name,
    team: s.team,
    alive: s.alive,
    hp: s.hp,
    hpMax: hpMax(s),
    armour: s.armour ?? 0,
    x: s.x,
    y: s.y,
    angle: s.aim,
    held: item ? item.def : null,
    ammo: item?.mag ?? 0,
    reserve: item?.reserve ?? 0,
    money: s.money ?? 0,
    kills: s.kills,
    deaths: s.deaths,
  };
}

/** Build a replica-safe snapshot of match mode, map, phase, round, clock, and scores. */
export function buildMatchSnapshot(sim: SimView): SurfaceMatchSnapshot {
  const st = sim.state;
  const ms = st.mode.state as { readonly phase?: unknown; readonly round?: unknown; readonly over?: unknown };
  const phase = typeof ms.phase === "string" ? ms.phase : ms.over === true ? "over" : "live";
  const round = typeof ms.round === "number" && Number.isFinite(ms.round) ? ms.round : 1;
  return {
    mode: st.mode.id,
    map: sim.map.data.def.id,
    phase,
    round,
    time: st.time,
    scores: st.teams.map((t) => t.score),
  };
}

/**
 * Build a strictly replica-safe, fog-of-war-safe player roster.
 * Positions (`x`, `y`) are ONLY attached for the local player, teammates, or enemies visible through `visibility`.
 */
export function buildRosterSnapshot(
  sim: SimView,
  visibility: Pick<VisibilityQuery, "canSeeSoldier">,
  localId: number,
  latency?: ReadonlyMap<number, number> | null,
): readonly SurfaceRosterEntry[] {
  const st = sim.state;
  const local = localId >= 0 ? sim.soldier(localId) : undefined;
  const localTeam = local ? local.team : -1;
  const byId = new Map(st.soldiers.map((s) => [s.id, s] as const));
  const out: SurfaceRosterEntry[] = [];
  for (const row of rosterOf(st)) {
    const body = byId.get(row.id);
    const canRevealPos =
      body !== undefined &&
      body.alive &&
      (body.id === localId || (localTeam >= 0 && body.team === localTeam) || visibility.canSeeSoldier(body.x, body.y, undefined, body.id));
    const ping = latency?.get(row.id);
    out.push({
      id: row.id,
      name: row.name,
      team: row.team,
      alive: row.alive,
      kills: row.kills,
      deaths: row.deaths,
      assists: row.assists,
      ...(ping !== undefined && ping >= 0 ? { ping } : {}),
      ...(canRevealPos ? { x: body.x, y: body.y } : {}),
    });
  }
  return out;
}

const isRecord = (v: unknown): v is Record<string, Json> => v !== null && typeof v === "object" && !Array.isArray(v);

/** Extract merged replicated SyncTables (`public < team < owner`) visible to `localId` from the client replica. */
export function extractSyncTables(sim: SimView, localId: number): Record<string, Record<string, Json>> {
  const bags = sim.state.scripts?.bags;
  if (!bags) return {};
  const local = localId >= 0 ? sim.soldier(localId) : undefined;
  const localTeam = local ? local.team : -1;
  const merged: Record<string, Record<string, Json>> = {};

  const mergeInto = (table: string, entries: unknown): void => {
    if (!isRecord(entries)) return;
    const dst = (merged[table] ??= {});
    for (const [k, v] of Object.entries(entries)) dst[k] = v;
  };

  for (const bag of Object.values(bags)) {
    // 1. Public tables (`$st:<table>`)
    for (const [k, v] of Object.entries(bag.data)) {
      if (k.startsWith("$st:")) mergeInto(k.slice(4), v);
    }
    // 2. Team tables (`$st_t:<team>:<table>`)
    if (localTeam >= 0) {
      const prefix = `$st_t:${localTeam}:`;
      for (const [k, v] of Object.entries(bag.data)) {
        if (k.startsWith(prefix)) mergeInto(k.slice(prefix.length), v);
      }
    }
    // 3. Owner-private tables (`soldiers[localId]["$st_o:<table>"]`)
    if (localId >= 0) {
      const own = bag.soldiers[String(localId)];
      if (own) {
        for (const [k, v] of Object.entries(own)) {
          if (k.startsWith("$st_o:")) mergeInto(k.slice(6), v);
        }
      }
    }
  }
  return merged;
}

interface RawUiEventRec {
  readonly seq: number;
  readonly tick: number;
  readonly event: string;
  readonly payload: Json;
}

function isUiEventRec(v: unknown): v is RawUiEventRec {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  return typeof r.seq === "number" && Number.isFinite(r.seq) && typeof r.tick === "number" && typeof r.event === "string";
}

/** Extract unseen server -> client UI events from replica ring buffers, updating `seenSeq` cursors. */
export function extractUiEvents(sim: SimView, localId: number, seenSeq: Map<string, number>): SurfaceUiEvent[] {
  const bags = sim.state.scripts?.bags;
  if (!bags) return [];
  const local = localId >= 0 ? sim.soldier(localId) : undefined;
  const localTeam = local ? local.team : -1;
  const out: SurfaceUiEvent[] = [];

  const drain = (cursorKey: string, raw: unknown): void => {
    if (!Array.isArray(raw)) return;
    let last = seenSeq.get(cursorKey) ?? 0;
    for (const item of raw) {
      if (!isUiEventRec(item)) continue;
      if (item.seq <= last) continue;
      last = item.seq;
      out.push({ seq: item.seq, tick: item.tick, event: item.event, payload: item.payload ?? null });
    }
    if (last > (seenSeq.get(cursorKey) ?? 0)) seenSeq.set(cursorKey, last);
  };

  for (const [scriptId, bag] of Object.entries(bags)) {
    drain(`${scriptId}:pub`, bag.data.$ui_ev);
    if (localTeam >= 0) drain(`${scriptId}:t${localTeam}`, bag.data[`$ui_ev_t:${localTeam}`]);
    if (localId >= 0) drain(`${scriptId}:o${localId}`, bag.soldiers[String(localId)]?.$ui_ev_o);
  }
  out.sort((a, b) => a.tick - b.tick || a.seq - b.seq);
  return out;
}

/** Rewrite relative `url(...)` references inside a CSS asset to sandboxed `blob:` URLs, blocking external URLs. */
export function rewriteCssUrls(css: string, cssPath: string, assetUrls: ReadonlyMap<string, string>): string {
  return css.replace(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi, (full, _q: string, rawUrl: string) => {
    const trimmed = rawUrl.trim();
    if (trimmed.startsWith("data:") || trimmed.startsWith("blob:")) return full;
    const resolved = resolveUiRelativePath(cssPath, trimmed);
    if (!resolved) return 'url("about:invalid")';
    const mapped = assetUrls.get(resolved);
    return mapped ? `url("${mapped}")` : 'url("about:invalid")';
  });
}

function resolveLocalAssetPath(entryPath: string, rawVal: string): string | null {
  const trimmed = rawVal.trim();
  if (trimmed.startsWith("data:") || trimmed.startsWith("blob:") || trimmed.startsWith("#")) return null;
  let resolved = resolveUiRelativePath(entryPath, trimmed);
  if (!resolved && /\.ts(?:[?#].*)?$/i.test(trimmed)) {
    // Allow `<script src="main.ts">` to resolve seamlessly to transpiled `ui/main.js`.
    resolved = resolveUiRelativePath(entryPath, trimmed.replace(/\.ts(?=[?#]|$)/i, ".js"));
  }
  return resolved;
}

function resolveAttrUrl(entryPath: string, rawVal: string, assetUrls: ReadonlyMap<string, string>): string | null {
  const trimmed = rawVal.trim();
  if (trimmed.startsWith("data:") || trimmed.startsWith("blob:")) return trimmed;
  if (trimmed.startsWith("#")) return trimmed;
  const resolved = resolveLocalAssetPath(entryPath, trimmed);
  if (!resolved) return null;
  return assetUrls.get(resolved) ?? null;
}

/**
 * Prepare a modder's `ui/index.html` for mounting inside `<iframe sandbox="allow-scripts">`:
 * - Strips any existing CSP `<meta>` or `<base>` tags.
 * - When `inlineAssets` is provided (opaque-origin `sandbox="allow-scripts"` iframes cannot fetch parent-origin
 *   `blob:` subresources in Chromium/Electron), inlines local `<link rel="stylesheet">` and `<script src="...">`
 *   directly into `<style>` / `<script>` blocks.
 * - Rewrites remaining relative `src` / `href` attributes to safe asset URLs (neutralizing external URLs).
 * - Injects the locked-down `SURFACE_CSP` meta tag, transparent base CSS, and `window.ScrimUI` runtime first.
 */
export function buildSurfaceDocument(
  entryHtml: string,
  entryPath: string,
  assetUrls: ReadonlyMap<string, string>,
  sdkSource: string,
  inlineAssets?: ReadonlyMap<string, string>,
): string {
  // Remove author-supplied CSP or <base> tags so our strict CSP is authoritative.
  let html = entryHtml
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi, "")
    .replace(/<base\b[^>]*>/gi, "");

  if (inlineAssets && inlineAssets.size > 0) {
    // Inline local `<link rel="stylesheet" href="...">` tags (neutralize non-local stylesheets).
    html = html.replace(/<link\b([^>]*)\/?>/gi, (full, attrs: string) => {
      if (!/\brel\s*=\s*(?:"[^"]*\bstylesheet\b[^"]*"|'[^']*\bstylesheet\b[^']*'|stylesheet\b)/i.test(attrs)) return full;
      const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
      if (!hrefMatch) return "";
      const resolved = resolveLocalAssetPath(entryPath, hrefMatch[1] ?? hrefMatch[2] ?? "");
      const css = resolved ? inlineAssets.get(resolved) : undefined;
      if (css === undefined) return "";
      return `<style>${css.replace(/<\/style/gi, "<\\/style")}</style>`;
    });

    // Inline local `<script src="..."></script>` tags (neutralize external/traversal scripts).
    html = html.replace(/<script\b([^>]*)\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')([^>]*)>\s*<\/script>/gi, (_full, _pre: string, dq?: string, sq?: string) => {
      const resolved = resolveLocalAssetPath(entryPath, dq ?? sq ?? "");
      const js = resolved ? inlineAssets.get(resolved) : undefined;
      if (js === undefined) return "";
      return `<script>${js.replace(/<\/script/gi, "<\\/script")}</script>`;
    });
  }

  // Rewrite remaining `src="..."` and `href="..."` attributes on elements to safe asset URLs.
  html = html.replace(/\b(src|href)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (_full, attr: string, dq?: string, sq?: string) => {
    const rawVal = dq ?? sq ?? "";
    const mapped = resolveAttrUrl(entryPath, rawVal, assetUrls);
    if (mapped === null) return `${attr}=""`;
    return `${attr}="${mapped}"`;
  });

  const safeSdk = sdkSource.replace(/<\/script/gi, "<\\/script");
  const headInject = [
    `<meta http-equiv="Content-Security-Policy" content="${SURFACE_CSP}">`,
    `<style>html,body{background:transparent!important;margin:0;padding:0;width:100%;height:100%;overflow:hidden;user-select:none;}</style>`,
    `<script>${safeSdk}</script>`,
  ].join("\n");

  if (/<head\b[^>]*>/i.test(html)) {
    return html.replace(/<head\b[^>]*>/i, (m) => `${m}\n${headInject}`);
  }
  if (/<html\b[^>]*>/i.test(html)) {
    return html.replace(/<html\b[^>]*>/i, (m) => `${m}\n<head>\n${headInject}\n</head>`);
  }
  return `<!doctype html>\n<html>\n<head>\n${headInject}\n</head>\n<body>\n${html}\n</body>\n</html>`;
}

/** Check if viewport coordinates `(x, y)` fall inside any registered interactive hit rectangle. */
export function hitRegionContains(rects: readonly SurfaceHitRegion[], x: number, y: number): boolean {
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i]!;
    if (r.w > 0 && r.h > 0 && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return true;
  }
  return false;
}

/** Sanitize hit regions received from the untrusted iframe. */
export function cleanHitRegions(raw: unknown): SurfaceHitRegion[] {
  if (!Array.isArray(raw)) return [];
  const out: SurfaceHitRegion[] = [];
  for (const item of raw) {
    if (out.length >= SURFACE_HIT_REGIONS_MAX) break;
    if (item === null || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    if (
      typeof r.x === "number" &&
      typeof r.y === "number" &&
      typeof r.w === "number" &&
      typeof r.h === "number" &&
      Number.isFinite(r.x) &&
      Number.isFinite(r.y) &&
      Number.isFinite(r.w) &&
      Number.isFinite(r.h) &&
      r.w > 0 &&
      r.h > 0
    ) {
      out.push({ x: r.x, y: r.y, w: r.w, h: r.h });
    }
  }
  return out;
}

const textEnc = new TextEncoder();

/** Client-side outgoing UI event rate limiter & payload validator. */
export class UiClientRateLimiter {
  private tokens: number;
  private lastMs: number;

  constructor(
    private readonly ratePerSec = SURFACE_OUT_RATE,
    private readonly burst = SURFACE_OUT_BURST,
  ) {
    this.tokens = burst;
    this.lastMs = 0;
  }

  /** Validate event name, serialize & cap payload at 4 KB UTF-8, and consume 1 token. Returns JSON string or null. */
  take(event: unknown, payload: unknown, nowMs: number): string | null {
    if (typeof event !== "string" || !SURFACE_EVENT_RE.test(event)) return null;
    if (this.lastMs === 0) this.lastMs = nowMs;
    const elapsedSec = Math.max(0, (nowMs - this.lastMs) / 1000);
    this.lastMs = nowMs;
    this.tokens = Math.min(this.burst, this.tokens + elapsedSec * this.ratePerSec);
    if (this.tokens < 1) return null;
    let json: string;
    try {
      json = JSON.stringify(payload === undefined ? null : payload);
    } catch {
      return null;
    }
    if (typeof json !== "string" || textEnc.encode(json).byteLength > SURFACE_OUT_PAYLOAD_MAX) return null;
    this.tokens -= 1;
    return json;
  }
}
