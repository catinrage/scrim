/**
 * Sandboxed Scrim Surface iframe host (`src/ui/surface/host.ts`).
 *
 * Mounts `<iframe sandbox="allow-scripts">` over the WebGL2 canvas (z-index 15: above base HUD,
 * below pause/settings/console), manages sandboxed `blob:` URLs for `ui/` assets (revoked on
 * teardown), bridges SyncTables + typed events + replica snapshots over a dedicated `MessageChannel`,
 * handles transparent pass-through + interactive hit regions + Escape guard, and runs a
 * heartbeat/error watchdog with emergency `Shift+F8` hide/show.
 */
import { mimeForUiPath, type PackageUiBundle } from "../../packages/ui";
import type { Json } from "../../sim/scripts/types";
import {
  buildSurfaceDocument,
  cleanHitRegions,
  hitRegionContains,
  rewriteCssUrls,
  UiClientRateLimiter,
  type FrameToHostMessage,
  type HostToFrameMessage,
  type SurfaceCameraState,
  type SurfaceHitRegion,
  type SurfaceMatchSnapshot,
  type SurfaceRosterEntry,
  type SurfaceSelfSnapshot,
  type SurfaceUiEvent,
} from "./bridge";
import { buildClientSdkScript } from "./client-sdk";
import type { SurfaceHudSnapshot, SurfaceRadarMap } from "./hud-bridge";

/** Minimal URL object-URL API (injectable for headless unit tests). */
export interface BlobUrlApi {
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
}

/** Built sandboxed asset registry ready to load into `<iframe sandbox="allow-scripts">`. */
export interface SurfaceAssetRegistry {
  /** Self-contained HTML document (with local CSS/JS inlined for opaque-origin `sandbox="allow-scripts"`). */
  readonly entryHtml: string;
  /** Blob URL of the entry HTML document. */
  readonly entryUrl: string;
  /** Map of normalized `ui/` path -> safe URL (`data:` for media so opaque-origin iframes can render them). */
  readonly assetUrls: ReadonlyMap<string, string>;
  /** Revoke every `blob:` URL allocated for this match. */
  revokeAll(): void;
}

const dec = new TextDecoder("utf-8");

function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + chunk)));
  }
  return `data:${mime};base64,${btoa(bin)}`;
}

/**
 * Create safe URLs & inline text assets for all files in a `PackageUiBundle`, rewrite CSS `url(...)`
 * references and HTML `src`/`href` attributes, inline local stylesheets/scripts so opaque-origin
 * `<iframe sandbox="allow-scripts">` works seamlessly in Electron & browsers, inject strict CSP + client SDK,
 * and return a `SurfaceAssetRegistry` whose `revokeAll()` releases every created blob URL.
 */
export function createSurfaceAssets(
  bundle: PackageUiBundle,
  sdkSource: string = buildClientSdkScript(),
  urlApi: BlobUrlApi = URL,
): SurfaceAssetRegistry {
  const created: string[] = [];
  const assetUrls = new Map<string, string>();
  const inlineAssets = new Map<string, string>();
  const makeBlobUrl = (data: Uint8Array | string, type: string): string => {
    const part = typeof data === "string" ? data : new Uint8Array(data);
    const url = urlApi.createObjectURL(new Blob([part], { type }));
    created.push(url);
    return url;
  };

  // Pass 1: media/fonts/SVG/JSON/JS. Images/SVG/fonts use `data:` URLs so opaque-origin iframes can load them;
  // JS files are recorded in `inlineAssets` for direct `<script>` inlining.
  const cssEntries: [string, Uint8Array][] = [];
  for (const [path, bytes] of bundle.files) {
    if (path === bundle.entry) continue;
    const lower = path.toLowerCase();
    if (lower.endsWith(".css")) {
      cssEntries.push([path, bytes]);
      continue;
    }
    const mime = mimeForUiPath(path);
    if (lower.endsWith(".js")) {
      inlineAssets.set(path, dec.decode(bytes));
      assetUrls.set(path, makeBlobUrl(bytes, mime));
    } else if (/\.(?:svg|png|webp|jpg|woff2)$/i.test(lower)) {
      assetUrls.set(path, bytesToDataUrl(bytes, mime));
    } else {
      assetUrls.set(path, makeBlobUrl(bytes, mime));
    }
  }

  // Pass 2: CSS files (rewrite relative `url(...)` to Pass 1 data/blob URLs, store for `<style>` inlining).
  for (const [path, bytes] of cssEntries) {
    const rewritten = rewriteCssUrls(dec.decode(bytes), path, assetUrls);
    inlineAssets.set(path, rewritten);
    assetUrls.set(path, makeBlobUrl(rewritten, mimeForUiPath(path)));
  }

  // Pass 3: Entry HTML document with strict CSP + injected `window.ScrimUI` runtime + inlined CSS/JS.
  const entryBytes = bundle.files.get(bundle.entry);
  const rawHtml = entryBytes ? dec.decode(entryBytes) : "";
  const entryHtml = buildSurfaceDocument(rawHtml, bundle.entry, assetUrls, sdkSource, inlineAssets);
  const entryUrl = makeBlobUrl(entryHtml, "text/html; charset=utf-8");

  return {
    entryHtml,
    entryUrl,
    assetUrls,
    revokeAll(): void {
      for (const u of created.splice(0)) {
        try {
          urlApi.revokeObjectURL(u);
        } catch {
          // Already revoked.
        }
      }
      assetUrls.clear();
    },
  };
}

