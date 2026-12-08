/**
 * The main menu's view (shell.md SH.2; ui/css/shell.css): the DOM over the
 * live backdrop. It prints a state of the model (model.ts) with the kit's
 * controls (ui/kit) and reports what the pointer does; it decides nothing.
 *
 *   brand            the S, the wordmark (the demo's banner)     the feed: which camera, where, the hour, the sky
 *   section          where the player is, and the way back
 *   a level's panel  main: the entries · games: the list from the mode registry · setup: the rows and Start ·
 *                    join: two lines to type on, Connect, the addresses remembered · hosts: the games that can be
 *                    hosted · host: its rows, the port's line and Host (host-view.ts)
 *   foot             the version line                             the keys of the device in hand
 *   (under the feed: the developer's Discord, discord.ts)
 *
 * A level change swaps the panels with the kit's transition (the way the
 * motion goes says where the player came from); the focus is one lit control
 * whatever the device, and the keyboard's and the gamepad's get a ring.
 */
import { el, Writer } from "../dom";
import { clockText } from "../format";
import { keyHint, setFocusMark, slabButton, textButton } from "../kit/button";
import { KitInput } from "../kit/input";
import { KitList } from "../kit/list";
import { focusQuietly, type NavDevice } from "../kit/nav";
import { KitOption } from "../kit/option";
import { KitTabs } from "../kit/tabs";
import { swapPanels, type Direction } from "../kit/transitions";
import { skyText } from "../weather-format";
import type { BackdropReadout } from "../../client/backdrop/director";
import type { DesktopUpdatePhase, DesktopUpdateState } from "../../client/desktop-api";
import { UPDATE_RELEASES_PAGE, type UpdateNotice } from "../../client/update-check";
import { PLAY_TABS, type GameCategory, type GameEntry } from "./games";
import { ADDRESS_MAX, shownAddress } from "../../net/address";
import { PLAYER_NAME_MAX } from "../../net/protocol";

/** The longest password the Join screen takes (a server's `sv.password` is no longer). */
const PASSWORD_MAX = 64;
import { CustomToolsBar } from "./custom-tools";
import { discordLink } from "./discord";
import { HostPanel } from "./host-view";
import { LanServerList } from "./lan-view";
import { RULES_FIELD } from "./rules";
import { RulesColumn } from "./rules-view";
import { blurbOf, customPageInfo, draftOf, focusOf, gameOf, hostRowsOf, hostTabOf, JOIN_ROW, joinHelp, joinName, lanOf, LEVELS, playTabOf, recentOf, rowsOf, sectionOf, type Level, type ShellAction, type ShellData, type ShellState } from "./model";

export interface ViewHandlers {
  /** The pointer did something to the menu. */
  act(action: ShellAction): void;
  /** The way back was clicked. */
  back(): void;
  /** User clicked the interactive desktop update footer control (`download` or `install`). */
  updateAction?(action: "download" | "install"): void;
}

export type UpdateBadgeSpec =
  | { readonly mode: "hidden" }
  | {
      readonly mode: "link";
      readonly phase: DesktopUpdatePhase;
      readonly label: string;
      readonly href: string;
      readonly title?: string;
      readonly ariaLabel: string;
    }
  | {
      readonly mode: "button";
      readonly phase: DesktopUpdatePhase;
      readonly label: string;
      readonly disabled: boolean;
      readonly action: "download" | "install" | null;
      readonly title?: string;
      readonly ariaLabel: string;
    };

