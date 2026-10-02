/**
 * The pause menu and its settings screen (PLAN §4: "Esc — pause, reusing
 * Sonic Sense's menu style: resume, settings, restart"). Menu items with
 * glowing rings in Cinzel, a controls card in keycaps, and a settings screen
 * of sliders and switches that write `settings`, apply them and remember
 * them (prefs.ts).
 */
import type { SandboxSettings } from "../client/settings";
import { el, formatKeys, fromHtml, part } from "./dom";
import { choice, group, percent, slider, toggle, type Control } from "./form";
import { kitPicker } from "./kit-picker";
import type { GraphicsQuality } from "../client/quality";

export interface MenuHandlers {
  resume(): void;
  restart(): void;
  openSettings(): void;
  openSandbox(): void;
  back(): void;
  /** A setting changed (apply it, remember it). */
  changed(): void;
  // appended (the session: a match that ends inside the page, client/session)
  /** Back to the main menu; absent: the page has none, and the pause menu does not offer it. */
  leave?(): void;
}

/** PLAN §4's control table, as the pause menu lists it. */
export const CONTROLS: readonly (readonly [string, string])[] = [
  ["[W][A][S][D]", "Move"],
  ["[Mouse]", "Aim · [LMB] fire, throw to the cursor · [RMB] scope, stab"],
  ["[R]", "Reload"],
  ["[1][2][3][4]", "Weapons · [4] again: grenade kind"],
  ["[Wheel] [Q]", "Next · last weapon"],
  ["[Shift]", "Walk: quiet and steady"],
  ["[C]", "Crouch: low behind cover, slow, silent, steady (hold or toggle: Settings)"],
  ["[E] [G]", "Pick up · drop"],
  ["[F]", "Flashlight"],
  ["[7] [6]", "Bandage · medkit (hold [LMB]) · ammo box (hold [LMB] to put down)"],
  ["[X] [N]", "Gas mask · night vision or thermal goggles on or off"],
  ["[Tab]", "Scoreboard"],
  ["[M]", "Radar zoom: near · far · whole map"],
  ["[MMB] [Alt]+[LMB] [Z]", "Ping for your team · hold for the wheel: enemy, go, defend, help, danger"],
  ["[F1] [`]", "Sandbox panel"],
  ["[Space]", "Respawn"],
];

const item = (action: string, label: string, meta = ""): string =>
  `<button class="menu-item" type="button" data-action="${action}"><span class="menu-ring"></span><span class="menu-label">${label}</span>${meta ? `<span class="menu-meta">${meta}</span>` : ""}</button>`;

export class Menus {
  readonly pause: HTMLElement;
  readonly settingsScreen: HTMLElement;
  private readonly controls: Control[] = [];

  constructor(
    mount: HTMLElement,
    private readonly settings: SandboxSettings,
    mapName: string,
    private readonly h: MenuHandlers,
    /** The game being played, under the map's name. */
    modeName = "Sandbox",
  ) {
    this.pause = fromHtml(`
      <section class="screen screen--menu" data-ui="pause" aria-label="Paused" hidden>
        <div class="menu-panel">
          <div class="menu-column">
            <p class="eyebrow">Paused</p>
            <h2 class="menu-title" data-ui="map-name"></h2>
            <p class="menu-sub" data-ui="mode-name"></p>
            <nav class="menu">
              ${item("resume", "Resume", "<kbd>Esc</kbd>")}
              ${item("settings", "Settings")}
              ${item("sandbox", "Sandbox", "<kbd>F1</kbd>")}
              ${item("restart", "Restart")}
              ${h.leave ? item("leave", "Main menu") : ""}
            </nav>
          </div>
          <dl class="controls-card" data-ui="controls"></dl>
        </div>
      </section>`);
    part(this.pause, "map-name").textContent = mapName;
    part(this.pause, "mode-name").textContent = modeName;
    const card = part(this.pause, "controls");
    for (const [keys, what] of CONTROLS) {
      card.append(fromHtml(`<dt>${formatKeys(keys)}</dt>`), fromHtml(`<dd>${formatKeys(what)}</dd>`));
    }

    this.settingsScreen = fromHtml(`
      <section class="screen screen--menu" data-ui="settings" aria-label="Settings" hidden>
        <div class="settings-panel">
          <p class="eyebrow">Settings</p>
          <h2 class="menu-title">Sound &amp; Sight</h2>
          <div class="settings-grid" data-ui="settings-grid"></div>
          <button class="text-button" type="button" data-action="back">Back</button>
        </div>
      </section>`);
    const grid = part(this.settingsScreen, "settings-grid");
    // Three columns: Graphics sits under Camera (the shortest), not alone on a second row.
    const middle = el("div", "settings-column");
    middle.append(
      group("Camera", [
        this.slide("View", "viewHeight", 9, 26, 0.5, (v) => `${v.toFixed(1)} tiles`),
        this.slide("Height", "cameraHeight", 12, 34, 0.2, (v) => `${v.toFixed(1)} m`),
        this.flag("Screen shake", "screenShake"),
      ]),
      group("Graphics", [this.quality()]),
    );
    // The crouch round's Controls sit under Display, the shortest column (the screen keeps its height and focus order).
    const right = el("div", "settings-column");
    right.append(
      group("Display", [
        this.flag("Damage numbers", "damageNumbers"),
        this.flag("Hit flash", "hitFlash", "The crosshair lights on a hit"),
        this.flag("Fog of war", "fogOfWar", "Walls hide what you cannot see"),
        this.flag("Sound pings", "soundPings", "Rings where unseen shots ring out"),
      ]),
      group("Controls", [this.crouchMode()]),
    );
    grid.append(
      group("Sound", [
        this.slide("Master", "volumeMaster", 0, 1, 0.01, percent),
        this.slide("Effects", "volumeSfx", 0, 1, 0.01, percent),
        this.slide("Ambience", "volumeAmbience", 0, 1, 0.01, percent),
      ]),
      middle,
      right,
    );
    // The kit worn on each team (ui/kit-picker.ts), across the whole screen under the rest.
    const kit = kitPicker(settings, () => this.h.changed());
    this.controls.push(kit);
    grid.append(group("Kit", [kit], "group--kit"));
    mount.append(this.pause, this.settingsScreen);
    for (const screen of [this.pause, this.settingsScreen]) screen.addEventListener("click", this.onClick);
  }

