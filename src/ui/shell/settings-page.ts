/**
 * The settings page inside the shell — for now the game's existing one
 * (ui/menus.ts: Sound, Camera, Graphics, Display, Controls, Kit), in its
 * present look (shell.md SH.4 rebuilds it on the kit, from one registry of
 * settings).
 *
 * It edits the player's own settings — the defaults under what the page
 * remembers (ui/prefs.ts) — not the backdrop's: the scene behind the menu has
 * its own hour and weather, which must never be remembered as the player's.
 * What can be heard or seen at once (the volumes, the graphics quality) the
 * shell copies to the backdrop as it changes (`changed`).
 */
import { DEFAULT_SETTINGS, type SandboxSettings } from "../../client/settings";
import type { SettingsHost } from "../../client/config/host";
import type { NavAction } from "../kit/nav";
import { focusables, Menus, moveFocus, nudge } from "../menus";

/** The player's settings: the defaults under what the page's settings keep (client/config/store.ts). */
export function userSettings(profile: Pick<SettingsHost, "fields">): SandboxSettings {
  return { ...DEFAULT_SETTINGS, ...profile.fields() };
}

export interface SettingsPageHandlers {
  /** A setting changed (it is remembered already). */
  changed(): void;
  /** The page asks to be closed (its Back). */
  close(): void;
}

export class SettingsPage {
  private menus: Menus | null = null;

  constructor(
    private readonly mount: HTMLElement,
    private readonly user: SandboxSettings,
    private readonly profile: SettingsHost,
    private readonly handlers: SettingsPageHandlers,
  ) {}

  get open(): boolean {
    return this.menus !== null && !this.menus.settingsScreen.hidden;
  }

  /** Show the page (built the first time it is asked for), its controls at the settings' values. */
  show(): void {
    const menus = (this.menus ??= this.build());
    menus.sync();
    menus.settingsScreen.hidden = false;
    focusables(menus.settingsScreen)[0]?.focus({ preventScroll: true });
  }

  hide(): void {
    if (this.menus) this.menus.settingsScreen.hidden = true;
  }

  /** A menu action while the page is open: up and down through its controls, left and right on one, accept presses it. */
  act(action: NavAction): void {
    const screen = this.menus?.settingsScreen;
    if (!screen || screen.hidden) return;
    if (action === "back") return this.handlers.close();
    if (action === "up" || action === "down") return moveFocus(screen, action === "up" ? -1 : 1);
    const active = document.activeElement instanceof HTMLElement && screen.contains(document.activeElement) ? document.activeElement : null;
    if (!active) return moveFocus(screen, 1);
    if (action === "accept") active.click();
    else nudge(active, action === "right" ? 1 : -1);
  }

  dispose(): void {
    this.menus?.pause.remove();
    this.menus?.settingsScreen.remove();
    this.menus = null;
  }

  private build(): Menus {
    const nothing = (): void => {};
    return new Menus(this.mount, this.user, "", {
      resume: nothing,
      restart: nothing,
      openSettings: nothing,
      openSandbox: nothing,
      back: () => this.handlers.close(),
      changed: () => {
        // Kept, and applied to the scene behind (the player's own alone: client/config/apply.ts).
        this.profile.adopt(this.user);
        this.handlers.changed();
      },
    });
  }
}