/** Compute the Main Menu footer update badge presentation from a release notice and live desktop updater state. */
export function formatUpdateBadge(notice: UpdateNotice | null, state: DesktopUpdateState | null): UpdateBadgeSpec {
  if (state && state.phase !== "idle" && state.phase !== "checking") {
    const version = state.version ?? notice?.version ?? "";
    const vTag = version ? `v${version}` : "";
    const href = state.url ?? notice?.url ?? UPDATE_RELEASES_PAGE;
    if (state.phase === "error") {
      const tip = state.message ?? "Update failed.";
      if (state.canInstall) {
        return {
          mode: "button",
          phase: "error",
          label: "UPDATE FAILED — RETRY",
          disabled: false,
          action: "download",
          title: tip,
          ariaLabel: `Update failed: ${tip} — click to retry`,
        };
      }
      return {
        mode: "link",
        phase: "error",
        label: "UPDATE FAILED — RETRY",
        href,
        title: tip,
        ariaLabel: `Update failed: ${tip} — open releases page`,
      };
    }
    if (state.canInstall) {
      switch (state.phase) {
        case "available":
          return {
            mode: "button",
            phase: "available",
            label: `UPDATE TO ${vTag}`,
            disabled: false,
            action: "download",
            ariaLabel: `Download and install update ${vTag}`,
          };
        case "downloading": {
          const pct = Math.max(0, Math.min(100, Math.round(state.percent ?? 0)));
          return {
            mode: "button",
            phase: "downloading",
            label: `DOWNLOADING ${vTag} · ${pct}%`,
            disabled: true,
            action: null,
            ariaLabel: `Downloading update ${vTag}, ${pct} percent`,
          };
        }
        case "verifying":
          return {
            mode: "button",
            phase: "verifying",
            label: `VERIFYING ${vTag}…`,
            disabled: true,
            action: null,
            ariaLabel: `Verifying update ${vTag}`,
          };
        case "extracting":
          return {
            mode: "button",
            phase: "extracting",
            label: `PREPARING ${vTag}…`,
            disabled: true,
            action: null,
            ariaLabel: `Preparing update ${vTag}`,
          };
        case "ready":
          return {
            mode: "button",
            phase: "ready",
            label: `RESTART TO UPDATE (${vTag})`,
            disabled: false,
            action: "install",
            ariaLabel: `Restart Scrim to apply update ${vTag}`,
          };
        case "installing":
          return {
            mode: "button",
            phase: "installing",
            label: "RESTARTING…",
            disabled: true,
            action: null,
            ariaLabel: "Restarting to apply update",
          };
      }
    }
    if (version) {
      const label = `v${version} available`;
      return {
        mode: "link",
        phase: "available",
        label,
        href,
        ariaLabel: `Update ${label} — open releases page`,
      };
    }
    return { mode: "hidden" };
  }

  if (!notice) return { mode: "hidden" };
  if (state?.canInstall === true) {
    const vTag = `v${notice.version}`;
    return {
      mode: "button",
      phase: "available",
      label: `UPDATE TO ${vTag}`,
      disabled: false,
      action: "download",
      ariaLabel: `Download and install update ${vTag}`,
    };
  }
  const label = `v${notice.version} available`;
  return {
    mode: "link",
    phase: "available",
    label,
    href: notice.url,
    ariaLabel: `Update ${label} — open releases page`,
  };
}

export interface ViewOptions {
  /** The S logo's address (the page's own copy); null: the wordmark alone. */
  readonly logo: string | null;
  /** The version line. */
  readonly version: string;
}

/** Which camera of the stage the feed shows. */
export interface FeedCamera {
  readonly number: number;
  readonly name: string;
}

const two = (n: number): string => String(n).padStart(2, "0");
const grid = (m: number): string => m.toFixed(1).padStart(5, "0");

