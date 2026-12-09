/**
 * The ui track's client system: the HUD, menus and panels (ui/game-ui.ts,
 * a DOM overlay in #ui) and the sound pings drawn in the world
 * (systems/hud-pings.ts). The event memory (ui/ui-events.ts) runs without a
 * DOM too, so tests can drive it. Registers __scrim.ext.ui.
 */
import { GameUi } from "../../ui/game-ui";
import { UiEvents, type Listener } from "../../ui/ui-events";
import { registerDebug } from "../debug-ext";
import { matchLayer } from "../match-layer";
import type { ClientContext, ClientSystem } from "../system";
import { modeHudOf } from "../looks/mode-huds";
import { keyLabels, NO_KEY_LABELS } from "../../ui/key-labels";
import { sandboxStatus } from "../../ui/format";
import { toolsOn } from "../../sim/teams/modes";
import { spawnPingRings } from "./hud-pings";
import { OwnNoiseRings } from "./own-noise";
import { ownSoldier } from "../../sim/view";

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
      const me = ownSoldier(ctx.sim, ctx.localId);
      return me ? { x: me.x, y: me.y } : null;
    },
    canSee: (x, y, z) => ctx.visibility.canSee(x, y, z),
    canSeeSoldier: (x, y, eyeZ, id) => ctx.visibility.canSeeSoldier(x, y, eyeZ, id),
    // The mode's HUD says whether the local player's own noise is drawn at its true reach (Heist's does).
    get ownNoise() {
      return modeHudOf(ctx.sim.state.mode.id).ownNoise === true;
    },
    // On a server elsewhere the feed says who came and who went.
    get joins() {
      return ctx.remote === true;
    },
  };
}

export function hudSystem(): ClientSystem {
  let events: UiEvents | null = null;
  let ui: GameUi | null = null;
  let rings = 0;
  let playedSec = 0;
  /** The local player's own noise, each ring at its true reach (systems/own-noise.ts). */
  const own = new OwnNoiseRings();
  let offReset: () => void = () => {};
  return {
    name: "hud",
    attach(ctx) {
      events = new UiEvents(ctx.sim, listenerFor(ctx));
      const root = matchLayer();
      // Behind the shell's menus (a backdrop) there is no HUD: no crosshair, no pause, no panel, nothing remembered.
      if (root && !ctx.backdrop) ui = new GameUi(root, ctx, events);
      const ev = events;
      playedSec = 0;
      ctx.hudMirror = {
        feed: () => ev.feed,
        radarGhosts: () => ui?.contacts.ghosts.map((g) => ({ x: g.x, y: g.y, fade: g.fade, team: g.team })) ?? [],
        radarZoom: () => ui?.radar.viewRange ?? (ctx.sim.map.data.def.radarRange ?? 22),
        radarZoomLabel: () => ui?.radar.zoomLabelText ?? `${Math.round(ctx.sim.map.data.def.radarRange ?? 22)} m`,
        radarZoomMode: () => ui?.radar.zoom ?? "near",
        radarSight: () => ui?.radar.lastSight ?? null,
        radarSharedSights: () => ui?.radar.sharedSights ?? [],
        radarSoundPings: () =>
          ctx.sim.rules.soundPings
            ? ev.pings.map((p) => ({ x: p.x, y: p.y, kind: p.kind, progress: Math.min(1, p.age / Math.max(0.01, p.life)), fake: p.fake === true }))
            : [],
        scoreboardOpen: () => ctx.input.isDown("scoreboard") && (ui?.layer ?? "none") === "none",
        keysFade: () => playedSec >= 14,
        keyLabels: () => (ctx.profile ? keyLabels(ctx.profile.bindings()) : NO_KEY_LABELS),
        statusChips: () => sandboxStatus(ctx.settings),
        sandboxKey: () => (!ctx.guest || ctx.admin?.cheats === true) && !ctx.watch && toolsOn(ctx.sim.state),
        briefKey: () => false,
      };
      // A restart takes the rings with it.
      offReset = ctx.sim.events.on("reset", () => {
        own.clear();
        playedSec = 0;
      });
      registerDebug("ui", {
        /** Counters and list sizes of the HUD's event memory. */
        stats: () => ({ ...ev.counts, feed: ev.feed.length, numbers: ev.numbers.length, pings: ev.pings.length, rays: ev.rays.length, rings, ownRings: own.count }),
        feed: () =>
          ev.feed.map((e) => ({ killer: e.killer, victim: e.victim, source: e.source, local: e.local, killerTeam: e.killerTeam, victimTeam: e.victimTeam, assister: e.assister, flashAssist: e.flashAssist, ...(e.note ? { note: e.note } : {}), ...(e.said !== undefined ? { said: e.said } : {}) })),
        /** A soldier's health, armour and life as the HUD shows them (a blow counts when its tracer lands). */
        vitals: (id?: number) => {
          const s = ctx.sim.soldier(id ?? ctx.localId);
          // (Its armour is its side's to know: of anyone else's a client is told none.)
          const armour = s?.armour;
          return s ? { hp: ev.vitals.hp(s), armour: armour === undefined ? 0 : ev.vitals.armour({ id: s.id, hp: s.hp, alive: s.alive, armour }), alive: ev.vitals.alive(s) } : null;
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
        /** The radar's zoom (P cycles it): near, far or the whole map. */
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
        /** The chat box (ui/chat/): to whom it is open (null: shut), the line typed, the lines drawn as text. */
        chat: () => (ui?.chat ? { mode: ui.chat.mode, draft: ui.chat.draft, shown: ui.chat.shownText() } : null),
        /** Open the chat box as its key would ("all", "team"), put a line in it, send it. */
        chatOpen: (mode: "all" | "team") => ui?.chat?.open(mode),
        chatType: (text: string) => ui?.chat?.type(text),
        chatSend: () => ui?.chat?.send(),
      });
    },
    update(ctx, frame) {
      if (!events) return;
      if (!ctx.paused) playedSec += frame.realDt;
      events.update(ctx.paused ? 0 : frame.realDt, frame.dt);
      if (ctx.sim.rules.soundPings) {
        rings += spawnPingRings(ctx.glow, events.newPings);
        own.take(ctx.sim, events.newOwn);
      } else {
        events.newPings.length = 0;
        events.newOwn.length = 0;
      }
      own.update(ctx.paused ? 0 : frame.realDt);
      ui?.update(ctx, frame);
    },
    draw(ctx, frame, out) {
      own.draw(ctx.glow);
      ui?.draw(ctx, frame, out);
    },
    // A new round: the rings, the numbers, the markers and the rays of the round before go; the feed ages out.
    clearRound() {
      events?.clearRound();
      own.clear();
    },
    dispose() {
      offReset();
      own.clear();
      ui?.dispose();
      events?.dispose();
      ui = null;
      events = null;
    },
  };
}
