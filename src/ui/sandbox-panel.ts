/**
 * The sandbox panel (PLAN §4 "Sandbox panel (F1)"): a drawer on the right, in
 * the UI kit's print (ui/form.ts: the kit's slider, switch, choice and
 * chevrons on its own rows). What it lists of the match's settings it takes
 * from the registry (client/config: the `sandbox` and `debug` tabs, group by
 * group — the hour and the moon, the weather and its wind, the clock's speed,
 * the rules, the bots, the debug views — and the two rules of the match the
 * settings page has too, the fog of war and the sound pings), and every one
 * is read and set through the page's settings (client/config/host.ts): set,
 * it is applied at once — a rule of the match as an action — and what is
 * remembered is kept.
 *
 * Beside them: the hour's presets, the game mode and the map
 * (ui/mode-picker.ts: another starts a match in this one's place), the bots
 * of each team in play (a row in its name and colour), taking control of any
 * soldier (ui/take-control.ts), the Give group (ui/give-picker.ts) and the
 * Vehicles group (ui/vehicles-picker.ts) — those ask the sim by its actions.
 */
import { formatSetting, settingById, settingsOf, type SettingDef, type SettingValue } from "../client/config";
import type { SettingsHost } from "../client/config/host";
import { HOUR_PRESETS } from "../client/config/defs-sandbox";
import type { WeatherKind } from "../client/weather";
import { teamCss } from "../client/looks/team-looks";
import { requestBy, type Dispatch, type Request } from "../sim/actions";
import type { SimView } from "../sim/view";
import { teamDef } from "../sim/teams/teams";
import type { TeamId } from "../sim/types";
import { fromHtml, part } from "./dom";
import { choice, group, slider, stepper, toggle, type Control } from "./form";
import { givePicker } from "./give-picker";
import { GiveTip } from "./give-tip";
import type { KeyLabels } from "./key-labels";
import { controlButtons, homeName } from "./take-control";
import { vehiclesPicker } from "./vehicles-picker";
import { mapGroup, modeGroup } from "./mode-picker";
import type { MatchChange } from "../client/system";
import { clockText, dayPart } from "./format";
import { addBot, botCount, MAX_BOTS_PER_TEAM, removeBot, type RosterHost } from "./roster";
import { intensityText, windFromText, windText } from "./weather-format";

export interface PanelHandlers {
  /** Ask the sim for something (ClientContext.dispatch). */
  dispatch: Dispatch;
  /**
   * Ask it and hear what came of it once that is known (ClientContext.request): the bots' rows, the Give and Vehicles
   * groups show what a click did when the match has answered. Absent: `dispatch`'s answer, at once.
   */
  request?: Request;
  close(): void;
  restart(): void;
  /** The player's soldier id (the Give group gives to it). */
  localId?(): number;
  // appended (the sandbox tools: take control, ui/take-control.ts)
  /** The player's own soldier (the bots rows never count or remove it while the AI drives it). */
  homeId?(): number;
  /** Open the take-control picker (the panel closes). */
  pickControl?(): void;
  /** Back to the player's own soldier. */
  backHome?(): void;
  // appended (the session: another match inside the page, client/session)
  /** Another mode or map in the match's place; absent: the page reopens at the address that names it. */
  change?(to: MatchChange): void;
}

/** The rules of the match the settings page lists too: here they stand with the world's. */
const WORLD_RULES: readonly string[] = ["rules.fog", "rules.shared_vision", "rules.sound_pings"];

/**
 * How the panel prints a number where it says more than the registry's plain one: the hour with its part of the day,
 * the wind on the Beaufort scale, the bearing as a compass point, the weather's measure in words. (`get`: the other
 * settings' values.) A setting not here prints as its definition does.
 */
const PRINT: Readonly<Record<string, (value: number, get: (id: string) => SettingValue) => string>> = {
  "env.hour": (v) => `${clockText(v)} · ${dayPart(v)}`,
  "env.weather_intensity": (v, get) => intensityText(get("env.weather") as WeatherKind, v),
  "env.wind": (v) => windText(v),
  "env.wind_from": (v) => windFromText(v),
};

/** The small print under a switch: its definition's help as a line — without its full stop, and without saying that it is a rule of the match (here they all are). */
const noteOf = (def: SettingDef): string | undefined => def.help.replace(/ A rule of the match\.$/, "").replace(/\.$/, "") || undefined;

export class SandboxPanel {
  readonly root: HTMLElement;
  private readonly controls: Control[] = [];
  /** The way its groups ask the match and hear the answer. */
  private readonly request: Request;
  /** The Give list's card: what an item is and how it is used. */
  private readonly tip: GiveTip;