export class ShellView {
  readonly root: HTMLElement;
  private readonly panels: Record<Level, HTMLElement>;
  private readonly main: KitList;
  private readonly playTabs: KitTabs;
  private readonly playCustomTools: CustomToolsBar;
  private readonly games: KitList;
  private readonly customBar: HTMLElement;
  private gamesKey = "";
  private readonly rows: HTMLElement;
  /** The setup's rules, open: a column of their own in the margin (rules-view.ts). */
  private readonly rules = new RulesColumn();
  private readonly start: HTMLButtonElement;
  private options: KitOption[] = [];
  private optionFields = "";
  private readonly back: HTMLButtonElement;
  private readonly mark: HTMLElement;
  private readonly title: HTMLElement;
  private readonly blurbs: Record<"main" | "games" | "join" | "hosts", HTMLElement>;
  /** Host a game: the games that can be hosted, and the setup of the one picked (host-view.ts). */
  private readonly hostTabs: KitTabs;
  private readonly hostCustomTools: CustomToolsBar;
  private readonly hosts: KitList;
  private readonly hostCustomBar: HTMLElement;
  private hostsKey = "";
  private readonly host: HostPanel;
  /** Join a server: the two lines to type on, Connect, and the addresses remembered. */
  private readonly address: KitInput;
  private readonly name: KitInput;
  /** The server's password, when it asks for one (shown as dots). */
  private readonly password: KitInput;
  private readonly connect: HTMLButtonElement;
  private readonly recents: HTMLButtonElement[];
  /** Discovered LAN servers shown below recent servers inside the desktop app. */
  private readonly lanList: LanServerList;
  private readonly facts: Record<"games" | "setup" | "hosts", HTMLElement>;
  private readonly feed: { cam: HTMLElement; place: HTMLElement; data: HTMLElement };
  private readonly updateBadge: HTMLAnchorElement;
  private readonly updateButton: HTMLButtonElement;
  private updateActionKind: "download" | "install" | null = null;
  private readonly integrityBadge: HTMLElement;
  private readonly hints: HTMLElement;
  private readonly writer = new Writer();
  private level: Level | null = null;
  private device: NavDevice = "keys";
  private hinted = "";

