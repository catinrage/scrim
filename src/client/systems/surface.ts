/**
 * Client system hosting Scrim Surface (`src/ui/surface/host.ts`) for custom game packages
 * that ship a `ui/` directory (via downloaded `.scrimpack` or local single-player folder package).
 *
 * - Mounts ONLY when a package supplies `uiFiles` + `uiEntry` (zero cost for stock modes).
 * - Syncs replica-safe self/match/roster snapshots, camera projection, SyncTables, and UI events.
 * - Enforces Shift+F8 emergency toggle, `settings.customUi`, pause/console menu priority, and
 *   complete teardown (iframe removal, MessageChannel close, `blob:` URL revocation) on match end.
 */
import type { PackageUiBundle } from "../../packages/ui";
import { cursorClaimsFor } from "../../ui/cursor-claim";
import {
  buildMatchSnapshot,
  buildRosterSnapshot,
  buildSelfSnapshot,
  extractSyncTables,
  extractUiEvents,
} from "../../ui/surface/bridge";
import { SurfaceHost } from "../../ui/surface/host";
import { GAME_LOG } from "../console/log";
import { matchLayer } from "../match-layer";
import type { ClientContext, ClientSystem } from "../system";

function resolvePackageUi(ctx: ClientContext): PackageUiBundle | null {
  if (ctx.pack?.uiEntry && ctx.pack.uiFiles && ctx.pack.uiFiles.size > 0) {
    return { entry: ctx.pack.uiEntry, files: ctx.pack.uiFiles };
  }
  if (ctx.packageUi && ctx.packageUi.files.size > 0 && ctx.packageUi.files.has(ctx.packageUi.entry)) {
    return ctx.packageUi;
  }
  return null;
}

export function surfaceSystem(): ClientSystem {
  let host: SurfaceHost | null = null;
  let emergencyHidden = false;
  let interactiveCapture = false;
  const seenEvents = new Map<string, number>();
  const claimOwner = {};

  return {
    name: "surface",
    attach(ctx) {
      if (ctx.backdrop) return;
      const uiBundle = resolvePackageUi(ctx);
      if (!uiBundle) return;
      const mount = matchLayer();
      if (!mount || typeof document === "undefined") return;

      const claims = cursorClaimsFor(ctx);
      const offKeys = ctx.input.claimKeys?.((e) => interactiveCapture && e.code !== "Escape") ?? (() => {});

      host = new SurfaceHost(mount, uiBundle, {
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
          // Re-dispatch Escape so the pause menu opens cleanly if nothing else took it.
          window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
        },
        onWarn: (msg) => GAME_LOG.warn(msg, "Surface"),
      });

      const onKeyDown = (e: KeyboardEvent): void => {
        if (e.repeat) return;
        if (e.shiftKey && e.code === "F8") {
          e.preventDefault();
          emergencyHidden = !emergencyHidden;
          host?.setHidden(
            emergencyHidden || ctx.settings.customUi === false,
            emergencyHidden ? "Custom UI hidden (Shift+F8 to show)" : undefined,
          );
          GAME_LOG.note("Surface", emergencyHidden ? "Custom UI hidden (Shift+F8 to restore)." : "Custom UI shown.");
        }
      };
      window.addEventListener("keydown", onKeyDown);

      return () => {
        window.removeEventListener("keydown", onKeyDown);
        offKeys();
        interactiveCapture = false;
        claims.release(claimOwner);
        seenEvents.clear();
        host?.dispose();
        host = null;
      };
    },
    update(ctx) {
      if (!host) return;
      const mount = matchLayer();
      const menuUp =
        ctx.paused ||
        Boolean(mount?.classList.contains("has-screen")) ||
        Boolean(mount?.classList.contains("has-panel")) ||
        Boolean(mount?.classList.contains("has-console"));
      host.setMenuSuppressed(menuUp);

      const settingOff = ctx.settings.customUi === false;
      const wantHidden = emergencyHidden || settingOff;
      if (wantHidden !== host.isHidden) {
        host.setHidden(
          wantHidden,
          emergencyHidden ? "Custom UI hidden (Shift+F8 to show)" : settingOff ? "Custom UI disabled in Settings" : undefined,
        );
      }

      const who = ctx.localId;
      const view = ctx.camera.view();
      const aspect = ctx.aspect();
      const viewportWidth = ctx.input.viewWidth > 0 ? ctx.input.viewWidth : typeof window !== "undefined" ? window.innerWidth : 1280;
      const viewportHeight = ctx.input.viewHeight > 0 ? ctx.input.viewHeight : typeof window !== "undefined" ? window.innerHeight : 720;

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
        },
        typeof performance !== "undefined" ? performance.now() : 0,
      );
    },
    clearRound() {
      seenEvents.clear();
    },
  };
}