export interface SurfaceHostCallbacks {
  /** Forward a validated, rate-limited UI event (`event`, `payloadJson`) to the authoritative server. */
  readonly onSendToServer: (event: string, payloadJson: string) => void;
  /** Called whenever interactive pointer/keyboard capture state changes (`full` = modal capture, `hit` = hover hit region). */
  readonly onInputCaptureChange: (state: { readonly interactive: boolean; readonly hit: boolean }) => void;
  /** Called when the user presses Escape inside the iframe (guarantees Escape always exits modal / opens pause). */
  readonly onEscape: () => void;
  /** Diagnostic warning callback routed to the game log. */
  readonly onWarn?: (message: string) => void;
}

export interface SurfaceFrameSync {
  readonly self: SurfaceSelfSnapshot | null;
  readonly match: SurfaceMatchSnapshot;
  readonly roster: readonly SurfaceRosterEntry[];
  readonly camera: SurfaceCameraState;
  readonly tables: Readonly<Record<string, Readonly<Record<string, Json>>>>;
  readonly events: readonly SurfaceUiEvent[];
  readonly hud?: SurfaceHudSnapshot | null;
  readonly radarMap?: SurfaceRadarMap | null;
  readonly keys?: Readonly<Record<string, string>>;
}

const HEARTBEAT_MS = 3000;
const HEARTBEAT_MISS_LIMIT = 2;
const ERROR_WINDOW_MS = 5000;
const ERROR_BURST_LIMIT = 20;

export class SurfaceHost {
  readonly root: HTMLElement;
  readonly iframe: HTMLIFrameElement;
  private readonly badge: HTMLElement;
  private readonly assets: SurfaceAssetRegistry;
  private readonly limiter = new UiClientRateLimiter();
  private port: MessagePort | null = null;
  private ready = false;
  private disposed = false;

  private interactive = false;
  private reportedInteractive = false;
  private reportedHit = false;
  private menuSuppressed = false;
  private userHidden = false;
  private watchdogTripped = false;
  private hitRegions: readonly SurfaceHitRegion[] = [];
  private lastPointerX = -1;
  private lastPointerY = -1;

  private lastTablesJson = new Map<string, string>();
  private lastFrameSentMs = 0;
  private pendingInit: SurfaceFrameSync | null = null;

  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private pingSeq = 0;
  private missedPings = 0;
  private errorTimestamps: number[] = [];

  private readonly onPointerMove: (e: PointerEvent) => void;

  constructor(
    mount: HTMLElement,
    bundle: PackageUiBundle,
    private readonly cb: SurfaceHostCallbacks,
    urlApi: BlobUrlApi = URL,
  ) {
    this.assets = createSurfaceAssets(bundle, buildClientSdkScript(), urlApi);

    this.root = document.createElement("div");
    this.root.className = "surface-host";

    this.iframe = document.createElement("iframe");
    this.iframe.className = "surface-frame";
    this.iframe.setAttribute("sandbox", "allow-scripts");
    this.iframe.setAttribute("referrerpolicy", "no-referrer");
    this.iframe.setAttribute("title", "Scrim Custom UI");
    this.iframe.src = typeof window !== "undefined" && window.location && /^https?:|^app:/i.test(window.location.protocol)
      ? new URL("./__surface", window.location.href).href
      : this.assets.entryUrl;

    this.badge = document.createElement("div");
    this.badge.className = "surface-badge";
    this.badge.hidden = true;

    this.root.append(this.iframe, this.badge);
    mount.append(this.root);

    this.iframe.addEventListener("load", this.onFrameLoad);
    this.onPointerMove = (e: PointerEvent) => {
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.syncPointerCapture();
    };
    window.addEventListener("pointermove", this.onPointerMove, { passive: true });
  }

  get isInteractive(): boolean {
    return this.interactive && !this.menuSuppressed && !this.isHidden;
  }

  get isHidden(): boolean {
    return this.userHidden || this.watchdogTripped;
  }