  constructor(
    parent: HTMLElement,
    private data: ShellData,
    opts: ViewOptions,
    private readonly handlers: ViewHandlers,
  ) {
    const root = (this.root = el("div", "kit shell"));
    root.id = "shell";
    root.dataset.state = "pre";
    root.dataset.nav = this.device;
    root.dataset.layer = "menu";

    // The frame: a darker side for the menu, a little grain, a page's crop marks.
    const marks = el("div", "shell-marks");
    for (const corner of ["tl", "tr", "bl", "br"]) marks.append(el("i", `shell-mark shell-mark--${corner}`));
    marks.append(el("i", "shell-scale"));
    root.append(el("div", "shell-scrim"), el("div", "shell-grain"), marks);

    const brand = el("header", "shell-brand shell-rise");
    if (opts.logo) {
      const logo = el("img", "shell-logo");
      logo.src = opts.logo;
      logo.alt = "";
      logo.width = 256;
      logo.height = 256;
      logo.draggable = false;
      brand.append(logo);
    }
    brand.append(el("h1", "shell-wordmark", "Scrim"));

    // Where the player is: the way back, the level's number and name, on a rule.
    const section = el("div", "shell-section shell-rise");
    this.back = textButton("Back");
    this.back.classList.add("shell-back");
    this.back.addEventListener("click", () => this.handlers.back());
    this.mark = el("span", "shell-section-mark k-label k-label--gold");
    this.title = el("span", "shell-section-title k-label");
    section.append(this.back, this.mark, this.title, el("i", "shell-rule shell-draw"));

    const act = (action: ShellAction): void => this.handlers.act(action);
    const tabItems = PLAY_TABS.map((t, i) => ({ index: two(i + 1), label: t.label }));
    const makeTabs = (): KitTabs => {
      const tabs = new KitTabs({ press: (i) => { const t = PLAY_TABS[i]; if (t) act({ type: "tab", tab: t.id }); } });
      tabs.root.classList.add("shell-tabs");
      tabs.setTabs(tabItems);
      return tabs;
    };
    const makeCustomBar = (): HTMLElement => {
      const bar = el("div", "shell-custom-bar");
      bar.hidden = true;
      if (data.canOpenAddons) {
        const openBtn = el("button", "shell-addons-btn k-label", "Open addons folder");
        openBtn.type = "button";
        openBtn.addEventListener("click", () => act({ type: "openAddons" }));
        bar.append(openBtn, el("span", "shell-addons-note k-label k-label--dim", "Packs & scripts · Scrim Tools"));
      } else {
        bar.append(el("span", "shell-addons-note k-label k-label--dim", "Desktop app loads addons from disk"));
      }
      return bar;
    };

    this.main = new KitList("shell-list shell-list--main", { point: (row) => act({ type: "point", row }), press: (row) => act({ type: "press", row }) });
    this.main.setItems(data.main.map((e, i) => ({ index: two(i + 1), label: e.label })));
    this.playTabs = makeTabs();
    this.playCustomTools = new CustomToolsBar({ search: (text) => act({ type: "search", text }), page: (dir) => act({ type: "page", dir }) });
    this.games = new KitList("shell-list shell-list--games", { point: (row) => act({ type: "point", row }), press: (row) => act({ type: "press", row }) });
    this.customBar = makeCustomBar();
    this.blurbs = { main: el("p", "shell-blurb"), games: el("p", "shell-blurb"), join: el("p", "shell-blurb shell-blurb--join"), hosts: el("p", "shell-blurb") };
    this.hostTabs = makeTabs();
    this.hostCustomTools = new CustomToolsBar({ search: (text) => act({ type: "search", text }), page: (dir) => act({ type: "page", dir }) });
    this.hosts = new KitList("shell-list shell-list--games", { point: (row) => act({ type: "point", row }), press: (row) => act({ type: "press", row }) });
    this.hostCustomBar = makeCustomBar();
    this.host = new HostPanel({
      point: (row) => act({ type: "point", row }),
      step: (row, dir) => act({ type: "step", row, dir }),
      press: (row) => act({ type: "press", row }),
      type: (text) => act({ type: "type", field: "port", text }),
      key: (action) => act({ type: "nav", action }),
    });
    // Join a server: what is typed goes to the model as it is typed; the lines' own keys move the focus as any device does.
    const line = (field: "address" | "name" | "password", row: number, max: number): KitInput =>
      new KitInput({ point: () => act({ type: "point", row }), change: (text) => act({ type: "type", field, text }), key: (action) => act({ type: "nav", action }) }, max);
    this.address = line("address", JOIN_ROW.address, ADDRESS_MAX);
    this.name = line("name", JOIN_ROW.name, PLAYER_NAME_MAX);
    this.password = line("password", JOIN_ROW.password, PASSWORD_MAX).conceal();
    this.connect = slabButton("Connect");
    this.connect.classList.add("shell-start", "shell-connect");
    this.connect.addEventListener("pointermove", () => act({ type: "point", row: JOIN_ROW.connect }));
    this.connect.addEventListener("click", () => act({ type: "press", row: JOIN_ROW.connect }));
    const lines = el("div", "shell-rows shell-lines");
    lines.append(this.address.root, this.name.root, this.password.root);
    const recent = el("div", "shell-recents");
    this.recents = recentOf(data).map((url, i) => {
      const b = el("button", "shell-recent");
      b.type = "button";
      b.tabIndex = -1;
      b.append(el("span", "shell-recent-index k-label", two(i + 1)), el("span", "shell-recent-address", shownAddress(url)));
      b.addEventListener("pointermove", () => act({ type: "point", row: JOIN_ROW.recent + i }));
      b.addEventListener("click", () => act({ type: "press", row: JOIN_ROW.recent + i }));
      return b;
    });
    if (this.recents.length > 0) recent.append(el("p", "shell-recents-title k-label k-label--dim", "Last joined"), ...this.recents);
    this.lanList = new LanServerList({
      point: (i) => act({ type: "point", row: JOIN_ROW.recent + this.recents.length + i }),
      press: (i) => act({ type: "press", row: JOIN_ROW.recent + this.recents.length + i }),
    });
    this.lanList.render(data.canLan === true, lanOf(data));
    // (A page that cannot host says how a server is started by hand — a browser's tab cannot accept connections —, in
    // the margin, as Host a game's own notes stand.)
    const help = joinHelp(data);
    const margin = el("aside", "shell-host-notes shell-join-help");
    margin.append(el("p", "shell-host-note-title k-label k-label--gold", "Host your own"), el("p", "shell-host-note", help));
    this.facts = { games: el("p", "shell-facts"), setup: el("p", "shell-facts"), hosts: el("p", "shell-facts") };
    this.rows = el("div", "shell-rows");
    this.start = slabButton("Start");
    this.start.classList.add("shell-start");
    this.start.addEventListener("pointermove", () => act({ type: "point", row: this.options.length }));
    this.start.addEventListener("click", () => act({ type: "press", row: this.options.length }));

    const panel = (level: Level, ...children: HTMLElement[]): HTMLElement => {
      const p = el("section", "shell-panel");
      p.dataset.level = level;
      p.hidden = true;
      p.append(...children);
      return p;
    };
    this.panels = {
      main: panel("main", this.main.root, this.blurbs.main),
      games: panel("games", this.playTabs.root, this.playCustomTools.root, this.games.root, this.blurbs.games, this.facts.games, this.customBar),
      setup: panel("setup", this.rows, this.start, this.facts.setup, this.rules.root),
      join: panel("join", lines, this.connect, this.blurbs.join, recent, this.lanList.root, ...(help !== "" ? [margin] : [])),
      hosts: panel("hosts", this.hostTabs.root, this.hostCustomTools.root, this.hosts.root, this.blurbs.hosts, this.facts.hosts, this.hostCustomBar),
      host: panel("host", ...this.host.parts),
    };
    const stage = el("div", "shell-stage shell-rise");
    stage.append(...LEVELS.map((l) => this.panels[l]));
    const column = el("main", "shell-col");
    column.append(section, stage);

    // The feed: the backdrop is the game, live — which camera, where it looks, the hour and the sky.
    const feed = el("aside", "shell-feed shell-rise");
    const live = el("p", "shell-live k-label");
    this.feed = { cam: el("span"), place: el("p", "shell-place"), data: el("p", "shell-feed-data k-label") };
    live.append(el("i", "shell-live-dot"), el("span", "", "Live"), this.feed.cam);
    feed.append(live, this.feed.place, this.feed.data);

    const foot = el("footer", "shell-foot shell-rise");
    const footLeft = el("div", "shell-foot-left");
    this.updateBadge = el("a", "shell-update k-label");
    this.updateBadge.hidden = true;
    this.updateBadge.target = "_blank";
    this.updateBadge.rel = "noopener noreferrer";
    this.updateBadge.tabIndex = -1;
    this.updateBadge.draggable = false;
    this.updateBadge.addEventListener("click", () => this.updateBadge.blur());
    this.updateButton = el("button", "shell-update k-label");
    this.updateButton.type = "button";
    this.updateButton.hidden = true;
    this.updateButton.tabIndex = -1;
    this.updateButton.addEventListener("click", () => {
      this.updateButton.blur();
      if (this.updateActionKind) this.handlers.updateAction?.(this.updateActionKind);
    });
    this.integrityBadge = el("span", "shell-integrity-warn k-label");
    this.integrityBadge.hidden = true;
    footLeft.append(el("p", "shell-version k-label k-label--dim", opts.version), this.updateBadge, this.updateButton, this.integrityBadge);
    this.hints = el("p", "shell-hints");
    foot.append(footLeft, this.hints);

    root.append(brand, column, feed, discordLink(), foot);
    parent.append(root);
  }

