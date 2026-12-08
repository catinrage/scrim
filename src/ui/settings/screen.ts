/**
 * The settings page (docs/plan/milestones/shell.md SH.4), over the live
 * scene: reached from the main menu and from a match's pause menu, in the
 * kit's look. This is the glue — the model decides (model.ts), the view
 * prints (view.ts) — and what a change does: a setting goes to the page's
 * settings (client/config/host.ts), which keep it and apply it at once, so
 * it is seen and heard behind the page as it is made.
 *
 * It owns no device: whoever shows it hands it the actions of the keyboard
 * and the gamepad (`act`), and it reports the pointer itself. While it waits
 * for a key to bind, the key is its alone (ui/kit/keys.ts `KeyCapture`).
 *
 * Built when first asked for, and it ends with whoever made it (`dispose`).
 */
import type { BugReportResult } from "../../client/desktop-api";
import type { UpdateCheckDetail } from "../../client/update-check";
import { APP_VERSION, BUILD, buildLabel } from "../../core/build-info";
import { buildBugReportIssueUrl, issuePlatformFor } from "../../core/bug-report-url";
import type { PreviewBus } from "../../audio/ui-bus";
import { SETTING_TABS, type SettingDef, type SettingValue } from "../../client/config";
import type { SettingsHost } from "../../client/config/host";
import { registerDebug } from "../../client/debug-ext";
import { KeyCapture } from "../kit/keys";
import { firstPad, type NavAction, type NavDevice } from "../kit/nav";
import type { UiSounds } from "../kit/sounds";
import { initialSettings, reduce, type SettingsAction, type SettingsData, type SettingsEffect, type SettingsState } from "./model";
import { rowsOf, type SettingsRow } from "./rows";
import { SettingsView } from "./view";

export interface SettingsScreenOptions {
  /** The page's settings, live. */
  readonly profile: SettingsHost;
  readonly sounds: UiSounds;
  /** Where the way back leads ("Main", "Paused"), and the section's number there ("§ 03"). */
  readonly back: string;
  readonly mark: string;
  /** Inside the desktop app (its bridge is there): the window's row shows. */
  readonly desktop: boolean;
  /** The shot harness's page: nothing animates. */
  readonly still: boolean;
  /** The page asks to be closed. */
  close(): void;
  /** An audio level changed: a short sound at the level its bus has now (absent: the kit's tick). */
  preview?(bus: PreviewBus): void;
  /** The Video tab's small print: the GPU, its backend, what is drawn. */
  facts?(): readonly string[];
  /** Local zero-telemetry bug-report export (present only inside desktop builds whose bridge exposes it). */
  exportBugReport?(): Promise<BugReportResult>;
  /** Manual live update check against GitHub Releases (bypassing the 15-minute cache). */
  checkForUpdates?(): Promise<UpdateCheckDetail>;
}

export class SettingsScreen {
  private state: SettingsState;
  private readonly data: SettingsData;
  private readonly view: SettingsView;
  private readonly rows = new Map<number, readonly SettingsRow[]>();
  /** Made when a key is first waited for. */
  private capture: KeyCapture | null = null;
  private readonly offHost: () => void;
  /** Takes its debug helpers out again (`__scrim.ext.settings`). */
  private readonly offDebug: () => void;
  /** An action is being carried out: what the host says meanwhile is printed once, at its end. */
  private applying = false;
  private exportingReport = false;
  private checkingUpdates = false;
  private disposed = false;