  /** Toggle emergency / settings hide state (shows subtle indicator when manually hidden or tripped). */
  setHidden(hidden: boolean, badgeText?: string): void {
    this.userHidden = hidden;
    if (!hidden && this.watchdogTripped) {
      // Allow the player to unhide manually if they want to retry viewing after a watchdog trip.
      this.watchdogTripped = false;
      this.missedPings = 0;
      this.errorTimestamps.length = 0;
    }
    this.syncVisibility(badgeText);
    if (this.isHidden) this.releaseInteractive();
  }

  /** Suppress iframe pointer/keyboard capture while pause, settings, panel, or console overlays are open. */
  setMenuSuppressed(suppressed: boolean): void {
    if (this.menuSuppressed === suppressed) return;
    this.menuSuppressed = suppressed;
    if (suppressed && this.interactive) this.releaseInteractive();
    this.syncPointerCapture();
  }

  /** Push replica snapshots, SyncTable diffs, and server -> client events to the sandboxed iframe. */
  sync(snap: SurfaceFrameSync, nowMs: number): void {
    if (this.disposed) return;
    if (!this.ready || !this.port) {
      this.pendingInit = snap;
      return;
    }

    // 1. SyncTables diff (only push changed/removed tables).
    const seenTables = new Set<string>();
    for (const [table, data] of Object.entries(snap.tables)) {
      seenTables.add(table);
      const serialized = JSON.stringify(data);
      if (this.lastTablesJson.get(table) !== serialized) {
        this.lastTablesJson.set(table, serialized);
        this.post({ t: "table", table, data });
      }
    }
    for (const prev of [...this.lastTablesJson.keys()]) {
      if (!seenTables.has(prev)) {
        this.lastTablesJson.delete(prev);
        this.post({ t: "table", table: prev, data: null });
      }
    }

    // 2. Server -> client typed events (delivered immediately).
    for (const ev of snap.events) {
      this.post({ t: "event", event: ev.event, payload: ev.payload });
    }

    // 3. Frame snapshot (capped at ~30 Hz to keep structured-clone overhead negligible).
    if (nowMs - this.lastFrameSentMs >= 32) {
      this.lastFrameSentMs = nowMs;
      this.post({
        t: "frame",
        self: snap.self,
        match: snap.match,
        roster: snap.roster,
        camera: snap.camera,
        ...(snap.hud !== undefined ? { hud: snap.hud } : {}),
        ...(snap.keys !== undefined ? { keys: snap.keys } : {}),
      });
    }
  }