  /** Replace menu data (e.g. after refreshing local custom addons from disk) and force list re-sync. */
  setData(data: ShellData): void {
    this.data = data;
    this.gamesKey = "";
    this.hostsKey = "";
  }

  /**
   * Print `state`. `stepped`: the way a setup's value was just stepped (it slides in from there). A level change swaps
   * the panels; `grab`: the control in focus takes the keyboard's focus too (not while the pointer leads).
   */
  render(state: ShellState, stepped: 1 | -1 | 0 = 0): void {
    const level = state.level;
    const row = focusOf(state);
    const grab = this.device !== "pointer";
    const tabKeys: [string, string] = this.device === "pad" ? ["LB", "RB"] : ["Q", "E"];
    if (level === "main") this.main.setFocus(row, grab);
    if (level === "games") {
      const tab = playTabOf(state);
      const isCustom = tab === "custom";
      const info = customPageInfo(state, this.data, "games");
      const list = info.items;
      this.panels.games.classList.toggle("is-custom", isCustom);
      this.games.root.classList.toggle("shell-list--custom", isCustom);
      this.playCustomTools.render(isCustom, info);
      this.syncList(this.games, list, "games", info.startIndex);
      this.playTabs.setKeys(...tabKeys);
      this.playTabs.setActive(tabIndex(tab), false);
      this.customBar.hidden = !isCustom;
      if (list.length > 0) this.games.setFocus(Math.min(row, list.length - 1), grab && !this.playCustomTools.typing);
      this.printFacts(this.facts.games, list[row]);
    } else {
      this.playCustomTools.blur();
    }
    if (level === "hosts") {
      const tab = hostTabOf(state);
      const isCustom = tab === "custom";
      const info = customPageInfo(state, this.data, "hosts");
      const list = info.items;
      this.panels.hosts.classList.toggle("is-custom", isCustom);
      this.hosts.root.classList.toggle("shell-list--custom", isCustom);
      this.hostCustomTools.render(isCustom, info);
      this.syncList(this.hosts, list, "hosts", info.startIndex);
      this.hostTabs.setKeys(...tabKeys);
      this.hostTabs.setActive(tabIndex(tab), false);
      this.hostCustomBar.hidden = !isCustom;
      if (list.length > 0) this.hosts.setFocus(Math.min(row, list.length - 1), grab && !this.hostCustomTools.typing);
      this.printFacts(this.facts.hosts, list[row]);
    } else {
      this.hostCustomTools.blur();
    }
    if (level === "setup") this.printSetup(state, stepped, grab);
    if (level !== "setup" && level !== "host") this.writer.text(this.blurbs[level], blurbOf(state, this.data));
    if (level !== this.level) {
      this.swap(state, level);
      if (level === "games") this.playTabs.place();
      if (level === "hosts") this.hostTabs.place();
    }
    // (Once its panel is the one shown: a line of it takes the keyboard with the focus, and only while it is up.)
    if (level === "join") this.printJoin(state, row, grab);
    else this.letGo();
    if (level === "host" && state.host) this.host.render(state.host, hostRowsOf(state, this.data), row, stepped, grab);
    else this.host.letGo();
    this.printHints();
  }