  constructor(
    parent: HTMLElement,
    private readonly o: SettingsScreenOptions,
  ) {
    const env = { desktop: o.desktop, bugReport: typeof o.exportBugReport === "function", checkUpdates: typeof o.checkForUpdates === "function" };
    this.data = {
      tabs: SETTING_TABS,
      rows: (tab) => {
        let rows = this.rows.get(tab);
        if (!rows) this.rows.set(tab, (rows = rowsOf(SETTING_TABS[tab]!.id, env)));
        return rows;
      },
      get: (id) => o.profile.get(id),
      bindings: () => o.profile.bindings(),
    };
    this.state = initialSettings(SETTING_TABS.length);
    this.view = new SettingsView(parent, this.data, { back: o.back, mark: o.mark }, { act: (a) => this.apply(a, a.type === "step" ? a.dir : a.type === "press" ? 1 : 0), back: () => this.act("back") });
    // A setting changed by another hand — the window's mode by F11, a preset's parts — shows at once.
    this.offHost = o.profile.on((def) => this.heard(def));
    this.offDebug = registerDebug("settings", {
      /** The page's state: its tab, the row in focus, a key waited for, a question asked. */
      state: () => ({ open: this.open, ...this.debug }),
      /** Open a tab, the focus on one of its rows. */
      go: (tab: string, row?: number) => this.go(tab, row),
      /** An action, as a device would give it. */
      act: (action: NavAction) => this.act(action),
      /** An action, as a control of the page would report it. */
      dispatch: (action: SettingsAction) => this.dispatch(action),
      /** A setting's value now. */
      get: (id: string) => o.profile.get(id),
      /** A setting set (and applied, and kept) as one of the page's rows would; answers what it holds after. */
      set: (id: string, value: SettingValue) => {
        o.profile.set(id, value);
        return o.profile.get(id);
      },
    });
  }

  get root(): HTMLElement {
    return this.view.root;
  }

  get open(): boolean {
    return this.view.shown;
  }

  /** A key is being waited for: the devices are the page's alone (whoever shows it gives its own a rest). */
  get capturing(): boolean {
    return this.state.capture !== null;
  }

  /** A line of text has the keyboard: what is typed is the line's (whoever shows the page keeps its own keys off it). */
  get typing(): boolean {
    return this.open && this.view.typing;
  }

  /** The page's state, in short (scenarios, the console). */
  get debug(): { tab: string; focus: number; slot: number; capturing: boolean; asking: string | null } {
    const s = this.state;
    return { tab: SETTING_TABS[s.tab]!.id, focus: s.focus[s.tab] ?? 0, slot: s.slot, capturing: s.capture !== null, asking: s.modal?.kind ?? null };
  }

  /** Show the page, its rows at the settings' values. */
  show(): void {
    if (this.disposed) return;
    this.view.setFacts(this.o.facts?.() ?? []);
    this.view.render(this.state);
    this.view.show(this.o.still);
    // (Shown: the row in focus can take the keyboard's focus, and the tabs' bar be placed.)
    this.view.render(this.state);
  }

  /** Take the page away; a key waited for, a question asked are given up. */
  hide(): void {
    this.capture?.stop();
    this.state = { ...this.state, capture: null, modal: null };
    this.view.hide();
  }

  /** A device's action. */
  act(action: NavAction): void {
    if (!this.open) return;
    this.apply({ type: "nav", action }, action === "left" ? -1 : action === "right" || action === "accept" ? 1 : 0);
  }

  /** Open tab `id`, the focus on its row `row` (scenarios; a link from elsewhere: "Controls"). */
  go(tab: string, row = 0): void {
    const at = SETTING_TABS.findIndex((t) => t.id === tab);
    if (at < 0) return;
    this.state = { ...this.state, tab: at, focus: this.state.focus.map((f, t) => (t === at ? Math.min(Math.max(-1, row), this.data.rows(at).length - 1) : f)), capture: null, modal: null };
    this.capture?.stop();
    if (this.open) this.view.render(this.state);
  }

  /** As a control of the page would report it (scenarios). */
  dispatch(action: SettingsAction): void {
    this.apply(action, 0);
  }

  setDevice(device: NavDevice): void {
    this.view.setDevice(device);
    if (this.open) this.view.render(this.state);
  }

  /** Once a frame while the page is up: a gamepad's button for a key waited for; the Video tab's print. */
  update(): void {
    if (!this.open) return;
    if (this.capture?.active) this.capture.poll(firstPad());
    this.view.setFacts(this.o.facts?.() ?? []);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.offHost();
    this.offDebug();
    this.capture?.dispose();
    this.capture = null;
    this.view.dispose();
  }

