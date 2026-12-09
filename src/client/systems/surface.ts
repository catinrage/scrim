/**
 * Client system hosting Scrim Surface (`src/ui/surface/host.ts`) for BOTH:
 * - Scrim's 100% Surface Standard Tactical HUD (`std/hud`, for `"scripted"` games, `?surfaceHud=1`, or `match.setHud`), AND
 * - Custom game packages that ship a `ui/` directory (via `.scrimpack` or local folder package, in `"replace"`, `"overlay"`, or `"none"` mode).
 *
 * - Syncs replica-safe self/match/roster/HUD snapshots, static radar map, key labels, camera projection, SyncTables, and UI events.
 * - Suppresses legacy native gameplay HUD DOM (`.is-surface-hud`) whenever Surface owns the HUD while preserving Host Chrome.
 * - Enforces Shift+F8 emergency toggle, `settings.customUi`, pause/console menu priority, and complete teardown on match end.
 */
import type { PackageHudMode, PackageUiBundle } from "../../packages/ui";
import { SCRIPTED_MODE } from "../../sim/teams/mode-scripted";
import { cursorClaimsFor } from "../../ui/cursor-claim";
import {
  buildMatchSnapshot,
  buildRosterSnapshot,
  buildSelfSnapshot,
  extractSyncTables,
  extractUiEvents,
} from "../../ui/surface/bridge";
import { buildHudSnapshot, buildRadarMap, resolveHudConfig, type SurfaceRadarMap } from "../../ui/surface/hud-bridge";
import { SurfaceHost } from "../../ui/surface/host";
import { defaultHudBundle } from "../../ui/surface/std-hud";
import { GAME_LOG } from "../console/log";
import { matchLayer } from "../match-layer";
import type { ClientContext, ClientSystem } from "../system";

function resolvePackageUi(ctx: ClientContext): PackageUiBundle | null {
  if (ctx.pack?.uiEntry && ctx.pack.uiFiles && ctx.pack.uiFiles.size > 0) {
    const uiRefs = ctx.pack.manifest.ui;
    return {
      entry: ctx.pack.uiEntry,
      files: ctx.pack.uiFiles,
      ...(uiRefs?.hud ? { hud: uiRefs.hud } : {}),
      ...(uiRefs?.hideHud ? { hideHud: uiRefs.hideHud } : {}),
      ...(uiRefs?.crosshair !== undefined ? { crosshair: uiRefs.crosshair } : {}),
    };
  }
  if (ctx.packageUi && ctx.packageUi.files.size > 0 && ctx.packageUi.files.has(ctx.packageUi.entry)) {
    return ctx.packageUi;
  }
  return null;
}

const HUD_SECTIONS = ["vitals", "arms", "hint", "status", "respawn", "keys", "radar", "channel", "killfeed", "scoreboard", "matchbar", "banner"] as const;

function forceIframeHud(): boolean {
  return typeof location !== "undefined" && new URLSearchParams(location.search).get("surfaceHud") === "1";
}

function wantsStandardSurfaceHud(ctx: ClientContext): boolean {
  if (ctx.sim.state.mode.id === SCRIPTED_MODE) return true;
  if (forceIframeHud()) return true;
  const bags = ctx.sim.state.scripts?.bags;
  if (bags) {
    for (const bag of Object.values(bags)) {
      if (bag.data.$hud_cfg !== undefined) return true;
    }
  }
  return false;
}

function keyLabelsRecord(ctx: ClientContext): Record<string, string> {
  const out: Record<string, string> = {};
  const map = ctx.hudMirror?.keyLabels();
  if (map) {
    for (const [k, v] of map.entries()) out[k] = v;
  }
  return out;
}

