/**
 * The watch bar (docs/plan D23): what a viewer has in the place of a
 * player's controls while a match is watched — a replay today, a live match
 * as a spectator later. This is the glue: the model decides (model.ts), the
 * view prints (view.ts), and what is asked goes to the match through its
 * port (client/spectate.ts `SpectatePort`: nothing here knows of a tape).
 *
 * Its devices are its own. It is no screen of the kit — the match shows, and
 * its keys act at once, each on its control — so it hears the keyboard
 * itself, before the game does and never also with it (`Input.claimKeys`),
 * and a gamepad's buttons once a frame; the stick it leaves to the free
 * camera. It has them while no menu is up (`update`'s `live`) and nothing
 * lies over every screen (the console: ui/kit/nav.ts `navHeld`).
 *
 * The pointer on the timeline holds the match while it drags, and lets it
 * run again as it lets go, if it ran before.
 */
import { registerDebug } from "../../client/debug-ext";
import { teamCss } from "../../client/looks/team-looks";
import type { SpectatePort } from "../../client/spectate";
import type { ClientContext } from "../../client/system";
import type { InputSource } from "../../core/input";
import { teamDef } from "../../sim/teams/teams";
import { firstPad, navHeld, padActions, PadExtras, type NavAction, type NavDevice } from "../kit/nav";
import { UiSounds } from "../kit/sounds";
import { factsOf, initialBar, keyIntent, roundStarts, listShown, markText, padIntent, paceText, reduceBar, repeatsKey, slotKey, tickBar, tickNear, timeText, trackTicks, type BarIntent, type BarState, type TrackTick } from "./model";
import type { DragPhase } from "./timeline";
import { BarView, type BarPrint, type ListRow } from "./view";

/** How near a tick the pointer must be to be told of it, as a share of the track. */
const TIP_REACH = 0.004;

type Keyed = Pick<KeyboardEvent, "code" | "shiftKey" | "altKey" | "ctrlKey" | "metaKey">;

export class ViewerBar {
  private state: BarState = initialBar();
  private readonly view: BarView;
  private readonly sounds: UiSounds;
  private readonly extras = new PadExtras();
  private readonly actions: NavAction[] = [];
  /** No menu is up: the keys and the buttons are the bar's (a match opens with none). */
  private live = true;
  private device: NavDevice = "keys";
  /** The match ran when the pointer took the head: it runs again as the head is let go. */
  private resume = false;
  /** The timeline's ticks, and what they were made of. */
  private ticks: readonly TrackTick[] = [];
  private tickedFor: { readonly marks: unknown; readonly length: number | null } = { marks: null, length: null };
  /** What is watched plays in rounds (more than one begins in it). */
  private rounds = false;
  private readonly offClaim: () => void;
  private readonly offDebug: () => void;
  private disposed = false;

  constructor(
    parent: HTMLElement,
    private readonly ctx: ClientContext,
    private readonly port: SpectatePort,
    /** The shot harness's page: nothing of the bar animates. */
    still = false,
  ) {
    this.sounds = new UiSounds(() => ctx.audio ?? null);
    this.view = new BarView(parent, { act: (intent) => this.act(intent), drag: (fraction, phase) => this.drag(fraction, phase), tip: (fraction) => this.tip(fraction) });
    this.view.root.classList.toggle("is-still", still);
    this.view.setSpeeds(port.speeds);
    window.addEventListener("keydown", this.onKey, true);
    window.addEventListener("pointerdown", this.onPress, true);
    // The bar's key is not the game's, however it reached the page.
    this.offClaim = ctx.input.claimKeys?.((e) => this.intentOf(e) !== null) ?? (() => {});
    this.offDebug = registerDebug("viewer", {
      /** How what is watched stands, and the bar over it. */
      state: () => ({ ...factsOf(this.port), players: this.port.players().map((p) => p.id), list: listShown(this.state), pinned: this.state.pinned, live: this.live, differsAt: this.port.differsAt }),
      /** An intent, as a control of the bar would report it. */
      act: (intent: BarIntent) => this.act(intent),
      /** A key, as the keyboard would give it (true: it was the bar's). */
      key: (code: string, shift = false) => {
        const intent = this.intentOf({ code, shiftKey: shift, altKey: false, ctrlKey: false, metaKey: false });
        if (intent) this.act(intent);
        return intent !== null;
      },
    });
    this.print();
  }

  /** Once a frame: whether the bar has the devices (`live`: no menu is up), a gamepad's buttons, the list's glance, and the print. */
  update(input: Pick<InputSource, "pressed">, realDt: number, live: boolean): void {
    if (this.disposed) return;
    this.live = live;
    const actions = this.actions;
    actions.length = 0;
    // (The shoulders' edges are read either way: a button held as a menu goes is not a press here.)
    this.extras.poll(firstPad(), actions);
    if (live && !navHeld()) {
      padActions(input, actions);
      for (const action of actions) {
        const intent = padIntent(action);
        if (!intent) continue;
        this.setDevice("pad");
        this.act(intent);
      }
    } else if (this.state.pinned) this.state = { ...this.state, pinned: false };
    this.state = tickBar(this.state, realDt);
    this.print();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener("keydown", this.onKey, true);
    window.removeEventListener("pointerdown", this.onPress, true);
    this.offClaim();
    this.offDebug();
    this.view.dispose();
  }

