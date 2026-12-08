/**
 * The pages over the main menu (ui/shell/shell.ts): Settings (ui/settings:
 * the same page a match's pause menu opens) and Replays (ui/replays) — each
 * built when first asked for, shown in the menu's own frame with the scene
 * live behind it, and handed the devices' actions while it is up. One is up
 * at a time; its way back is the menu, where it was left.
 */
import type { PreviewBus } from "../../audio/ui-bus";
import type { SettingsHost } from "../../client/config/host";
import type { WatchedTape } from "../../client/replay-driver";
import type { ReplayStore } from "../../client/replays/store";
import type { UpdateCheckDetail } from "../../client/update-check";
import type { NavAction, NavDevice } from "../kit/nav";
import type { UiSounds } from "../kit/sounds";
import { ReplaysScreen } from "../replays/screen";
import { bugReportExporter } from "../settings/bug-report";
import { videoFacts } from "../settings/gpu";
import { SettingsScreen } from "../settings/screen";

export type ShellPage = "settings" | "replays";

export interface ShellPagesOptions {
  /** The menu's root: a page stands inside it. */
  readonly root: HTMLElement;
  readonly profile: SettingsHost;
  readonly sounds: UiSounds;
  /** Inside the desktop app: the settings page shows the window's row. */
  readonly desktop: boolean;
  /** The shot harness's page: nothing animates. */
  readonly still: boolean;
  /** The player's replays (absent: this page keeps none, and has no Replays page). */
  readonly replays?: ReplayStore;
  /** A page's number in the main list, as its head prints it ("§ 03"). */
  mark(page: ShellPage): string;
  /** The device in hand, as a page comes up. */
  device(): NavDevice;
  /** What shows now: a page, or the menu again (`ShellView.setLayer`; the menu prints itself afresh). */
  layer(layer: "menu" | ShellPage): void;
  /** An audio level changed on the settings page: a short sound at the level its bus has now. */
  preview(bus: PreviewBus): void;
  /** Watch a tape in the place of the menu (the session's). False: not now. */
  watch(tape: WatchedTape): boolean;
  /** Manual live update check triggered from Settings › Game › Check for updates. */
  checkForUpdates?(): Promise<UpdateCheckDetail>;
}

export class ShellPages {
  private settings: SettingsScreen | null = null;
  private replays: ReplaysScreen | null = null;

  constructor(private readonly o: ShellPagesOptions) {}

  /** The page that is up (null: the menu itself). */
  get open(): ShellPage | null {
    return this.settings?.open ? "settings" : this.replays?.open ? "replays" : null;
  }

  /** The settings page waits for a key to bind: the devices are its alone. */
  get capturing(): boolean {
    return this.settings?.capturing === true;
  }

  /** A line of the settings page is being typed on (the player's name): the keys are the line's. */
  get typing(): boolean {
    return this.settings?.typing === true;
  }

  /** Bring a page up over the menu (nothing for Replays on a page that keeps none). */
  show(page: ShellPage): void {
    const o = this.o;
    if (page === "replays" && !o.replays) return;
    o.layer(page);
    if (page === "settings") {
      const settings = (this.settings ??= this.makeSettings());
      settings.setDevice(o.device());
      settings.show();
      return;
    }
    const replays = (this.replays ??= this.makeReplays(o.replays!));
    replays.setDevice(o.device());
    replays.show();
  }

  /** A device's action, for the page that is up. False: none is — it is the menu's. */
  act(action: NavAction): boolean {
    if (this.settings?.open) this.settings.act(action);
    else if (this.replays?.open) this.replays.act(action);
    else return false;
    return true;
  }

  setDevice(device: NavDevice): void {
    this.settings?.setDevice(device);
    this.replays?.setDevice(device);
  }

  /** Once a frame while the menu runs. */
  update(): void {
    this.settings?.update();
  }

  dispose(): void {
    this.settings?.dispose();
    this.replays?.dispose();
    this.settings = null;
    this.replays = null;
  }

  private makeSettings(): SettingsScreen {
    const o = this.o;
    const exportReport = bugReportExporter(o.profile, videoFacts);
    return new SettingsScreen(o.root, {
      profile: o.profile,
      sounds: o.sounds,
      back: "Main",
      mark: o.mark("settings"),
      desktop: o.desktop,
      still: o.still,
      close: () => {
        this.settings?.hide();
        o.layer("menu");
      },
      preview: (bus) => o.preview(bus),
      facts: videoFacts,
      ...(exportReport ? { exportBugReport: exportReport } : {}),
      ...(o.checkForUpdates ? { checkForUpdates: o.checkForUpdates } : {}),
    });
  }

  private makeReplays(store: ReplayStore): ReplaysScreen {
    const o = this.o;
    return new ReplaysScreen(o.root, {
      store,
      sounds: o.sounds,
      back: "Main",
      mark: o.mark("replays"),
      still: o.still,
      close: () => {
        this.replays?.hide();
        o.layer("menu");
      },
      watch: (tape) => o.watch(tape),
    });
  }
}