  private apply(action: SettingsAction, stepped: 1 | -1 | 0): void {
    if (this.disposed || !this.open) return;
    const step = reduce(this.state, action, this.data);
    this.state = step.state;
    this.applying = true;
    try {
      for (const effect of step.effects) this.carryOut(effect);
    } finally {
      this.applying = false;
    }
    // (The page may have been closed by one of them.)
    if (this.open) this.view.render(this.state, stepped);
  }

  private carryOut(effect: SettingsEffect): void {
    const o = this.o;
    switch (effect.type) {
      case "sound":
        o.sounds.play(effect.sound);
        return;
      case "set":
        o.profile.set(effect.id, effect.value);
        return;
      case "reset":
        o.profile.resetAll(effect.ids);
        return;
      case "preview":
        if (o.preview) o.preview(effect.bus);
        else o.sounds.play("adjust");
        return;
      case "capture":
        if (effect.on) (this.capture ??= this.makeCapture()).start(firstPad());
        else this.capture?.stop();
        return;
      case "action":
        if (effect.id === "export-bug-report") void this.runBugReportExport();
        else if (effect.id === "check-updates") void this.runUpdateCheck();
        return;
      case "close":
        o.close();
        return;
    }
  }

  private async runBugReportExport(): Promise<void> {
    if (this.exportingReport || this.disposed || !this.o.exportBugReport) return;
    this.exportingReport = true;
    this.view.setActionStatus("export-bug-report", "Exporting…", false);
    try {
      const res = await this.o.exportBugReport();
      if (this.disposed) return;
      if (res.ok) {
        const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
        const gpuFacts = this.o.facts ? this.o.facts() : [];
        const issueUrl = buildBugReportIssueUrl({
          platform: issuePlatformFor({ desktop: this.o.desktop, userAgent: ua }),
          version: BUILD ? buildLabel(BUILD) : APP_VERSION,
          filename: res.filename,
          ...(gpuFacts.length > 0 ? { gpuFacts } : {}),
        });
        this.view.setActionStatus(
          "export-bug-report",
          `Saved ${res.filename} — create a GitHub issue & attach it:`,
          false,
          { label: "Open GitHub Issues ↗", href: issueUrl },
          `Saved to ${res.path}`,
        );
      } else this.view.setActionStatus("export-bug-report", res.error, true);
    } catch (err) {
      if (!this.disposed) this.view.setActionStatus("export-bug-report", err instanceof Error ? err.message : "Export failed.", true);
    } finally {
      this.exportingReport = false;
    }
  }

  private async runUpdateCheck(): Promise<void> {
    if (this.checkingUpdates || this.disposed || !this.o.checkForUpdates) return;
    this.checkingUpdates = true;
    this.view.setActionStatus("check-updates", "Checking GitHub Releases…", false);
    try {
      const res = await this.o.checkForUpdates();
      if (this.disposed) return;
      if (res.status === "available") {
        this.view.setActionStatus(
          "check-updates",
          `v${res.notice.version} available — update from the Main Menu footer`,
          false,
          { label: "Release notes ↗", href: res.notice.url },
        );
      } else if (res.status === "up-to-date") {
        this.view.setActionStatus("check-updates", `Up to date (v${res.current})`, false);
      } else {
        this.view.setActionStatus("check-updates", res.message, true);
      }
    } catch (err) {
      if (!this.disposed) this.view.setActionStatus("check-updates", err instanceof Error ? err.message : "Update check failed.", true);
    } finally {
      this.checkingUpdates = false;
    }
  }

  private makeCapture(): KeyCapture {
    return new KeyCapture({ token: (token) => this.apply({ type: "captured", token }, 0), cancel: () => this.apply({ type: "capture-cancel" }, 0) });
  }

  private heard(_def: SettingDef): void {
    if (!this.applying && this.open) this.view.render(this.state);
  }
}
