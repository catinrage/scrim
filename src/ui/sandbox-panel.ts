/**
 * The sandbox panel (PLAN §4 "Sandbox panel (F1)"): a drawer on the right.
 * Time of day (presets and a slider) and the moonlight (a darker night: 100 %
 * the night as it always was), the weather (a preset, its intensity,
 * the wind's strength and bearing: client/weather.ts), fog of war and sound pings, god mode,
 * infinite ammo and grenades, no reloads, armour, friendly fire, solid soldiers, the
 * game mode and the map (ui/mode-picker.ts: another starts a match in this one's place), bots per
 * team (a row for each team in play, in its name and colour), their
 * difficulty (Easy … Expert) and AI and fire switches, taking control of any
 * soldier (ui/take-control.ts: the picker; "Back to <your name>"), slow motion, the
 * Give group (ui/give-picker.ts: any item into the player's hands, refill
 * ammo), the Vehicles group (ui/vehicles-picker.ts: a pickup or a Humvee ahead
 * of the player, remove them all), and the debug views. Every control writes
 * `settings` and calls applySettings(), or dispatches one of the sim's actions
 * (bots, give, vehicles), so each one really changes the game.
 */
import type { SandboxSettings, SlowMotion } from "../client/settings";
import { TIME_PRESETS } from "../client/sky";
import { MAX_WIND, PRESET_WIND, WEATHER_KINDS, type WeatherKind } from "../client/weather";
import { teamCss } from "../client/looks/team-looks";
import { BOT_DIFFICULTIES } from "../sim/content";
import type { Dispatch } from "../sim/actions";
import type { SimView } from "../sim/view";
import { teamDef } from "../sim/teams/teams";
import type { TeamId } from "../sim/types";
import { fromHtml, part } from "./dom";
import { choice, group, percent, slider, stepper, toggle, type Control } from "./form";
import { givePicker } from "./give-picker";
import { controlButtons } from "./take-control";
import { vehiclesPicker } from "./vehicles-picker";
import { mapGroup, modeGroup } from "./mode-picker";
import type { MatchChange } from "../client/system";
import { clockText, dayPart } from "./format";
import { addBot, botCount, MAX_BOTS_PER_TEAM, removeBot, type RosterHost } from "./roster";
import { intensityText, WEATHER_NAME, windFromText, windText } from "./weather-format";

export interface PanelHandlers {
  /** A setting changed: push it into the game (applySettings). */
  changed(): void;
  /** Ask the sim for something (ClientContext.dispatch): the bots' rows, the Give and Vehicles groups. */
  dispatch: Dispatch;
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

type Flag = "fogOfWar" | "soundPings" | "godMode" | "infiniteAmmo" | "noReloads" | "armour" | "friendlyFire" | "solidSoldiers" | "buildCaps" | "botsAi" | "botsFire" | "showHitboxes" | "showBulletRays" | "showOcclusion" | "showStats";

export class SandboxPanel {
  readonly root: HTMLElement;
  private readonly controls: Control[] = [];