  /** Pull every control's value from the settings. */
  sync(): void {
    for (const c of this.controls) c.sync();
  }

  private slide(label: string, key: "volumeMaster" | "volumeSfx" | "volumeAmbience" | "viewHeight" | "cameraHeight", min: number, max: number, stepSize: number, format: (v: number) => string): Control {
    const c = slider({
      label,
      min,
      max,
      step: stepSize,
      format,
      get: () => this.settings[key],
      set: (v) => {
        this.settings[key] = v;
        this.h.changed();
      },
    });
    this.controls.push(c);
    return c;
  }

  /** Graphics quality (client/quality.ts): the resolution ceiling and the light, particle and bloom budgets. */
  private quality(): Control {
    const c = choice<GraphicsQuality>({
      label: "Quality",
      note: "Resolution, lamps, particles and glow",
      options: [
        { value: "low", label: "Low" },
        { value: "medium", label: "Medium" },
        { value: "high", label: "High" },
      ],
      get: () => this.settings.graphicsQuality,
      set: (v) => {
        this.settings.graphicsQuality = v;
        this.h.changed();
      },
    });
    this.controls.push(c);
    return c;
  }

  /** How C crouches: while held (off), or on and off with each press (on) — the crouch round, client/controls.ts. */
  private crouchMode(): Control {
    const c = toggle({
      label: "Toggle crouch",
      note: "C on and off; off, hold C down",
      get: () => this.settings.crouch === "toggle",
      set: (v) => {
        this.settings.crouch = v ? "toggle" : "hold";
        this.h.changed();
      },
    });
    this.controls.push(c);
    return c;
  }

  private flag(label: string, key: "screenShake" | "damageNumbers" | "hitFlash" | "fogOfWar" | "soundPings", note?: string): Control {
    const c = toggle({
      label,
      note,
      get: () => this.settings[key],
      set: (v) => {
        this.settings[key] = v;
        this.h.changed();
      },
    });
    this.controls.push(c);
    return c;
  }

  private onClick = (e: Event): void => {
    const action = (e.target as HTMLElement).closest<HTMLElement>("[data-action]")?.dataset.action;
    switch (action) {
      case "resume":
        this.h.resume();
        break;
      case "settings":
        this.h.openSettings();
        break;
      case "sandbox":
        this.h.openSandbox();
        break;
      case "restart":
        this.h.restart();
        break;
      case "leave":
        this.h.leave?.();
        break;
      case "back":
        this.h.back();
        break;
    }
  };
}

/** Buttons and inputs that can take focus in `root`, in order. */
export function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("button, input")].filter(
    (n) => !(n as HTMLButtonElement).disabled && n.offsetParent !== null,
  );
}

/** Slider steps per full range for a key press or a d-pad tap. */
const NUDGE_STEPS = 24;

/**
 * ← / → (or the d-pad) on a focused control: a slider moves by 1/24 of its
 * range (snapped to its step, firing "input" as a drag does); in a segmented
 * choice the next option is focused and chosen. Returns false for anything else.
 */
export function nudge(node: HTMLElement, dir: 1 | -1): boolean {
  if (node instanceof HTMLInputElement && node.type === "range") {
    const min = Number(node.min);
    const max = Number(node.max);
    const step = Number(node.step) || 1;
    const by = Math.max(step, Math.round((max - min) / NUDGE_STEPS / step) * step);
    const value = Math.min(max, Math.max(min, Number(node.value) + dir * by));
    if (value === Number(node.value)) return true;
    node.value = String(value);
    node.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }
  // A choice that acts at once (the game mode: it reopens the page) is pressed, never nudged into.
  const row = node.closest(".segmented");
  if (!row || row.closest("[data-no-nudge]")) return false;
  const options = [...row.querySelectorAll<HTMLElement>(".segment")];
  const next = options[options.indexOf(node) + dir];
  if (next) {
    next.focus({ preventScroll: false });
    next.click();
  }
  return true;
}

/** Move focus by `dir` through `root`'s controls (wrapping). */
export function moveFocus(root: HTMLElement, dir: 1 | -1): void {
  const items = focusables(root);
  if (items.length === 0) return;
  const idx = items.indexOf(document.activeElement as HTMLElement);
  const next = items[(idx + dir + items.length) % items.length]!;
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: "nearest" });
}