  /** Show or hide the subtle footer update control when a newer release or desktop updater state is active. */
  setUpdate(notice: UpdateNotice | null, updaterState: DesktopUpdateState | null = null): void {
    const spec = formatUpdateBadge(notice, updaterState);
    if (spec.mode === "hidden") {
      this.updateBadge.hidden = true;
      this.updateButton.hidden = true;
      this.updateActionKind = null;
      return;
    }
    if (spec.mode === "link") {
      this.updateButton.hidden = true;
      this.updateActionKind = null;
      this.updateBadge.href = spec.href;
      this.updateBadge.textContent = spec.label;
      this.updateBadge.dataset.phase = spec.phase;
      this.updateBadge.title = spec.title ?? "";
      this.updateBadge.setAttribute("aria-label", spec.ariaLabel);
      this.updateBadge.hidden = false;
      return;
    }
    this.updateBadge.hidden = true;
    this.updateActionKind = spec.action;
    this.updateButton.disabled = spec.disabled;
    this.updateButton.classList.toggle("is-busy", spec.disabled);
    this.updateButton.textContent = spec.label;
    this.updateButton.dataset.phase = spec.phase;
    this.updateButton.title = spec.title ?? "";
    this.updateButton.setAttribute("aria-label", spec.ariaLabel);
    this.updateButton.hidden = false;
  }

