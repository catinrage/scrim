/**
 * The kit's screens over a match (docs/plan/milestones/shell.md SH.4, SH.6):
 * the pause menu (ui/pause), the settings page (ui/settings), the team menu
 * (ui/team-menu.ts: a side, or spectate — the pause menu's Team, or its own
 * key), the game's brief (ui/mode-brief.ts: its own key, or by itself the
 * first time a game is played) and the way on from a match's end
 * (ui/results.ts, on the mode's banner: ui/mode-hud.ts).
 * Each keeps its focus in a model; one set of devices (ui/kit/nav.ts
 * `NavDevices`) gives them the keyboard's and the gamepad's actions while one
 * of them is up — heard before the game's own input, so a menu's key is never
 * also the game's. Their sounds play on the page's audio engine, on its
 * interface bus: heard while the match — and its sound — is paused.
 *
 * Behind the pause menu, the team menu, the brief and a result at the centre the frame is held: out of
 * focus and dimmed by the post chain itself (`hold`: PostParams.hold), eased
 * on real time — and the HUD, which is drawn over the frame, steps back. Not
 * behind the settings, where a change is to be seen.
 *
 * The pause menu's Quit asks first (ui/quit-ask.ts): the question over the
 * menu takes its devices until it is answered, and goes with the menu.
 *
 * Which layer is up is the HUD's (ui/game-ui.ts, ui/layers.ts): it tells
 * this as a layer comes and goes (`show`), and this asks for another through
 * `MatchScreensHost`.
 */
import { levelsOf, Previews } from "../audio/previews";
import type { SettingsHost } from "../client/config/host";
import { canQuit, desktopBridge, quitApp } from "../client/desktop-bridge";
import { giveAddresses, publicAddress } from "../client/join/host";
import type { ClientContext } from "../client/system";
import type { InputSource } from "../core/input";
import { modeById } from "../sim/teams/modes";
import { NavDevices, type NavAction, type NavDevice } from "./kit/nav";
import { UiSounds } from "./kit/sounds";
import { nextLayer, type Layer } from "./layers";
import { MatchBriefs } from "./brief-gate";
import { BriefScreen } from "./mode-brief";
import type { ModeHudView } from "./mode-hud";
import { initialPause, pauseEntries, reducePause, type PauseAction, type PauseEntry, type PauseEntryId, type PauseState } from "./pause/model";
import { copyText } from "./pause/hosting";
import { PauseView } from "./pause/view";
import { QuitConfirm } from "./quit-ask";
import { initialResults, reduceResults, resultOptions, sameOptions, type ResultChoice, type ResultOption, type ResultsAction, type ResultsState } from "./results";
import { voteHotkeyIndex } from "./results/map-vote";
import { bugReportExporter } from "./settings/bug-report";
import { videoFacts } from "./settings/gpu";
import { SettingsScreen } from "./settings/screen";
import { TeamMenu } from "./team-menu";

/**
 * How far the frame is held behind a layer (PostParams.hold: out of focus and dimmed) — whole or not at all: part of
 * the way it is a sharp frame and a soft one over each other, which reads as a haze, not as depth — and how fast it
 * gets there (1/s, real time).
 */
const HOLD = { held: 1, rate: 9 } as const;
/** The layers that are the kit's screens: their focus is a model's, their devices `NavDevices`. */
const KIT_LAYERS: ReadonlySet<Layer> = new Set(["pause", "settings", "results", "team", "brief"]);

/** Is `layer` one of the kit's screens? */
export const isKitLayer = (layer: Layer): boolean => KIT_LAYERS.has(layer);

/** What the screens ask of the HUD that shows them. */
export interface MatchScreensHost {
  /** The layer that is up. */
  layer(): Layer;
  setLayer(layer: Layer): void;
  /** The match again: a new one in its place (in place, where the page has no session). */
  restartMatch(): void;
}

export interface MatchScreensOptions {
  /** The page's settings, live. */
  readonly profile: SettingsHost;
  /** The mode's HUD: its banner carries the way on from a match's end. */
  readonly mode: ModeHudView;
  /** The shot harness's page: nothing of the menus animates. */
  readonly still: boolean;
}