  private readonly onFrameLoad = (): void => {
    if (this.disposed || !this.iframe.contentWindow) return;
    if (this.port) return;
    const ch = new MessageChannel();
    this.port = ch.port1;
    this.port.onmessage = (ev: MessageEvent<FrameToHostMessage>) => this.onFrameMessage(ev.data);
    this.port.start();
    try {
      this.iframe.contentWindow.postMessage({ t: "surface:boot", html: this.assets.entryHtml }, "*", [ch.port2]);
    } catch (err) {
      this.cb.onWarn?.(`Surface bridge handshake failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  private onFrameMessage(msg: FrameToHostMessage): void {
    if (this.disposed || !msg || typeof msg !== "object") return;
    switch (msg.t) {
      case "ready": {
        this.ready = true;
        this.missedPings = 0;
        const assetMap: Record<string, string> = {};
        for (const [k, v] of this.assets.assetUrls) assetMap[k] = v;
        const initSnap = this.pendingInit;
        this.pendingInit = null;
        this.lastTablesJson.clear();
        const tablesObj = initSnap?.tables ?? {};
        for (const [k, v] of Object.entries(tablesObj)) this.lastTablesJson.set(k, JSON.stringify(v));
        this.post({
          t: "init",
          assets: assetMap,
          tables: tablesObj,
          self: initSnap?.self ?? null,
          match: initSnap?.match ?? { mode: "", map: "", phase: "live", round: 1, time: 0, scores: [] },
          roster: initSnap?.roster ?? [],
          camera: initSnap?.camera ?? { x: 0, y: 0, viewHeight: 15, height: 20.4, aspect: 16 / 9, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight },
          ...(initSnap?.hud !== undefined ? { hud: initSnap.hud } : {}),
          ...(initSnap?.radarMap !== undefined ? { radarMap: initSnap.radarMap } : {}),
          ...(initSnap?.keys !== undefined ? { keys: initSnap.keys } : {}),
        });
        if (initSnap) {
          for (const ev of initSnap.events) this.post({ t: "event", event: ev.event, payload: ev.payload });
        }
        this.startWatchdog();
        break;
      }
      case "send": {
        const json = this.limiter.take(msg.event, msg.payload, performance.now());
        if (json !== null) this.cb.onSendToServer(msg.event, json);
        break;
      }
      case "interactive": {
        const want = msg.on === true && !this.menuSuppressed && !this.isHidden;
        if (want !== this.interactive) {
          this.interactive = want;
          this.syncPointerCapture();
          if (want) this.iframe.focus();
          else this.returnFocusToWindow();
        }
        break;
      }
      case "hitRegions": {
        this.hitRegions = cleanHitRegions(msg.rects);
        this.syncPointerCapture();
        break;
      }
      case "pointerOut": {
        if (!this.interactive) {
          this.lastPointerX = -1;
          this.lastPointerY = -1;
          this.syncPointerCapture();
          this.returnFocusToWindow();
        }
        break;
      }
      case "releaseFocus": {
        if (!this.interactive) {
          this.returnFocusToWindow();
        }
        break;
      }
      case "escape": {
        this.releaseInteractive();
        this.returnFocusToWindow();
        this.cb.onEscape();
        break;
      }
      case "pong": {
        if (msg.id === this.pingSeq) this.missedPings = 0;
        break;
      }
      case "error": {
        this.noteFrameError(typeof msg.message === "string" ? msg.message.slice(0, 240) : "Unknown UI error");
        break;
      }
    }
  }

  private noteFrameError(message: string): void {
    const now = performance.now();
    this.errorTimestamps.push(now);
    while (this.errorTimestamps.length > 0 && now - this.errorTimestamps[0]! > ERROR_WINDOW_MS) {
      this.errorTimestamps.shift();
    }
    if (this.errorTimestamps.length <= 3) {
      this.cb.onWarn?.(`Custom UI error: ${message}`);
    }
    if (this.errorTimestamps.length >= ERROR_BURST_LIMIT && !this.watchdogTripped) {
      this.tripWatchdog("Custom UI paused (excessive errors — Shift+F8 to retry)");
    }
  }

  private startWatchdog(): void {
    if (this.heartbeatTimer !== null) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => {
      if (this.disposed || !this.ready || this.isHidden) return;
      if (this.missedPings >= HEARTBEAT_MISS_LIMIT) {
        this.tripWatchdog("Custom UI paused (unresponsive — Shift+F8 to retry)");
        return;
      }
      this.missedPings++;
      this.post({ t: "ping", id: ++this.pingSeq });
    }, HEARTBEAT_MS);
  }

  private tripWatchdog(reason: string): void {
    this.watchdogTripped = true;
    this.releaseInteractive();
    this.cb.onWarn?.(reason);
    this.syncVisibility(reason, true);
  }

  private returnFocusToWindow(): void {
    if (typeof document !== "undefined" && document.activeElement === this.iframe) {
      this.iframe.blur();
      if (typeof window !== "undefined") window.focus();
    }
  }

  private releaseInteractive(): void {
    if (!this.interactive) return;
    this.interactive = false;
    this.returnFocusToWindow();
    this.syncPointerCapture();
  }

  private syncVisibility(badgeText?: string, isError = false): void {
    const hidden = this.isHidden;
    this.root.classList.toggle("is-hidden", hidden);
    if (hidden && badgeText) {
      this.badge.textContent = badgeText;
      this.badge.classList.toggle("is-error", isError);
      this.badge.hidden = false;
    } else if (!hidden) {
      this.badge.hidden = true;
    }
    this.syncPointerCapture();
  }

  private syncPointerCapture(): void {
    const blocked = this.menuSuppressed || this.isHidden;
    const interactiveOn = !blocked && this.interactive;
    const hitOn = !blocked && !interactiveOn && this.lastPointerX >= 0 && hitRegionContains(this.hitRegions, this.lastPointerX, this.lastPointerY);
    this.iframe.classList.toggle("is-interactive", interactiveOn);
    this.iframe.classList.toggle("is-hit", hitOn);
    if (interactiveOn !== this.reportedInteractive || hitOn !== this.reportedHit) {
      this.reportedInteractive = interactiveOn;
      this.reportedHit = hitOn;
      this.cb.onInputCaptureChange({ interactive: interactiveOn, hit: hitOn });
    }
  }

  private post(msg: HostToFrameMessage): void {
    if (!this.port || this.disposed) return;
    try {
      this.port.postMessage(msg);
    } catch {
      // Frame unloaded or detached.
    }
  }

  private closePort(): void {
    if (this.port) {
      this.port.onmessage = null;
      this.port.close();
      this.port = null;
    }
    this.ready = false;
  }

  /** Remove the iframe, detach listeners, close the MessageChannel, and revoke every `blob:` URL. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    window.removeEventListener("pointermove", this.onPointerMove);
    this.iframe.removeEventListener("load", this.onFrameLoad);
    this.closePort();
    this.assets.revokeAll();
    this.root.remove();
    this.cb.onInputCaptureChange({ interactive: false, hit: false });
  }
}