  constructor(
    mount: HTMLElement,
    private readonly settings: SandboxSettings,
    private readonly sim: () => SimView,
    private readonly h: PanelHandlers,
  ) {
    this.root = fromHtml(`
      <aside class="sandbox" data-ui="sandbox" aria-label="Sandbox" hidden>
        <header class="sandbox-head">
          <p class="eyebrow">Sandbox</p>
          <button class="sandbox-close" type="button" data-action="close" aria-label="Close the sandbox panel"><kbd>F1</kbd></button>
        </header>
        <div class="sandbox-body" data-ui="sandbox-body"></div>
        <footer class="sandbox-foot">
          <button class="text-button" type="button" data-action="restart">Restart the yard</button>
        </footer>
      </aside>`);
    const s = settings;
    const time = slider({
      label: "Hour",
      min: 0,
      max: 24,
      step: 0.25,
      format: (v) => `${clockText(v)} · ${dayPart(v)}`,
      get: () => s.timeOfDay,
      set: (v) => this.set(() => (s.timeOfDay = v)),
    });
    const preset = choice<number>({
      label: "Time of day",
      options: [
        { value: TIME_PRESETS.noon, label: "Noon" },
        { value: TIME_PRESETS.golden, label: "Golden" },
        { value: TIME_PRESETS.night, label: "Night" },
      ],
      get: () => s.timeOfDay,
      set: (v) => this.set(() => (s.timeOfDay = v)),
    });
    const moon = slider({
      label: "Moonlight",
      min: 0,
      max: 1,
      step: 0.05,
      format: percent,
      get: () => s.moonlight,
      set: (v) => this.set(() => (s.moonlight = v)),
    });
    const slow = choice<SlowMotion>({
      label: "Slow motion",
      options: [
        { value: 1, label: "1×", key: "full" },
        { value: 0.5, label: "½×", key: "half" },
        { value: 0.25, label: "¼×", key: "quarter" },
      ],
      get: () => s.slowMotion,
      set: (v) => this.set(() => (s.slowMotion = v)),
    });
    const body = part(this.root, "sandbox-body");
    body.append(
      group("Light", this.keep([preset, time, moon])),
      group("Weather", this.keep(this.weather())),
      group("World", [this.flag("Fog of war", "fogOfWar"), this.flag("Sound pings", "soundPings"), this.keep([slow])[0]!]),
      group("Rules", [
        this.flag("God mode", "godMode"),
        this.flag("Infinite ammo", "infiniteAmmo", "And grenades"),
        this.flag("No reloads", "noReloads", "Magazines never run dry"),
        this.flag("Armour", "armour", "From the next spawn"),
        this.flag("Friendly fire", "friendlyFire", "Teammates can hurt each other"),
        this.flag("Solid soldiers", "solidSoldiers", "Off: soldiers pass through each other"),
        this.flag("Building caps", "buildCaps", "Off: build as many of each as you like"),
      ]),
      // The game mode and the map (ui/mode-picker.ts): another starts a match in this one's place.
      modeGroup(() => this.sim().state.mode.id, h.change),
      mapGroup(() => this.sim().map.data.def.id, h.change, this.sim().state.mode.id),
      group("Bots", [
        ...this.sim().state.teams.map((_, t) => this.team(t)),
        this.difficulty(),
        this.flag("Bots think", "botsAi", "Off: they stand still"),
        this.flag("Bots fire", "botsFire", "Off: they aim, never shoot"),
        this.control(),
      ]),
      this.keep([givePicker(sim, () => h.localId?.() ?? -1, h.dispatch)])[0]!.node,
      // Phase 8: spawn a pickup or a Humvee ahead of the player, take them all away (ui/vehicles-picker.ts).
      this.keep([vehiclesPicker(sim, () => h.localId?.() ?? -1, h.dispatch)])[0]!.node,
      group("Debug views", [
        this.flag("Hitboxes", "showHitboxes"),
        this.flag("Bullet rays", "showBulletRays"),
        this.flag("Occlusion rows", "showOcclusion", "Sight and lamp shadows"),
        this.flag("Frame stats", "showStats", "Timings, lights, particles"),
      ]),
    );
    mount.append(this.root);
    this.root.addEventListener("click", this.onClick);
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  show(on: boolean): void {
    this.root.hidden = !on;
    if (on) this.sync();
  }

  sync(): void {
    for (const c of this.controls) c.sync();
  }

  private set(write: () => void): void {
    write();
    this.h.changed();
    this.sync();
  }

  private keep(list: Control[]): Control[] {
    this.controls.push(...list);
    return list;
  }

  /** The weather: a preset (it sets its own wind strength), how much of it, and the wind's strength and bearing. */
  private weather(): Control[] {
    const s = this.settings;
    const kind = choice<WeatherKind>({
      label: "Weather",
      options: WEATHER_KINDS.map((k) => ({ value: k, label: WEATHER_NAME[k] })),
      get: () => s.weather,
      set: (v) =>
        this.set(() => {
          s.weather = v;
          s.windStrength = PRESET_WIND[v];
        }),
    });
    kind.node.querySelector(".segmented")?.classList.add("segmented--wrap");
    const intensity = slider({
      label: "Intensity",
      min: 0,
      max: 1,
      step: 0.05,
      format: (v) => intensityText(s.weather, v),
      get: () => s.weatherIntensity,
      set: (v) => this.set(() => (s.weatherIntensity = v)),
    });
    const wind = slider({
      label: "Wind",
      min: 0,
      max: MAX_WIND,
      step: 0.5,
      format: windText,
      get: () => s.windStrength,
      set: (v) => this.set(() => (s.windStrength = v)),
    });
    const from = slider({
      label: "Wind from",
      min: 0,
      max: 359,
      step: 1,
      format: windFromText,
      get: () => s.windFrom,
      set: (v) => this.set(() => (s.windFrom = v)),
    });
    return [kind, intensity, wind, from];
  }

  /** Take control of any soldier (the picker), and back to the player's own while controlling another. */
  private control(): Control {
    const h = this.h;
    const homeName = (): string | null => {
      const home = h.homeId?.() ?? -1;
      return home >= 0 && home !== h.localId?.() ? (this.sim().soldier(home)?.name ?? null) : null;
    };
    return this.keep([controlButtons(() => h.pickControl?.(), () => h.backHome?.(), homeName)])[0]!;
  }

  /** How well every bot fights: the difficulties in their registry's order (BOT_DIFFICULTIES). */
  private difficulty(): Control {
    const s = this.settings;
    return this.keep([
      choice<string>({
        label: "Difficulty",
        options: BOT_DIFFICULTIES.all.map((d) => ({ value: d.id, label: d.name, key: d.id })),
        get: () => s.botDifficulty,
        set: (v) => this.set(() => (s.botDifficulty = v)),
      }),
    ])[0]!;
  }

  private flag(label: string, key: Flag, note?: string): Control {
    const s = this.settings;
    return this.keep([toggle({ label, note, get: () => s[key], set: (v) => this.set(() => (s[key] = v)) })])[0]!;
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
        add: () => addBot(this.roster(), team, this.home()),
        remove: () => removeBot(this.roster(), team, this.home()),
      }),
    ])[0]!;
  }

  /** The match as the bots' rows ask it: its state now, and the way to dispatch. */
  private roster(): RosterHost {
    return { state: this.sim().state, dispatch: this.h.dispatch };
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
}