export class MatchScreens {
  /** The pause menu: its entries here, its state, its view. */
  private readonly entries: readonly PauseEntry[];
  private pauseState: PauseState = initialPause();
  private readonly pauseView: PauseView;
  /** "Quit Scrim?", asked over the pause menu before the app closes. */
  private readonly quitting: QuitConfirm;
  /** The addresses to give, in a game the page hosts (each with its port; none: it hosts none). */
  private readonly addresses: readonly string[];
  /** True when the match runs live on a server (hosted or remote) and does not pause behind the overlay. */
  private readonly live: boolean;
  /** The settings page: built when first asked for. */
  private settings: SettingsScreen | null = null;
  /** The team menu (null: the player has no server to ask — a replay). */
  private readonly team: TeamMenu | null;
  /** The layer the team menu was opened from: its way back (the pause menu, or the match). */
  private teamFrom: Layer = "none";
  /** The game's brief: its screen (its devices are these), and which it is, when it comes up and its key. */
  private readonly brief: BriefScreen;
  readonly briefs: MatchBriefs;
  /** The way on from the match's end: which of its options has the focus (this match's, kept through a pause). */
  private results: ResultsState = initialResults();
  /**
   * What the match's end offers here (ui/results.ts `resultOptions`): play again, the replay and the way out — on a
   * server elsewhere its replay to download, and the way out —, asked afresh as the results come up and while they
   * show (a match's tape may have been lost since; a download moves on).
   */
  private options: readonly ResultOption[] = [];
  private readonly nav: NavDevices;
  private readonly sounds: UiSounds;
  private readonly previews: Previews;
  /** How far the frame is held behind the layer that is up, eased (0: not at all). */
  private held = 0;
  /** Gives the game's input its keys back. */
  private readonly offClaim: () => void;

  constructor(
    private readonly root: HTMLElement,
    private readonly ctx: ClientContext,
    private readonly o: MatchScreensOptions,
    private readonly host: MatchScreensHost,
  ) {
    const session = ctx.host;
    this.sounds = new UiSounds(() => ctx.audio ?? null);
    this.previews = new Previews(() => ctx.audio ?? null);
    // A game the page hosts: the addresses to give stand beside the pause menu's list (ui/pause/hosting.ts).
    const hosted = session?.hosting ?? null;
    this.live = ctx.remote === true || hosted !== null;
    // Team where the player may change sides, Restart where the match is the page's own or this client is host/operator, Main menu where the page has one to go back to, Quit where it can close the app.
    const team = ctx.team && !ctx.watch ? ctx.team : null;
    const canRestart = ctx.remote !== true || (ctx.guest !== true && (hosted !== null || ctx.admin != null));
    this.entries = pauseEntries({ menu: session?.menu === true, quit: canQuit(), restart: canRestart, team: team !== null, live: this.live });
    this.team = team
      ? new TeamMenu(root, ctx, {
          back: () => host.setLayer(this.teamFrom === "pause" ? "pause" : "none"),
          done: () => host.setLayer("none"),
          sound: (sound) => this.sounds.play(sound),
        })
      : null;
    this.brief = new BriefScreen(root, { close: () => host.setLayer("none"), sound: (sound) => this.sounds.play(sound) });
    this.briefs = new MatchBriefs(ctx.watch ? null : ctx.sim.state.mode.id, o, {
      screen: this.brief,
      bindings: () => o.profile.bindings(),
      layer: () => host.layer(),
      toggle: () => {
        const next = nextLayer(host.layer(), "brief");
        this.opening(next);
        host.setLayer(next);
      },
    });
    const pubAddr = hosted && hosted.upnp === "mapped" ? publicAddress(hosted) : null;
    const lanAddresses = hosted ? giveAddresses(hosted) : [];
    this.addresses = pubAddr ? [pubAddr, ...lanAddresses] : lanAddresses;
    this.pauseView = new PauseView(
      root,
      this.entries,
      {
        place: ctx.sim.map.data.def.name,
        game: modeById(ctx.sim.state.mode.id).name,
        live: this.live,
        ...(hosted ? { hosting: { addresses: lanAddresses, port: hosted.port, ...(pubAddr ? { publicAddress: pubAddr } : {}), ...(hosted.upnp ? { upnp: hosted.upnp } : {}) } } : {}),
      },
      (a) => this.pauseAct(a),
    );
    this.quitting = new QuitConfirm({
      quit: quitApp,
      sound: (sound) => this.sounds.play(sound),
      grab: () => this.nav.device !== "pointer",
      closed: () => this.pauseView.render(this.pauseState),
      page: this.pauseView.root,
    });
    this.pauseView.root.append(this.quitting.modal.root);
    this.offer();
    this.nav = new NavDevices({
      act: (action) => this.navAct(action),
      device: (device) => this.setDevice(device),
      // (While the settings page waits for a key to bind, the keys are its alone.)
      live: () => isKitLayer(host.layer()) && this.settings?.capturing !== true,
      // Escape over the results is the game's own: it pauses (the gamepad's B leaves them where they are).
      // (And what is typed on a line of the settings page is the line's.)
      takes: (action, device) => !(host.layer() === "results" && action === "back" && device === "keys") && !(device === "keys" && this.settings?.typing === true),
    });
    // A screen's key — and every key while one is waited for to be bound, or typed on a line — is not the game's, however it reached the page.
    this.offClaim =
      ctx.input.claimKeys?.((e) => {
        if (host.layer() === "results") {
          const vote = ctx.vote?.current;
          if (vote && vote.winner === undefined) {
            const idx = voteHotkeyIndex(e, vote.candidates.length);
            if (idx >= 0) {
              if (ctx.vote?.cast(idx)) this.sounds.play("confirm");
              return true;
            }
          }
        }
        return (isKitLayer(host.layer()) && (this.settings?.capturing === true || this.settings?.typing === true)) || this.nav.claims(e);
      }) ?? (() => {});
  }

