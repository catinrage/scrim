/**
 * The team menu over a match (CS's M — P here by default, "Pick a side" — and the pause menu's Team:
 * ui/match-screens.ts): the ready step's pick again (ui/shell/pick-screen.ts) over the match the player is in — Auto,
 * each side with who is on it, Spectate where the match allows spectators —, where the player is now marked on its
 * tile. A tile asks the match's server (client/team-port.ts): the menu waits for its word — the player put where it
 * asked, and the menu goes; or why not, in the server's words in its place, and it stays.
 *
 * Its focus is its own, its devices the match screens' (ui/kit/nav.ts); what it prints is read off the match as the
 * client knows it, each frame it is up.
 */
import type { PickView } from "../client/session/pick";
import type { ClientContext } from "../client/system";
import { modeOf } from "../sim/teams/modes";
import { ownSoldier } from "../sim/view";
import { el } from "./dom";
import type { NavAction, NavDevice } from "./kit/nav";
import type { UiSound } from "./kit/sounds";
import { PickPanel, pickOptions, pickStep } from "./shell/pick-screen";

/** What the menu reads of the match. */
export type TeamCtx = Pick<ClientContext, "sim" | "localId" | "watcher" | "team">;

/** Where the player is now (`PickView.current`): the side it plays for — or, come late, will —, "watch" where it watches by its own wish. */
export function currentOf(ctx: Pick<ClientContext, "sim" | "localId" | "watcher">): number | "watch" | undefined {
  const own = ownSoldier(ctx.sim, ctx.localId);
  if (own) return own.team;
  const w = ctx.watcher;
  if (!w) return undefined;
  return w.waits ? w.side : "watch";
}

/**
 * The pick the team menu shows (null: there is no server to ask); `refused`: whether the server's last refusal is to be
 * said (one given while the menu is up); `back`: the way back to the match.
 */
export function teamView(ctx: TeamCtx, refused: boolean, back: () => void): PickView | null {
  const port = ctx.team;
  if (!port) return null;
  const st = ctx.sim.state;
  const ask = port.ask;
  const current = currentOf(ctx);
  return {
    kind: "pick",
    address: "",
    teams: st,
    sides: port.sides(),
    // (A mode that seats whoever comes by its own rule — a night's late joiners are Hollow — offers no side to pick.)
    sided: st.teams.length > 1 && modeOf(ctx.sim).seat === undefined,
    refused: refused ? ask.refused : null,
    pending: ask.pending,
    choose: (side, watch) => port.choose(side, watch === true),
    leave: back,
    ...(st.rules.allowSpectators ? { spectate: true } : {}),
    menu: true,
    ...(current !== undefined ? { current } : {}),
    ...(modeOf(ctx.sim).late === "watches" ? { rounds: true } : {}),
  };
}

export interface TeamMenuHost {
  /** Back to whence it came (Escape, B): the match, or the pause menu. */
  back(): void;
  /** What it asked was done: it goes. */
  done(): void;
  sound(sound: UiSound): void;
}

export class TeamMenu {
  readonly root: HTMLElement;
  private readonly panel: PickPanel;
  private focus = 0;
  private device: NavDevice = "keys";
  /** How many asks the server had answered as the menu came up: a refusal after it is this showing's to say. */
  private opened = 0;
  /** A tile was chosen, and the server has not answered yet. */
  private asked = false;

  constructor(
    parent: HTMLElement,
    private readonly ctx: TeamCtx,
    private readonly host: TeamMenuHost,
  ) {
    this.root = el("section", "kit team-menu");
    this.root.dataset.ui = "team";
    this.root.dataset.nav = this.device;
    this.root.hidden = true;
    this.panel = new PickPanel({ point: (i) => this.point(i), press: (i) => this.press(i) });
    this.root.append(this.panel.root);
    parent.append(this.root);
  }

  get shown(): boolean {
    return !this.root.hidden;
  }

  /** What it shows now (null: nothing — it is down, or there is no server to ask): what a scenario and a test read. */
  view(): PickView | null {
    if (this.root.hidden) return null;
    return teamView(this.ctx, (this.ctx.team?.ask.said ?? 0) !== this.opened, () => this.host.back());
  }

  /** It comes up, its focus on where the player is now (else Auto). */
  show(): void {
    this.root.hidden = false;
    this.opened = this.ctx.team?.ask.said ?? 0;
    this.asked = false;
    const view = this.view();
    this.focus = Math.max(0, view ? pickOptions(view).findIndex((o) => o.current === true) : 0);
    this.render();
  }

  hide(): void {
    this.root.hidden = true;
    this.asked = false;
    this.panel.render(null, 0, false);
  }

  setDevice(device: NavDevice): void {
    this.device = device;
    this.root.dataset.nav = device;
    if (this.shown) this.render();
  }

  /** A device's action while it is up. */
  act(action: NavAction): void {
    const view = this.view();
    if (!view) return;
    if (action === "left" || action === "up" || action === "right" || action === "down") {
      const to = pickStep(pickOptions(view), this.focus, action === "left" || action === "up" ? -1 : 1);
      if (to === this.focus) return this.host.sound("deny");
      this.focus = to;
      this.host.sound("move");
      this.render();
    } else if (action === "accept") this.press(this.focus);
    else if (action === "back") {
      this.host.sound("back");
      this.host.back();
    }
  }

  /** Once a frame while it is up: the server's word on what it asked — done, it goes —, and the sides as they stand. */
  update(): void {
    if (!this.shown) return;
    const ask = this.ctx.team?.ask;
    if (this.asked && ask && !ask.pending) {
      this.asked = false;
      if (ask.refused === null) return this.host.done();
      this.host.sound("deny");
    }
    this.render();
  }

  private render(): void {
    this.panel.render(this.view(), this.focus, this.device !== "pointer", this.device);
  }

  private point(i: number): void {
    if (i === this.focus) return;
    this.focus = i;
    this.host.sound("move");
    this.render();
  }

  private press(i: number): void {
    const view = this.view();
    const option = view ? pickOptions(view)[i] : undefined;
    if (!view || !option || view.pending) return;
    if (option.full) return this.host.sound("deny");
    this.focus = i;
    this.host.sound("start");
    this.asked = true;
    view.choose(option.side, option.watch === true);
    this.render();
  }
}