export function surfaceSystem(): ClientSystem {
  let host: SurfaceHost | null = null;
  let pkgBundle: PackageUiBundle | null = null;
  let isDefaultHud = false;
  let radarMap: SurfaceRadarMap | null = null;
  let emergencyHidden = false;
  let interactiveCapture = false;
  const seenEvents = new Map<string, number>();
  const claimOwner = {};

  const mountHost = (ctx: ClientContext, mount: HTMLElement, bundle: PackageUiBundle, claims: ReturnType<typeof cursorClaimsFor>): void => {
    host = new SurfaceHost(mount, bundle, {
      onSendToServer: (event, payloadJson) => {
        ctx.chat?.sendUi(event, payloadJson);
      },
      onInputCaptureChange: ({ interactive, hit }) => {
        interactiveCapture = interactive;
        claims.set(claimOwner, { cursor: interactive || hit, controls: interactive });
      },
      onEscape: () => {
        interactiveCapture = false;
        claims.release(claimOwner);
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
      },
      onWarn: (msg) => GAME_LOG.warn(msg, "Surface"),
    });
  };

  return {
    name: "surface",
    attach(ctx) {
      if (ctx.backdrop) return;
      const mount = matchLayer();
      if (!mount || typeof document === "undefined") return;

      pkgBundle = resolvePackageUi(ctx);
      const wantStd = !pkgBundle && wantsStandardSurfaceHud(ctx);
      radarMap = buildRadarMap(ctx.sim);

      const claims = cursorClaimsFor(ctx);
      const offKeys = ctx.input.claimKeys?.((e) => interactiveCapture && e.code !== "Escape") ?? (() => {});

      if (pkgBundle) {
        isDefaultHud = false;
        mountHost(ctx, mount, pkgBundle, claims);
      } else if (wantStd) {
        isDefaultHud = true;
        mountHost(ctx, mount, defaultHudBundle(), claims);
      }

      const onKeyDown = (e: KeyboardEvent): void => {
        if (e.repeat) return;
        if (e.shiftKey && e.code === "F8" && host) {
          e.preventDefault();
          emergencyHidden = !emergencyHidden;
          host.setHidden(
            emergencyHidden || (!isDefaultHud && ctx.settings.customUi === false),
            emergencyHidden ? "Surface UI hidden (Shift+F8 to show)" : undefined,
          );
          GAME_LOG.note("Surface", emergencyHidden ? "Surface UI hidden (Shift+F8 to restore)." : "Surface UI shown.");
        }
      };
      window.addEventListener("keydown", onKeyDown);

      return () => {
        window.removeEventListener("keydown", onKeyDown);
        offKeys();
        interactiveCapture = false;
        claims.release(claimOwner);
        seenEvents.clear();
        mount.classList.remove("is-surface-hud", "is-no-crosshair", ...HUD_SECTIONS.map((s) => `hud-hide-${s}`));
        host?.dispose();
        host = null;
        pkgBundle = null;
        isDefaultHud = false;
        radarMap = null;
      };
    },
    update(ctx) {
      const mount = matchLayer();
      if (!mount) return;

      // Dynamically mount standard Surface HUD if a script calls `match.setHud(...)` mid-match.
      if (!host && !pkgBundle && wantsStandardSurfaceHud(ctx)) {
        isDefaultHud = true;
        mountHost(ctx, mount, defaultHudBundle(), cursorClaimsFor(ctx));
      }

      const pkgHudCfg = pkgBundle
        ? {
            ...(pkgBundle.hud ? { hud: pkgBundle.hud as PackageHudMode } : {}),
            ...(pkgBundle.hideHud ? { hideHud: pkgBundle.hideHud } : {}),
            ...(pkgBundle.crosshair !== undefined ? { crosshair: pkgBundle.crosshair } : {}),
          }
        : null;
      const cfg = resolveHudConfig(ctx.sim, pkgHudCfg);
      const replaceNative =
        !emergencyHidden &&
        (isDefaultHud || cfg.mode === "replace" || cfg.mode === "none");
      mount.classList.toggle("is-surface-hud", replaceNative);
      mount.classList.toggle("is-no-crosshair", !emergencyHidden && cfg.crosshair === false);
      const hideSet = new Set(cfg.hide);
      for (const sec of HUD_SECTIONS) {
        mount.classList.toggle(`hud-hide-${sec}`, !emergencyHidden && hideSet.has(sec));
      }

      if (!host) return;

      const menuUp =
        ctx.paused ||
        Boolean(mount.classList.contains("has-screen")) ||
        Boolean(mount.classList.contains("has-panel")) ||
        Boolean(mount.classList.contains("has-console"));
      host.setMenuSuppressed(menuUp);

      const settingOff = !isDefaultHud && ctx.settings.customUi === false;
      const wantHidden = emergencyHidden || settingOff || cfg.mode === "none";
      if (wantHidden !== host.isHidden) {
        host.setHidden(
          wantHidden,
          emergencyHidden ? "Surface UI hidden (Shift+F8 to show)" : settingOff ? "Custom UI disabled in Settings" : undefined,
        );
      }

      const who = ctx.localId;
      const view = ctx.camera.view();
      const aspect = ctx.aspect();
      const viewportWidth = ctx.input.viewWidth > 0 ? ctx.input.viewWidth : typeof window !== "undefined" ? window.innerWidth : 1280;
      const viewportHeight = ctx.input.viewHeight > 0 ? ctx.input.viewHeight : typeof window !== "undefined" ? window.innerHeight : 720;

      const mirror = ctx.hudMirror;
      const hudScaleRaw =
        typeof document !== "undefined" && typeof getComputedStyle === "function"
          ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--hud-scale"))
          : 1;
      const hudScale = Number.isFinite(hudScaleRaw) && hudScaleRaw > 0 ? hudScaleRaw : 1;
      const hud = buildHudSnapshot({
        sim: ctx.sim,
        visibility: ctx.visibility,
        localId: who,
        feed: mirror?.feed(),
        radarGhosts: mirror?.radarGhosts(),
        radarZoom: mirror?.radarZoom(),
        radarZoomLabel: mirror?.radarZoomLabel(),
        radarZoomMode: mirror?.radarZoomMode(),
        radarSight: mirror?.radarSight(),
        radarSharedSights: mirror?.radarSharedSights(),
        radarSoundPings: mirror?.radarSoundPings(),
        darkGlare: ctx.settings.reduceFlashes === true,
        hudScale,
        scoreboardOpen: mirror?.scoreboardOpen(),
        keysFade: mirror?.keysFade(),
        sandboxKey: mirror?.sandboxKey(),
        briefKey: mirror?.briefKey(),
        statusChips: mirror?.statusChips(),
        keys: mirror?.keyLabels(),
        pkgHud: pkgHudCfg,
      });

      host.sync(
        {
          self: buildSelfSnapshot(ctx.sim, who),
          match: buildMatchSnapshot(ctx.sim),
          roster: buildRosterSnapshot(ctx.sim, ctx.visibility, who, ctx.latency),
          camera: {
            x: view.x,
            y: view.y,
            viewHeight: view.viewHeight,
            height: view.height,
            aspect,
            viewportWidth,
            viewportHeight,
          },
          tables: extractSyncTables(ctx.sim, who),
          events: extractUiEvents(ctx.sim, who, seenEvents),
          hud,
          radarMap,
          keys: keyLabelsRecord(ctx),
        },
        typeof performance !== "undefined" ? performance.now() : 0,
      );
    },
    clearRound() {
      seenEvents.clear();
    },
  };
}