  /** An intent, from whichever device: the model's step, carried out on the port. */
  act(intent: BarIntent): void {
    if (this.disposed) return;
    const step = reduceBar(this.state, intent, factsOf(this.port));
    this.state = step.state;
    const port = this.port;
    for (const effect of step.effects) {
      if (effect.type === "hold") port.hold(effect.on);
      else if (effect.type === "speed") port.setSpeed(effect.speed);
      else if (effect.type === "seek") port.seek?.(effect.step);
      else if (effect.type === "watch") port.watch(effect.id);
      else if (effect.type === "eyes") port.setEyes(effect.on);
      else this.sounds.play(effect.sound);
    }
    this.print();
  }

  // ---------------------------------------------------------------- devices
  /** What this key asks of the bar now, or null: it is not the bar's (a menu is up, the console is, or it is no key of its own). */
  private intentOf(e: Keyed): BarIntent | null {
    if (!this.live || this.disposed || navHeld() || e.altKey || e.ctrlKey || e.metaKey) return null;
    const intent = keyIntent(e.code, e.shiftKey);
    // (Escape is the pause menu's, unless the list stands open to be closed.)
    return intent?.type === "close" && !this.state.pinned ? null : intent;
  }

  private onKey = (e: KeyboardEvent): void => {
    const intent = this.intentOf(e);
    if (!intent) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat && !repeatsKey(intent)) return;
    this.setDevice("keys");
    this.act(intent);
  };

  /** A press anywhere but on the bar closes a list the pointer opened. */
  private onPress = (e: Event): void => {
    if (this.state.pinned && !this.view.holds(e.target)) this.act({ type: "close" });
  };

  private setDevice(device: NavDevice): void {
    if (device === this.device) return;
    this.device = device;
    this.view.setDevice(device);
  }

  /** The pointer on the timeline: the head goes where it is, and the match is held while it has it. */
  private drag(fraction: number, phase: DragPhase): void {
    const port = this.port;
    if (phase === "start") {
      this.resume = !port.held;
      if (this.resume) port.hold(true);
    }
    this.act({ type: "seek", fraction });
    if (phase === "end" && this.resume) {
      this.resume = false;
      port.hold(false);
    }
  }

  // ------------------------------------------------------------------ print
  /** What the pointer over `fraction` of the track is told: the time there, and what the tick it rests on stands for. */
  private tip(fraction: number): string {
    const port = this.port;
    const length = port.length ?? 0;
    const time = timeText(fraction * length, port.rate);
    const tick = tickNear(this.ticks, fraction, TIP_REACH);
    if (!tick) return time;
    const names = new Map(port.players().map((p) => [p.id, p.name]));
    const what = markText(tick.mark, (id) => names.get(id) ?? "");
    return what === "" ? time : `${time} · ${what}${tick.n > 1 ? ` +${tick.n - 1}` : ""}`;
  }

  private rows(): ListRow[] {
    const st = this.ctx.sim.state;
    return this.port.players().map((p, i) => ({ id: p.id, key: slotKey(i), name: p.name, side: st.teams[p.team] ? teamDef(st, p.team).name : "", color: teamCss(st, p.team), alive: p.alive }));
  }

  private print(): void {
    const { port, ctx } = this;
    const length = port.length;
    const seeking = port.seeking;
    const at = seeking ?? port.at;
    if (this.tickedFor.marks !== port.marks || this.tickedFor.length !== length) {
      this.tickedFor = { marks: port.marks, length };
      this.ticks = trackTicks(port.marks, length);
      this.rounds = roundStarts(port.marks).length > 1;
      this.view.setTicks(this.ticks);
    }
    const followed = port.follow >= 0 ? ctx.sim.soldier(port.follow) : undefined;
    const name = followed?.name ?? "";
    const eyes = followed !== undefined && port.eyes;
    const print: BarPrint = {
      tag: length === null ? "Live" : "Replay",
      now: timeText(at, port.rate),
      length: length === null ? null : timeText(length, port.rate),
      fraction: length !== null && length > 0 ? at / length : 0,
      seeking: seeking !== null,
      held: port.held,
      paces: port.speeds.map(paceText),
      pace: port.speeds.indexOf(port.speed),
      follow: followed ? port.follow : -1,
      following: followed ? name : "Free camera",
      color: followed ? teamCss(ctx.sim.state, followed.team) : null,
      fog: eyes ? `${name}'s eyes` : "None",
      eyes,
      warn: port.differsAt >= 0 ? `Not as recorded from ${timeText(port.differsAt, port.rate)}` : "",
      rows: listShown(this.state) ? this.rows() : null,
      pinned: this.state.pinned,
      rounds: this.rounds,
    };
    this.view.render(print);
  }
}