  /** Show or hide an install integrity warning badge when local files fail verification. */
  setIntegrityWarning(reason: string | null): void {
    if (!reason) {
      this.integrityBadge.hidden = true;
      return;
    }
    this.integrityBadge.textContent = "Integrity warning";
    this.integrityBadge.title = reason;
    this.integrityBadge.setAttribute("aria-label", reason);
    this.integrityBadge.hidden = false;
  }

  /** The device in hand: its ring and its keys. */
  setDevice(device: NavDevice): void {
    if (device === this.device) return;
    this.device = device;
    this.root.dataset.nav = device;
    this.printHints();
  }

  /** The feed's print: the camera, the place, the camera's spot on the map, the hour and the sky. */
  printFeed(camera: FeedCamera, r: Readonly<BackdropReadout>): void {
    this.writer.text(this.feed.cam, `Cam ${two(camera.number)}`);
    this.writer.text(this.feed.place, `${r.map} — ${camera.name}`);
    this.writer.text(this.feed.data, `Grid ${grid(r.x)} / ${grid(r.y)} · ${clockText(r.hour)} · ${skyText(r.weather, r.weatherIntensity)}`);
  }

  /** The menu comes in (after the loading screen); `still`: at once, nothing animated (the shot harness). */
  enter(still: boolean): void {
    this.root.classList.toggle("is-still", still);
    this.root.dataset.state = "in";
  }

  /** The menu goes (a match is starting): its parts leave toward the margin they came from, under the page's curtain (curtain.ts). */
  leave(): void {
    this.root.dataset.state = "out";
    for (const l of LEVELS) this.panels[l].inert = true;
  }

  /** A text input has the keyboard: what is typed is its text, and the menu's own keys stand back. */
  get typing(): boolean {
    return this.address.typing || this.name.typing || this.password.typing || this.host.typing || this.playCustomTools.typing || this.hostCustomTools.typing;
  }

  /** The menu itself, or a page over it: Settings, Replays (ui/shell/pages.ts). */
  setLayer(layer: "menu" | "settings" | "replays"): void {
    this.root.dataset.layer = layer;
    for (const l of LEVELS) this.panels[l].inert = layer !== "menu" || l !== this.level;
  }

  dispose(): void {
    this.root.remove();
  }

  private swap(state: ShellState, level: Level): void {
    const from = this.level === null ? null : this.panels[this.level];
    const dir: Direction = this.level !== null && LEVELS.indexOf(level) < LEVELS.indexOf(this.level) ? "back" : "deeper";
    this.level = level;
    this.root.dataset.level = level;
    swapPanels(Object.values(this.panels), from, this.panels[level], dir, this.root.classList.contains("is-still") ? true : undefined);
    const s = sectionOf(state, this.data);
    this.writer.text(this.mark, `§ ${s.mark}`);
    this.writer.text(this.title, s.title);
    const behind = s.trail.at(-1);
    this.back.hidden = behind === undefined;
    if (behind !== undefined) {
      this.back.textContent = behind;
      this.back.setAttribute("aria-label", `Back to ${behind}`);
    }
  }

  private printSetup(state: ShellState, stepped: 1 | -1 | 0, grab: boolean): void {
    const rows = rowsOf(state, this.data);
    const fields = rows.map((r) => r.field).join(",");
    if (fields !== this.optionFields) {
      // Another game's rows (their number goes with its teams).
      this.optionFields = fields;
      this.options = rows.map((_, i) => new KitOption({ point: () => this.handlers.act({ type: "point", row: i }), step: (dir) => this.handlers.act({ type: "step", row: i, dir }) }));
      // (The rules' rows, open, stand in their own column: rules-view.ts.)
      this.rules.place(this.rows, rows.map((r) => r.field), this.options);
    }
    const row = focusOf(state);
    rows.forEach((r, i) => {
      this.options[i]!.render(r, i === row ? stepped : 0);
      this.options[i]!.setFocus(i === row);
    });
    this.rules.update(state.setup?.rulesOpen === true, this.options[rows.findIndex((r) => r.field === RULES_FIELD)]?.root ?? null, this.options[row]?.root ?? null);
    setFocusMark(this.start, row === rows.length);
    if (grab) focusQuietly(row === rows.length ? this.start : this.options[row]?.root);
    this.printFacts(this.facts.setup, gameOf(state, this.data));
  }

