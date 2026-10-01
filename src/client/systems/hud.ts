/**
 * The ui track's client system: the HUD, menus and panels (ui/game-ui.ts,
 * a DOM overlay in #ui) and the sound pings drawn in the world
 * (systems/hud-pings.ts). The event memory (ui/ui-events.ts) runs without a
 * DOM too, so tests can drive it. Registers __scrim.ext.ui.
 */
import { GameUi } from "../../ui/game-ui";
import { UiEvents, type Listener } from "../../ui/ui-events";
import { registerDebug } from "../debug-ext";
import type { ClientContext, ClientSystem } from "../system";
import { spawnPingRings } from "./hud-pings";

/** What the pings ask of the game: the local ear and eye. */
export function listenerFor(ctx: ClientContext): Listener {
  return {
    get localId() {
      return ctx.localId;
    },
    // Sound pings are the match's rule (`rules.soundPings`), not this client's to switch.
    get soundPings() {
      return ctx.sim.rules.soundPings;
    },
    ear() {
      const me = ctx.sim.soldier(ctx.localId);
      return me ? { x: me.x, y: me.y } : null;
    },
    canSee: (x, y, z) => ctx.visibility.canSee(x, y, z),
    canSeeSoldier: (x, y, eyeZ, id) => ctx.visibility.canSeeSoldier(x, y, eyeZ, id),
  };
}

export function hudSystem(): ClientSystem {
  let events: UiEvents | null = null;
  let ui: GameUi | null = null;
  let rings = 0;
  return {
    name: "hud",
    attach(ctx) {
      events = new UiEvents(ctx.sim, listenerFor(ctx));
      const root = typeof document === "undefined" ? null : document.getElementById("ui");
      // Behind the shell's menus (a backdrop) there is no HUD: no crosshair, no pause, no panel, nothing remembered.
      if (root && !ctx.backdrop) ui = new GameUi(root, ctx, events);
      const ev = events;
      registerDebug("ui", {
        /** Counters and list sizes of the HUD's event memory. */
        stats: () => ({ ...ev.counts, feed: ev.feed.length, numbers: ev.numbers.length, pings: ev.pings.length, rays: ev.rays.length, rings }),
        feed: () =>
          ev.feed.map((e) => ({ killer: e.killer, victim: e.victim, source: e.source, local: e.local, killerTeam: e.killerTeam, victimTeam: e.victimTeam, assister: e.assister, flashAssist: e.flashAssist })),
        /** A soldier's health, armour and life as the HUD shows them (a blow counts when its tracer lands). */
        vitals: (id?: number) => {
          const s = ctx.sim.soldier(id ?? ctx.localId);
          return s ? { hp: ev.vitals.hp(s), armour: ev.vitals.armour(s), alive: ev.vitals.alive(s) } : null;
        },
        /** The crosshair's drawn gap and the spread's gap it eases toward (px). */
        crosshairGap: () => ui?.crosshair.currentGap ?? -1,
        crosshairTarget: () => ui?.crosshair.targetGap ?? -1,
        /** The hip ring's drawn radius and the one it eases toward (px; 0: none — an unscoped sniper's). */
        crosshairRing: () => ui?.crosshair.currentRing ?? -1,
        crosshairRingTarget: () => ui?.crosshair.targetRing ?? -1,
        /** Which menu is up: none, pause, settings, panel. */
        layer: () => ui?.layer ?? "none",
        /** Open a menu as its key would (pause, panel, back). */
        key: (k: "pause" | "panel" | "back") => ui?.key(k),
        /** The radar's last line-of-sight cast: origin and reach per direction. */
        radarSight: () => ui?.radar.lastSight ?? null,
        /** The radar's zoom (M cycles it): near, far or the whole map. */
        radarZoom: () => ui?.radar.zoom ?? null,
        /** What the radar showed last frame: enemies the team sees, last-seen marks (fade 1 → 0), friends (ui/radar-contacts.ts); each one's team. */
        radarContacts: () =>
          ui
            ? {
                enemies: ui.contacts.enemies.map((b) => ({ x: b.x, y: b.y, team: b.team })),
                ghosts: ui.contacts.ghosts.map((g) => ({ x: g.x, y: g.y, fade: g.fade, team: g.team })),
                friends: ui.contacts.friends.length,
                friendTeams: ui.contacts.friends.map((b) => b.team),
              }
            : null,
        /** The radar's whiteout: the afterimage showing, and its bloom (--glare) now (ui/radar-glare.ts). */
        radarGlare: () => (ui ? { afterimage: ui.radar.glare.afterimage, glare: Number(ui.radar.root.style.getPropertyValue("--glare") || 0) } : null),
        /** What the debug views drew last frame. */
        debug: () => ({ ...(ui?.debug.last ?? {}) }),
      });
    },
    update(ctx, frame) {
      if (!events) return;
      events.update(ctx.paused ? 0 : frame.realDt, frame.dt);
      if (ctx.sim.rules.soundPings) rings += spawnPingRings(ctx.glow, events.newPings);
      else events.newPings.length = 0;
      ui?.update(ctx, frame);
    },
    draw(ctx, frame, out) {
      ui?.draw(ctx, frame, out);
    },
    dispose() {
      ui?.dispose();
      events?.dispose();
      ui = null;
      events = null;
    },
  };
}