  constructor(
    mount: HTMLElement,
    /** The page's settings, live: every row reads and sets through them. */
    private readonly host: SettingsHost,
    private readonly sim: () => SimView,
    private readonly h: PanelHandlers,
  ) {
    this.request = h.request ?? requestBy((action) => h.dispatch(action));
    this.root = fromHtml(`
      <aside class="kit sandbox" data-ui="sandbox" aria-label="Sandbox" hidden>
        <header class="sandbox-head">
          <p class="sandbox-title"><span class="k-label k-label--gold">§</span><span class="k-label">Sandbox</span></p>
          <button class="sandbox-close" type="button" data-action="close" aria-label="Close the sandbox panel"><kbd>F1</kbd></button>
        </header>
        <div class="sandbox-body" data-ui="sandbox-body"></div>
        <footer class="sandbox-foot">
          <button class="text-button" type="button" data-action="restart">Restart the yard</button>
        </footer>
      </aside>`);
    // The hour's presets: the same setting as the slider under them, set to a named hour.
    const preset = choice<number>({
      label: "Time of day",
      options: [
        { value: HOUR_PRESETS.noon, label: "Noon" },
        { value: HOUR_PRESETS.golden, label: "Golden" },
        { value: HOUR_PRESETS.night, label: "Night" },
      ],
      get: () => Number(host.get("env.hour")),
      set: (v) => this.set("env.hour", v),
    });
    const rows = (name: string): Control[] => this.rowsOf(name);
    const body = part(this.root, "sandbox-body");
    body.append(
      group("Light", [...this.keep([preset]), ...rows("Light")]),
      group("Weather", rows("Weather")),
      group("World", [...WORLD_RULES.flatMap((id) => this.rowOf(id)), ...rows("World")]),
      group("Rules", rows("Rules")),
      // The game mode and the map (ui/mode-picker.ts): another starts a match in this one's place.
      modeGroup(() => this.sim().state.mode.id, h.change),
      mapGroup(() => this.sim().map.data.def.id, h.change, this.sim().state.mode.id),
      group("Bots", [...this.sim().state.teams.map((_, t) => this.team(t)), ...rows("Bots"), this.control()]),
      this.keep([givePicker(sim, () => h.localId?.() ?? -1, this.request)])[0]!.node,
      // Phase 8: spawn a pickup or a Humvee ahead of the player, take them all away (ui/vehicles-picker.ts).
      this.keep([vehiclesPicker(sim, () => h.localId?.() ?? -1, this.request)])[0]!.node,
      group("Debug views", rows("Debug views")),
    );
    this.tip = new GiveTip(this.root);
    mount.append(this.root);
    this.root.addEventListener("click", this.onClick);
  }

  /** What the keys print as in the panel's print (the bindings: ui/key-labels.ts). */
  set keys(labels: KeyLabels) {
    this.tip.keys = labels;
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  show(on: boolean): void {
    this.root.hidden = !on;
    if (on) this.sync();
    else this.tip.hide();
  }

  sync(): void {
    for (const c of this.controls) c.sync();
  }

  /** Set a setting through the page's settings (applied at once, kept if it is remembered), and print the panel again: a pick may bring others with it. */
  private set(id: string, value: SettingValue): void {
    this.host.set(id, value);
    this.sync();
  }

  private keep(list: Control[]): Control[] {
    this.controls.push(...list);
    return list;
  }

  /** The rows of the registry's group `name` among the panel's settings (the `sandbox` and `debug` tabs), in order. */
  private rowsOf(name: string): Control[] {
    return [...settingsOf("sandbox"), ...settingsOf("debug")].filter((d) => d.group === name).map((d) => this.row(d));
  }

  /** The row of setting `id` (none for an id that is no setting). */
  private rowOf(id: string): Control[] {
    const def = settingById(id);
    return def ? [this.row(def)] : [];
  }

  /** A setting's row: the kit's part its type asks for, reading and setting through the page's settings. */
  private row(def: SettingDef): Control {
    const host = this.host;
    const get = (): SettingValue => host.get(def.id);
    if (def.type === "toggle") return this.keep([toggle({ label: def.label, note: noteOf(def), get: () => get() === true, set: (v) => this.set(def.id, v) })])[0]!;
    if (def.type === "range") {
      const print = PRINT[def.id];
      return this.keep([
        slider({
          label: def.label,
          min: def.min ?? 0,
          max: def.max ?? 1,
          step: def.step ?? 0,
          format: (v) => (print ? print(v, (id) => host.get(id)) : formatSetting(def, v)),
          get: () => Number(get()),
          set: (v) => this.set(def.id, v),
        }),
      ])[0]!;
    }
    return this.keep([
      choice<SettingValue>({
        label: def.label,
        options: (def.choices ?? []).map((c) => ({ value: c.value, label: c.label, key: c.name ?? String(c.value) })),
        get,
        set: (v) => this.set(def.id, v),
      }),
    ])[0]!;
  }

  /** Take control of any soldier (the picker), and back to the player's own while controlling another. */
  private control(): Control {
    const h = this.h;
    const own = (): string | null => homeName(this.sim(), h.homeId?.() ?? -1, h.localId?.() ?? -1);
    return this.keep([controlButtons(() => h.pickControl?.(), () => h.backHome?.(), own)])[0]!;
  }

  /** A team's bots: its name in its colour, − n +. */
  private team(team: TeamId): Control {
    const st = this.sim().state;
    const color = teamCss(st, team);
    return this.keep([
      stepper({
        label: teamDef(st, team).name,
        ...(color ? { color } : {}),
        min: 0,
        max: MAX_BOTS_PER_TEAM,
        get: () => botCount(this.sim(), team, this.home()),
        // (The count is read again once the match has answered: its state is then the one that shows the change.)
        add: () => addBot(this.roster(), team, this.home(), () => this.sync()),
        remove: () => removeBot(this.roster(), team, this.home(), () => this.sync()),
      }),
    ])[0]!;
  }

  /** The match as the bots' rows ask it: its state now, and the way to ask. */
  private roster(): RosterHost {
    return { state: this.sim().state, dispatch: this.h.dispatch, request: this.request };
  }

  /** The player's own soldier (-1: none given). */
  private home(): number {
    return this.h.homeId?.() ?? -1;
  }

  private onClick = (e: Event): void => {
    const action = (e.target as HTMLElement).closest<HTMLElement>("[data-action]")?.dataset.action;
    if (action === "close") this.h.close();
    else if (action === "restart") this.h.restart();
  };

  /** Clean up tooltip timers, event listeners, and DOM root. */
  dispose(): void {
    this.tip.dispose();
    this.root.removeEventListener("click", this.onClick);
    this.root.remove();
  }
}