  /** "Quit Scrim?" is asked over the pause menu (tests). */
  get quitAsked(): boolean {
    return this.quitting.open;
  }

  /** How far the frame is held now (PostParams.hold). */
  get hold(): number {
    return this.held;
  }

  /**
   * A layer is about to come up by a key or a button, not by the pointer: if it is one of the kit's screens opening,
   * that device is the one in hand (the pointer, once it moves).
   */
  opening(next: Layer): void {
    if (isKitLayer(next) && !isKitLayer(this.host.layer())) this.nav.wake();
  }

  /** The layer changed from `before` to `layer`: the screens come and go with it. */
  show(layer: Layer, before: Layer): void {
    if (layer === "pause") {
      // Back from its settings the menu is where it was left; opened afresh, on Resume.
      if (before !== "settings") this.pauseState = initialPause();
      this.pauseView.setDevice(this.nav.device);
      this.pauseView.show(this.o.still);
      this.pauseView.render(this.pauseState);
    } else {
      this.quitting.hide();
      this.pauseView.hide();
    }
    if (layer === "settings") {
      const settings = (this.settings ??= this.makeSettings());
      settings.setDevice(this.nav.device);
      settings.show();
    } else this.settings?.hide();
    if (layer === "team") {
      // (Its way back is to whence it came: the pause menu, or the match.)
      if (before !== "team") this.teamFrom = before;
      this.team?.setDevice(this.nav.device);
      if (before !== "team") this.team?.show();
    } else this.team?.hide();
    if (layer === "brief") this.brief.setDevice(this.nav.device);
    else this.brief.hide();
    if (layer === "results" && before !== "results") this.offer();
    this.o.mode.showActions(layer === "results");
    // (Back from the pause menu the way on is where it was left.)
    if (layer === "results" && before !== "results") this.o.mode.setActionFocus(this.results.focus, this.nav.device !== "pointer");
  }

  /** Once a frame: the devices (the keyboard's actions come as they are pressed; a gamepad's here), and the hold's easing on real time. */
  update(input: Pick<InputSource, "pressed">, realDt: number): void {
    // The game's brief: its key, or by itself the first time the game is played, once the match is on screen.
    this.briefs.update(input.pressed("brief"), this.ctx.host?.screen === "playing", realDt);
    this.nav.update(input, realDt);
    this.settings?.update();
    this.team?.update();
    // (A download under way says how far it is; an active end-of-match map vote updates live on the Results banner.)
    if (this.host.layer() === "results") {
      this.offer();
      const vote = this.ctx.vote;
      this.o.mode.renderVote(vote?.current ?? null, (choice) => {
        if (vote?.cast(choice)) this.sounds.play("confirm");
      });
    } else {
      this.o.mode.renderVote(null);
    }
    const to = this.holdFor(this.host.layer());
    this.held = this.o.still ? to : this.held + (to - this.held) * Math.min(1, realDt * HOLD.rate);
    if (Math.abs(to - this.held) < 0.004) this.held = to;
  }

  dispose(): void {
    this.offClaim();
    this.nav.dispose();
    this.settings?.dispose();
    this.settings = null;
  }

  /** A device's action, for the screen that is up. */
  private navAct(action: NavAction): void {
    const layer = this.host.layer();
    if (layer === "pause") {
      if (!this.quitting.act(action)) this.pauseAct({ type: "nav", action });
    }
    else if (layer === "settings") this.settings?.act(action);
    else if (layer === "results") this.resultsAct({ type: "nav", action });
    else if (layer === "team") this.team?.act(action);
    else if (layer === "brief") this.brief.act(action);
  }

