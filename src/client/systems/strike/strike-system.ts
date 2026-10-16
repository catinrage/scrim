/**
 * Strike on the client (docs/plan M6: the plain HUD and the plain buy list —
 * the finished ones are another track's): the purse over the vitals
 * (ui/strike-hud.ts: where the player stands, its money, the way to the buy
 * list while it may buy) and the buy list itself (ui/buy-menu.ts over
 * client/strike/buy-control.ts), which holds the controls while it is open.
 *
 * What is bought is the server's to say: a row asked for is a `buy` or a
 * `refund` action (`ctx.request`: answered at once by a sim in this page,
 * with the server's next word by one elsewhere), and its answer — done, or
 * why not, in a word — is what the list's note line prints for a moment. What
 * the list greys out beforehand is the same judgement asked of what the
 * client knows (ui/buy-menu-model.ts). R in the list buys again what the
 * player bought the round before, as far as it lacks it (client/strike/
 * rebuy.ts): one ask an entry, one sound for the lot.
 *
 * Nothing in another mode: no match of Strike, no purse and no list.
 *
 * Registers `__scrim.ext.strike` (the shot harness, the console):
 * `menu(open, group, focus)` (the list held open, or let go), `buy(id)`,
 * `refund(id)`, `rebuy()`, `state()`.
 */
import { placeAt } from "../../../sim/map-regions";
import { buyZoneAt } from "../../../sim/strike/map";
import { buyLeft, buyOpen, sideOf, strikeOf, strikeOn } from "../../../sim/strike/state";
import { STRIKE_PHASE } from "../../../sim/strike/types";
import { BUYS } from "../../../sim/content";
import type { OwnSoldier } from "../../../sim/known";
import { toolsOn } from "../../../sim/teams/modes";
import { ownSoldier } from "../../../sim/view";
import { BuyMenuView } from "../../../ui/buy-menu";
import { buyList, refusalText, type BuyListModel } from "../../../ui/buy-menu-model";
import { keyLabels } from "../../../ui/key-labels";
import { keyAction, type NavAction, type NavDevice } from "../../../ui/kit/nav";
import { UiSounds, type UiSound } from "../../../ui/kit/sounds";
import { bombLine } from "../../../ui/bomb-model";
import { StrikeHud, type PurseModel } from "../../../ui/strike-hud";
import { registerDebug } from "../../debug-ext";
import { matchLayer } from "../../match-layer";
import { BuyControl, type BuyAsk, type BuyChange } from "../../strike/buy-control";
import { RebuyMemory, rebuyAsks } from "../../strike/rebuy";
import { requestOf, type ClientContext, type ClientSystem } from "../../system";

/** What each change of the list sounds like (the kit's sounds; an ask sounds by its answer). */
const SOUNDS: Readonly<Record<BuyChange, UiSound | null>> = { open: "confirm", close: "back", yield: null, move: "move", turn: "adjust", ask: null, rebuy: null };

/** Seconds an answer stays on the list's note line. */
const SAID_FOR = 2.5;

/** What was bought this round, while buying is shut: nothing new to remember (no list made every frame). */
const NOTHING: readonly string[] = [];

/** How an answer is taken instead of the list's own way (a rebuy's: one sound for the lot): bought, or why not in words. */
type Answered = (done: boolean, why: string) => void;

/** A place as the purse prints it: a callout by its name, a site as "Site A". */
function placeName(ctx: ClientContext, x: number, y: number): string {
  const place = placeAt(ctx.sim.map.data, x, y);
  if (!place) return "";
  return place.kind === "site" ? `Site ${place.name}` : place.name;
}

