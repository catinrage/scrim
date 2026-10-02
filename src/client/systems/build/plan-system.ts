/**
 * The builder's kit on the client (Buildings: sim/build/): the hands become a plan the commands carry
 * (client/build/plan.ts → `ClientContext.holdPlan` → `Command.build`); the build menu (ui/build-menu.ts, in the UI
 * kit's style — the keyboard, the pointer and a gamepad move the same focus), which holds the controls while it is
 * open; and the plan's ghost where it would stand (client/build/ghost.ts): snapped to the grid, green where it may
 * stand and red where it may not, what its works would reach drawn with it. Why not, and what Fire and E do by a
 * building, is the HUD's hint line (ui/build-hints.ts).
 *
 * Registers `__scrim.ext.build` (the shot harness, the console): `place(def, x, y, turn, progress, owner)`,
 * `hurt(id, damage, z)`, `clear()`, `list()` — the sim's debug operations —, `plan(def, turn)` (hold a plan up: null
 * for none), `menu(open, focus)`, `state()`.
 */
import { buildings } from "../../../sim/build/building";
import { draggedLine, workUnderAim } from "../../../sim/build/kit";
import { planRefusal, planSpot } from "../../../sim/build/place";
import type { LinePiece } from "../../../sim/build/types";
import { BUILDINGS } from "../../../sim/content";
import { heldDef } from "../../../sim/items/inventory";
import type { Soldier } from "../../../sim/state";
import { BuildMenuView } from "../../../ui/build-menu";
import { buildRows, type BuildRow } from "../../../ui/build-menu-model";
import { keyAction, leftStick, padActions, StickRepeat, type NavAction, type NavDevice } from "../../../ui/kit/nav";
import { UiSounds, type UiSound } from "../../../ui/kit/sounds";
import { WORK_DRAWERS } from "../../build/drawers";
import { drawGhost, PLAN_COLOR } from "../../build/ghost";
import { PlanControl, type PlanChange } from "../../build/plan";
import { debugOp, registerDebug } from "../../debug-ext";
import { BUILDING_LOOKS } from "../../looks/buildings";
import { matchLayer } from "../../match-layer";
import type { ClientContext, ClientSystem } from "../../system";

/** What each change of the menu sounds like (the kit's sounds). */
const SOUNDS: Readonly<Record<PlanChange, UiSound | null>> = { open: "confirm", close: "back", yield: null, move: "move", pick: "confirm", turn: "adjust" };

/** The builder's kit's hold (how far out it holds a plan), when soldier `s` has one up where building is allowed; else -1. */
function kitHold(ctx: ClientContext, s: Readonly<Soldier> | undefined): number {
  if (!s || !s.alive || s.seat >= 0 || !ctx.sim.rules.building) return -1;
  const fire = heldDef(s).fire;
  return fire?.kind === "build" ? fire.hold : -1;
}