  /** Join a server: the lines as typed, the one in focus with the keyboard; what was wrong with the address in the alarm's colour. */
  private printJoin(state: ShellState, row: number, grab: boolean): void {
    const draft = draftOf(state);
    this.address.render({ label: "Address", text: draft.address, hint: "host:port" });
    this.name.render({ label: "Your name", text: joinName(state, this.data), hint: "Player" });
    this.password.render({ label: "Password", text: draft.password ?? "", hint: "if the server asks for one" });
    // (A line takes the keyboard with the focus whatever device moved it there: a click into it is the pointer's own.)
    this.address.setFocus(row === JOIN_ROW.address, true);
    this.name.setFocus(row === JOIN_ROW.name, true);
    this.password.setFocus(row === JOIN_ROW.password, true);
    setFocusMark(this.connect, row === JOIN_ROW.connect);
    this.recents.forEach((b, i) => setFocusMark(b, row === JOIN_ROW.recent + i));
    const lanBase = JOIN_ROW.recent + this.recents.length;
    this.lanList.render(this.data.canLan === true, lanOf(this.data));
    this.lanList.setFocus(row >= lanBase ? row - lanBase : -1, grab && row >= lanBase);
    if (grab && row >= JOIN_ROW.connect && row < lanBase) focusQuietly(row === JOIN_ROW.connect ? this.connect : this.recents[row - JOIN_ROW.recent]);
    this.blurbs.join.classList.toggle("is-alarm", draft.error !== "");
  }

  /** No line has the keyboard (another level is up). */
  private letGo(): void {
    this.address.setFocus(false, false);
    this.name.setFocus(false, false);
    this.password.setFocus(false, false);
  }

  private printFacts(node: HTMLElement, game: GameEntry | undefined): void {
    const text = game ? game.facts.join("|") : "";
    if (node.dataset.facts === text) return;
    node.dataset.facts = text;
    node.replaceChildren(...(game?.facts ?? []).map((f) => el("span", "k-label", f)));
  }

  private syncList(list: KitList, items: readonly GameEntry[], which: "games" | "hosts", startIndex = 0): void {
    const key = `${startIndex}|` + items.map((g) => `${g.id}:${g.title}:${g.mark ?? ""}`).join("|");
    if (which === "games") {
      if (key === this.gamesKey) return;
      this.gamesKey = key;
    } else {
      if (key === this.hostsKey) return;
      this.hostsKey = key;
    }
    list.setItems(items.map((g, i) => ({ index: two(startIndex + i + 1), label: g.title, ...(g.mark ? { mark: g.mark } : {}) })));
  }

  /** The keys of the device in hand, for the level shown. */
  private printHints(): void {
    const setup = this.level === "setup" || this.level === "host";
    const tabbed = this.level === "games" || this.level === "hosts";
    const key = `${this.device}:${this.level}`;
    if (key === this.hinted) return;
    this.hinted = key;
    const pad = this.device === "pad";
    const hints = [keyHint(pad ? ["D-pad"] : ["up", "down"], "Select")];
    if (tabbed) hints.push(keyHint(pad ? ["LB", "RB"] : ["Q", "E"], "Tab"));
    if (setup) hints.push(keyHint(["left", "right"], "Change"));
    hints.push(keyHint([pad ? "A" : "Enter"], this.level === "join" ? "Connect" : "Confirm"));
    if (this.level !== "main") hints.push(keyHint([pad ? "B" : "Esc"], "Back"));
    this.hints.replaceChildren(...hints);
  }
}

const tabIndex = (tab: GameCategory): number => Math.max(0, PLAY_TABS.findIndex((t) => t.id === tab));