  private setDevice(device: NavDevice): void {
    this.pauseView.setDevice(device);
    this.settings?.setDevice(device);
    this.team?.setDevice(device);
    this.brief.setDevice(device);
  }

  private pauseAct(action: PauseAction): void {
    if (this.host.layer() !== "pause" || this.quitting.open) return;
    const step = reducePause(this.pauseState, action, this.entries, this.pauseView.extras);
    this.pauseState = step.state;
    this.pauseView.render(step.state);
    for (const effect of step.effects) {
      if (effect.type === "sound") this.sounds.play(effect.sound);
      else if (effect.type === "copy") this.copy(effect.index);
      else this.choose(effect.entry);
    }
  }

  /** The address at `index` goes to the clipboard, and its row says whether it did. */
  private copy(index: number): void {
    const address = this.addresses[index];
    if (address === undefined) return;
    void copyText(address).then((ok) => this.pauseView.copied(index, ok));
  }

  /** What an entry of the pause menu does. */
  private choose(entry: PauseEntryId): void {
    switch (entry) {
      case "resume":
        return this.host.setLayer("none");
      case "settings":
        return this.host.setLayer("settings");
      case "team":
        return this.host.setLayer("team");
      case "restart":
        return this.host.restartMatch();
      case "leave":
        return this.ctx.host?.leave();
      case "quit":
        // Asked first: the app closes on its answer.
        return this.quitting.show(true);
    }
  }

  private resultsAct(action: ResultsAction): void {
    if (this.host.layer() !== "results") return;
    const step = reduceResults(this.results, action, this.options);
    this.results = step.state;
    this.o.mode.setActionFocus(step.state.focus, this.nav.device !== "pointer");
    for (const effect of step.effects) {
      if (effect.type === "sound") this.sounds.play(effect.sound);
      else this.chooseResult(effect.option);
    }
  }

  /** The way on from the match's end, as it stands now: offered under the mode's banner where the page has a menu to go back to. */
  private offer(): void {
    const session = this.ctx.host;
    if (!session?.menu) return;
    const replays = session.replays;
    const options = resultOptions({
      remote: this.ctx.remote === true,
      canWatch: replays?.can === true,
      watching: replays?.watching === true,
      canPlayAgain: replays?.canPlayAgain === true,
      canDownload: replays?.canDownload === true,
      downloaded: replays?.downloaded ?? null,
    });
    if (sameOptions(options, this.options)) return;
    this.options = options;
    this.results = { focus: Math.min(this.results.focus, options.length - 1) };
    this.o.mode.offer(options, { point: (option) => this.resultsAct({ type: "point", option }), press: (option) => this.resultsAct({ type: "press", option }) });
    this.o.mode.setActionFocus(this.results.focus, false);
  }

  /** What a way on does: the session's own (client/session; its replays: client/session/replays.ts). */
  private chooseResult(option: ResultChoice): void {
    const session = this.ctx.host;
    switch (option) {
      case "again":
        return this.host.restartMatch();
      case "watch":
        return void session?.replays?.watch();
      case "play":
        return void session?.replays?.playAgain();
      case "download":
        return void session?.replays?.download?.();
      case "leave":
        return void session?.leave();
    }
  }

  /** The settings page, over the match: the same one the main menu opens (ui/settings). */
  private makeSettings(): SettingsScreen {
    const exportReport = bugReportExporter(this.o.profile, videoFacts);
    return new SettingsScreen(this.root, {
      profile: this.o.profile,
      sounds: this.sounds,
      back: this.live ? "Match live" : "Paused",
      mark: `§ ${String(this.entries.findIndex((e) => e.id === "settings") + 1).padStart(2, "0")}`,
      desktop: desktopBridge() !== null,
      still: this.o.still,
      close: () => this.host.setLayer("pause"),
      // (On the interface's own bus: heard while the match — and its sound — is paused.)
      preview: (bus) => void this.previews.play(bus, levelsOf(this.ctx.settings)),
      facts: videoFacts,
      ...(exportReport ? { exportBugReport: exportReport } : {}),
    });
  }

  /** How far the frame is held behind `layer`: behind the pause menu, the team menu, the brief and a result at the centre; not behind a result that is a caption under the scene — nor behind the settings, where a change is to be seen. */
  private holdFor(layer: Layer): number {
    if (layer === "pause" || layer === "team" || layer === "brief") return HOLD.held;
    return layer === "results" && !this.o.mode.caption ? HOLD.held : 0;
  }

  /** The frame behind `layer` is held (the HUD, drawn over it, steps back: ui/game-ui.ts). */
  holds(layer: Layer): boolean {
    return this.holdFor(layer) > 0;
  }
}