export function buildPlanSystem(): ClientSystem {
  const control = new PlanControl();
  const stick = new StickRepeat();
  const drawers = WORK_DRAWERS.map((make) => make());
  /** The menu's actions and picks since the last frame (the keyboard's and the pointer's come between frames). */
  const nav: NavAction[] = [];
  let pick = -1;
  let rows: BuildRow[] = [];
  let device: NavDevice = "keys";
  /** The menu holds the controls and shows the pointer. */
  let holding = false;
  let view: BuildMenuView | null = null;
  let sounds: UiSounds | null = null;
  let off: (() => void) | null = null;
  /** Debug: the menu held open whatever the input says. */
  let pinned = false;
  /** The line being staked out this frame, piece by piece (reused). */
  const pieces: LinePiece[] = [];

  const hold = (ctx: ClientContext, on: boolean, mine: boolean): void => {
    if (on === holding) return;
    holding = on;
    // Shut because something else took the controls (`mine` false): they, and the pointer, are that one's now.
    if (on || mine) {
      ctx.setControlsEnabled(!on);
      if (typeof document !== "undefined") document.body.classList.toggle("ui-cursor", on);
    }
  };

  return {
    name: "build",
    attach(ctx) {
      const root = matchLayer();
      if (root) {
        view = new BuildMenuView(root, {
          point: (row) => {
            device = "pointer";
            if (control.point(row, rows.length)) sounds?.play("move");
          },
          press: (row) => {
            device = "pointer";
            pick = row;
          },
        });
      }
      sounds = new UiSounds(() => ctx.audio ?? null);
      if (typeof window !== "undefined") {
        ctx.scope?.listen(window, "keydown", (e) => {
          if (!control.open) return;
          const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
          if (digit) pick = Number(digit[1]) - 1;
          // Escape is the pause menu's: it takes the controls, and this one shuts for it.
          const action = e.code === "Escape" ? null : keyAction(e.code, e.shiftKey);
          if (!digit && !action) return;
          device = "keys";
          if (action) nav.push(action);
          e.preventDefault();
        });
      }
      off = ctx.sim.events.on("reset", () => {
        control.reset();
        hold(ctx, false, true);
      });
      registerDebug("build", {
        /** A building of `def` put up at (x, y), turned `turn` steps: whole, or `progress` built. Its id. */
        place: (def: string, x: number, y: number, turn = 0, progress = 1, owner = ctx.localId) => debugOp(ctx, "build.place", def, owner, x, y, turn, progress),
        hurt: (id: number, damage: number, z = 1) => debugOp(ctx, "build.hurt", id, damage, z),
        clear: () => debugOp(ctx, "build.clear"),
        /** Something of projectile `def` sent flying from (x, y, z) at (vx, vy, vz), soldier `owner`'s. Its id. */
        fling: (def: string, owner: number, x: number, y: number, z: number, vx: number, vy: number, vz: number) => debugOp(ctx, "build.fling", def, owner, x, y, z, vx, vy, vz),
        /** Fit building `id` with what a wrench would fit to it next (a sentry's module), `times` over. How many were fitted. */
        fit: (id: number, times = 1) => debugOp(ctx, "build.fit", id, times),
        list: () =>
          buildings(ctx.sim).map((e) => ({
            id: e.id,
            def: e.def,
            x: e.x,
            y: e.y,
            angle: e.angle,
            progress: e.progress,
            hp: e.hp,
            owner: e.owner,
            team: e.team,
            work: e.work.map((w) => ({ ...w })),
            // Its guns: where each points, what is left in it, its mode, how long since its last round (s).
            mounts: e.mounts.map((m) => ({ yaw: m.yaw, mag: m.item.mag, mode: m.item.mode, sinceShot: m.sinceShot, charge: m.charge })),
          })),
        /** Hold a plan of `def` up, turned `turn` steps (null: none). */
        plan: (def: string | null, turn = 0) => {
          control.def = def === null ? -1 : BUILDINGS.index(def);
          control.turn = turn;
        },
        /** The menu open (held open whatever the input says) with row `focus` in focus, or shut. */
        menu: (open: boolean, focus = 0) => {
          pinned = open;
          control.open = open;
          control.focus = focus;
          hold(ctx, open, true);
        },
        state: () => ({ def: control.def, turn: control.turn, open: control.open, focus: control.focus }),
      });
    },
    update(ctx, frame) {
      const me = ctx.sim.soldier(ctx.localId);
      const kit = kitHold(ctx, me) >= 0;
      // The rows: counted afresh while the menu shows them; with the kit only up, made once (the plan's turns).
      if (me && (control.open || (kit && rows.length !== BUILDINGS.all.length))) rows = buildRows(ctx.sim, me.id);
      if (control.open) {
        if (padActions(ctx.input, nav).length > 0) device = "pad";
        const s = leftStick();
        const before = nav.length;
        if (stick.update(s.x, s.y, frame.realDt, nav).length > before) device = "pad";
      }
      // Another menu took the controls (the pause menu, the match's end): this one shuts for it.
      const taken = ctx.paused || ctx.host?.screen === "results";
      const live = holding || (ctx.controlsLive ?? true);
      const work = kit && !!me && workUnderAim(ctx.sim, me, control.def < 0) !== null;
      const change = pinned ? null : control.update(ctx.input, { kit, live, taken, nav, pick, work, rows });
      nav.length = 0;
      pick = -1;
      if (change) {
        const sound = SOUNDS[change];
        if (sound) sounds?.play(sound);
      }
      // Shut by the player (or the kit gone): the controls are the player's again; shut for another menu: that one's.
      hold(ctx, control.open, change !== "yield");
      // The plan the commands carry while the kit is up; the wheel turns it.
      const order = kit ? control.order() : null;
      ctx.holdPlan?.(order, order !== null);
    },
    draw(ctx, _frame, out) {
      view?.render(control.open ? rows : null, control.focus, device);
      const me = ctx.sim.soldier(ctx.localId);
      const reach = kitHold(ctx, me);
      // The plan held up — or, while the menu is open, the building in focus: what picking it would hold up.
      const browsed = control.open ? rows[control.focus]?.def : undefined;
      const index = browsed ?? control.def;
      const def = index >= 0 ? BUILDINGS.all[index] : undefined;
      if (!me || reach < 0 || !def || me.busy) return;
      const look = BUILDING_LOOKS.find(def.id);
      if (!look) return;
      // A line being staked out (what is laid in lines, Fire held): every piece of it, each green or red by itself —
      // what letting go would lay, as the sim reads it (sim/build/kit.ts `draggedLine`).
      if (me.planFrom && def.line && index === control.def) {
        for (const piece of draggedLine(ctx.sim, me, pieces)) drawGhost(out, ctx.camera.view(), ctx.glow, def, look, piece.spot, piece.why === null);
        return;
      }
      // Where it would stand, and whether it may: the sim's own rules, read as the next Fire would find them.
      const spot = planSpot(me, def, index === control.def ? control.turn : 0, reach);
      const ok = planRefusal(ctx.sim, me, def, spot) === null;
      drawGhost(out, ctx.camera.view(), ctx.glow, def, look, spot, ok);
      const color = ok ? PLAN_COLOR.ok : PLAN_COLOR.no;
      for (const work of def.works) drawers.find((d) => d.kind === work.kind)?.plan?.(ctx, spot, work, color);
    },
    dispose() {
      off?.();
      off = null;
      view?.dispose();
      view = null;
      sounds = null;
      for (const d of drawers) d.dispose?.();
      if (holding && typeof document !== "undefined") document.body.classList.remove("ui-cursor");
      holding = false;
    },
  };
}