export function strikeSystem(): ClientSystem {
  const control = new BuyControl();
  /** What the player bought the last round it bought anything: what R buys again. */
  const memory = new RebuyMemory();
  /** The list's actions and picks since the last frame (the keyboard's and the pointer's come between frames). */
  const nav: NavAction[] = [];
  let pick = -1;
  let refund = false;
  let tab = -1;
  let device: NavDevice = "keys";
  let model: BuyListModel | null = null;
  let purse: PurseModel | null = null;
  /** The list holds the controls and shows the pointer. */
  let holding = false;
  let view: BuyMenuView | null = null;
  let hud: StrikeHud | null = null;
  let sounds: UiSounds | null = null;
  /** What the server last answered, in words, and the seconds it still shows. */
  let said = "";
  let saidLeft = 0;
  /** Debug: the list held open whatever the input says. */
  let pinned = false;
  /** The round's phase and whether buying was open, last frame: what an open list shuts at the change of. */
  let phase = "";
  let buying = false;

  const hold = (ctx: ClientContext, on: boolean, mine: boolean): void => {
    if (on === holding) return;
    holding = on;
    // Shut because something else took the controls (`mine` false): they, and the pointer, are that one's now.
    if (on || mine) {
      ctx.setControlsEnabled(!on);
      if (typeof document !== "undefined") document.body.classList.toggle("ui-cursor", on);
    }
  };

  /** Ask the server for `ask` of the local soldier's; its answer is the note line's, and its sound — or `answered`'s. */
  const send = (ctx: ClientContext, ask: BuyAsk, answered?: Answered): void => {
    requestOf(ctx)({ type: ask.what, id: ctx.localId, item: ask.id }, (result, error) => {
      // (No answer to give: it waits for its tick, or for its server.)
      if (result === undefined && error === undefined) return;
      const done = result === "";
      const why = done ? "" : refusalText(typeof result === "string" ? result : "") || "Refused";
      if (answered) return answered(done, why);
      said = why;
      saidLeft = done ? 0 : SAID_FOR;
      sounds?.play(done ? "confirm" : "deny");
    });
  };

  const say = (text: string): void => {
    said = text;
    saidLeft = text === "" ? 0 : SAID_FOR;
  };

  /**
   * Buy again what was bought the round before (R): what is lacking of it, asked for in the order it was bought. One
   * sound when every answer is in — bought, if anything was —, and the note names what was refused, and why.
   */
  const rebuy = (ctx: ClientContext, me: Readonly<OwnSoldier>): void => {
    const asks = rebuyAsks(memory.last, me, sideOf(ctx.sim.state, me.team));
    if (asks.length === 0) {
      say(memory.last.length === 0 ? "Nothing bought in an earlier round" : "Nothing to buy again");
      sounds?.play("deny");
      return;
    }
    let left = asks.length;
    let bought = false;
    say("");
    for (const id of asks) {
      send(ctx, { what: "buy", id }, (done, why) => {
        bought ||= done;
        if (!done) say(`${BUYS.find(id)?.name ?? id}: ${why}`);
        if (--left === 0) sounds?.play(bought ? "confirm" : "deny");
      });
    }
  };

  return {
    name: "strike",
    attach(ctx) {
      const root = matchLayer();
      if (root) {
        hud = new StrikeHud(root);
        view = new BuyMenuView(root, {
          point: (row) => {
            device = "pointer";
            if (control.point(row, model?.groups[control.group]?.length ?? 0)) sounds?.play("move");
          },
          press: (row) => {
            device = "pointer";
            pick = row;
            refund = false;
          },
          tab: (to) => {
            device = "pointer";
            tab = to;
          },
          refund: () => {
            device = "pointer";
            pick = control.focus;
            refund = true;
          },
        });
      }
      sounds = new UiSounds(() => ctx.audio ?? null);
      if (hud && ctx.profile) {
        const profile = ctx.profile;
        hud.keys = keyLabels(profile.bindings());
        ctx.scope?.add(
          profile.on((def) => {
            if (def.apply === "bind" && hud) hud.keys = keyLabels(profile.bindings());
          }),
          "strike key labels",
        );
      }
      if (typeof window !== "undefined") {
        ctx.scope?.listen(window, "keydown", (e) => {
          if (!control.open) return;
          const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
          if (digit) {
            pick = Number(digit[1]) - 1;
            refund = false;
          }
          // Escape is the pause menu's: it takes the controls, and the list shuts for it.
          const action = e.code === "Escape" ? null : keyAction(e.code, e.shiftKey);
          if (!digit && !action) return;
          device = "keys";
          if (action) nav.push(action);
          e.preventDefault();
        });
      }
      registerDebug("strike", {
        /** The list open (held open whatever the input says) on group `group` with row `focus` in focus, or shut and let go. */
        menu: (open: boolean, group = 0, focus = 0) => {
          pinned = open;
          control.open = open;
          control.group = group;
          control.focus = focus;
          hold(ctx, open, true);
        },
        buy: (id: string) => send(ctx, { what: "buy", id }),
        refund: (id: string) => send(ctx, { what: "refund", id }),
        /** R in the list: last round's purchases, as far as they are lacking, asked for again. */
        rebuy: () => {
          const me = ownSoldier(ctx.sim, ctx.localId);
          if (me) rebuy(ctx, me);
        },
        state: () => ({ open: control.open, group: control.group, focus: control.focus, said, money: purse?.money ?? null, place: purse?.place ?? "", buy: purse?.buy ?? false, rebuy: [...memory.last] }),
      });
      return ctx.sim.events.on("reset", () => {
        control.reset();
        memory.reset();
        pinned = false;
        said = "";
        hold(ctx, false, true);
      });
    },
    update(ctx, frame) {
      const st = strikeOf(ctx.sim.state);
      const me = ownSoldier(ctx.sim, ctx.localId);
      const now = ctx.sim.state.time;
      if (saidLeft > 0 && (saidLeft -= frame.realDt) <= 0) said = "";
      // The purse: a living or a fallen player's alike (its money is its own all the while).
      if (st && me) {
        const side = sideOf(ctx.sim.state, me.team);
        const here = st.buyAnywhere !== 0 || buyZoneAt(ctx.sim.map.data, side, me.x, me.y) !== null;
        purse = { money: me.money, free: st.freeMoney !== 0, place: me.alive ? placeName(ctx, me.x, me.y) : "", buy: !ctx.watch && me.alive && here && buyOpen(now, st), left: buyLeft(now, st), bomb: bombLine(ctx.sim, me, now) };
      } else purse = null;
      // What was bought this round, while it can still change: what R buys again once the round is over.
      const buyingNow = !!st && buyOpen(now, st);
      memory.update(st && me ? { half: st.half, round: st.round, open: buyingNow, bought: buyingNow ? me.bought.map((p) => p.buy) : NOTHING } : null);
      // The list: for a living player of a match that is on (whoever only watches one buys nothing).
      const able = !ctx.watch && !!st && !!me && me.alive && strikeOn(st);
      model = able ? buyList(ctx.sim, st, me) : null;
      // What takes the controls from the list: the pause menu, the match's end — and the sandbox's panel, where the
      // mode has one and the player may open it (ui/game-ui.ts: not a guest's, not a competitive mode's — there its
      // key does nothing, and the list stays).
      const panel = ctx.input.pressed("panel") && !ctx.guest && toolsOn(ctx.sim.state);
      const taken = ctx.paused || ctx.host?.screen === "results" || ctx.input.pressed("pause") || panel;
      const live = holding || (ctx.controlsLive ?? true);
      // The moment passes as the round goes live, and as buy time runs out.
      const open = !!st && buyOpen(now, st);
      const passed = !!st && ((st.phase !== phase && st.phase === STRIKE_PHASE.Live) || (buying && !open));
      phase = st?.phase ?? "";
      buying = open;
      const change = pinned ? null : control.update(ctx.input, { able, live, taken, passed, nav, pick, refund, tab, groups: model?.groups.map((g) => g.map((r) => r.id)) ?? [] });
      nav.length = 0;
      pick = -1;
      refund = false;
      tab = -1;
      if (change) {
        const sound = SOUNDS[change];
        if (sound) sounds?.play(sound);
        if (change === "open") said = "";
      }
      if (control.ask) send(ctx, control.ask);
      if (change === "rebuy" && me) rebuy(ctx, me);
      if (!able && control.open) control.open = false;
      // Shut by the player (or nothing left to buy from): the controls are the player's again; shut for another menu: that one's.
      hold(ctx, control.open, change !== "yield");
    },
    draw() {
      view?.render(control.open ? model : null, control.group, control.focus, device, said);
      hud?.render(purse);
    },
    dispose() {
      view?.dispose();
      view = null;
      hud?.dispose();
      hud = null;
      sounds = null;
      if (holding && typeof document !== "undefined") document.body.classList.remove("ui-cursor");
      holding = false;
    },
  };
}
