/**
 * The commander's view (base war: the design doc's "Commander controls, camera and possession"): while the match is
 * a base war (the port reads one; `?commander=demo` plays a stand-in battle over any map), the camera is the
 * commander's — one smooth zoom from Scrim's own height to the whole map (zoom.ts) — and the world turns into a map
 * as it rises (ui/commander/overlay.ts), its units drawn as Scrim's soldiers up close (bodies.ts). The player:
 *
 * - **looks**: the wheel zooms about the cursor, the move keys pan (Shift faster), a right drag drags the world,
 *   Space goes up to the whole map and back down where the cursor is, a double click dives to Scrim's height there;
 * - **builds**: a card of the bar (or its key, 1–0) holds a plan over the ground, its footprint green on the side's
 *   own build ground and clear of other buildings, red elsewhere; a click puts it up there (the order `build`, sent
 *   to the lane nearest the spot), Shift keeps the plan for another, Esc or a right click lets it go;
 * - **picks** a building (its card: tier, unit, lane, the two branches a tier up, the HQ's age), or an enemy's to
 *   read it;
 * - **moves a rally point**: its flag dragged along its lane (the order `rally` on letting go), its stance from the
 *   lanes' panel (`stance`);
 * - **takes a unit** (possession, the order `possess`): a unit of its side picked (its card's "Take control", or F),
 *   double clicked, or under the pointer with F — the camera dives into it, and once the match says it is ridden and
 *   the dive has landed, the view steps aside: the player is that soldier, the game's own keys and camera. B gives it
 *   back (`release`); the view comes back where the camera was and rises to the height it left. A death in it ends
 *   the ride the same way.
 *
 * The soldier's HUD steps back meanwhile. A refused order says why. Registers __scrim.ext.commander.
 */
import { boxAt } from "../../sim/build/geometry";
import type { BuildingDef } from "../../sim/build/types";
import { snapSpot } from "../../sim/build/geometry";
import { obb } from "../../sim/world/obb";
import { CommanderHud } from "../../ui/commander/hud";
import { CommanderOverlay, SIZE, type CmdPick } from "../../ui/commander/overlay";
import { RideHint } from "../../ui/commander/ride-hint";
import { CommanderRide } from "./ride";
import { UNITS } from "../../sim/content";
import { CAMERA_HEIGHT, type Point } from "../camera";
import { drawGhost } from "../build/ghost";
import { registerDebug } from "../debug-ext";
import { BUILDING_LOOKS } from "../looks/buildings";
import { teamCss } from "../looks/team-looks";
import { matchLayer } from "../match-layer";
import type { ClientContext, ClientSystem } from "../system";
import { CommanderBodies } from "./bodies";
import { demoPort, type DemoPort } from "./demo";
import { hudModel, WHY } from "./hud-model";
import { livePort, mapMarks, takeable, type CmdOrder, type CmdState, type CommanderPort } from "./port";
import { alongPath, nearestShare, Pulses, squadsOf, type SquadMark } from "./squads";
import { CommanderZoom, earOver, heightFor, lodOf, type Lod } from "./zoom";

/** Where the camera starts (a share of the whole map's view, over the player's own HQ), and the double click's dive. */
const START = { share: 0.45 } as const;

/** A unit is under the pointer within this (CSS px), or its body's span. */
const UNIT_REACH = 10;

/** `?commander=demo`: the stand-in battle (the page's query; nothing outside a page). */
export function demoAsked(): boolean {
  return typeof location !== "undefined" && new URLSearchParams(location.search).get("commander") === "demo";
}

export function commanderSystem(): ClientSystem {
  const zoom = new CommanderZoom();
  const pulses = new Pulses();
  const bodies = new CommanderBodies();
  const box = obb();
  /** Where the commander hears from (the camera's `ear`: audio/director.ts). */
  const ear = { x: 0, y: 0, spread: 1, lift: 0 };
  const at = { x: 0, y: 0, angle: 0 };
  let port: CommanderPort | null = null;
  let demo: DemoPort | null = null;
  let overlay: CommanderOverlay | null = null;
  let hud: CommanderHud | null = null;
  let on = false;
  let st: CmdState | null = null;
  let squads: SquadMark[] = [];
  let lod: Lod = lodOf(15);
  let clock = 0;
  /** What is picked (a building), what the pointer is over, the plan held, the rally being dragged. */
  let picked: number | null = null;
  let hover: CmdPick | null = null;
  let placing: BuildingDef | null = null;
  let dragging: { lane: number; x: number; y: number } | null = null;
  /** The unit picked (its card) and the unit under the pointer. */
  let pickedUnit: number | null = null;
  let hoverUnit: number | null = null;
  /** Possession: the dive into a unit and the ride (ride.ts), and the plate shown while riding. */
  const ride = new CommanderRide();
  let rideHint: RideHint | null = null;
  /** The pointer (CSS px), a right drag's last world point, Shift. */
  const pointer = { x: 0, y: 0, inside: false };
  let dragWorld: Point | null = null;
  let shift = false;
  let context: ClientContext | null = null;

  const size = (ctx: ClientContext): { w: number; h: number } => ({ w: ctx.input.viewWidth || 1, h: ctx.input.viewHeight || 1 });
  const worldAt = (ctx: ClientContext, x: number, y: number): Point => {
    const s = size(ctx);
    return ctx.camera.screenToWorld(x / s.w, y / s.h, s.w / s.h, 0);
  };
  const project = (ctx: ClientContext): ((x: number, y: number) => Point) => {
    const s = size(ctx);
    const aspect = s.w / s.h;
    const out = { x: 0, y: 0 };
    return (x, y) => {
      const p = ctx.camera.worldToScreen(x, y, aspect, 0);
      out.x = p.x * s.w;
      out.y = p.y * s.h;
      return out;
    };
  };
  const metreOf = (ctx: ClientContext): number => size(ctx).h / Math.max(1, ctx.camera.view().viewHeight);

  const order = (o: CmdOrder): void => {
    port?.order(o, (why) => {
      if (why) hud?.say(WHY[why] ?? why);
    });
  };

  /** The lane of the player's side whose route passes nearest (x, y). */
  const laneNear = (x: number, y: number): number => {
    let best = Infinity;
    let lane = 1;
    for (const l of st?.lanes ?? []) {
      if (l.team !== st!.side) continue;
      const d = nearestShare(l.path, x, y).dist;
      if (d < best) {
        best = d;
        lane = l.index;
      }
    }
    return lane;
  };

  /** Where the plan would stand under the pointer, and whether it may: on the side's own ground, clear of the rest. */
  const planAt = (ctx: ClientContext): { x: number; y: number; ok: boolean } | null => {
    if (!placing || !st || !pointer.inside) return null;
    const w = worldAt(ctx, pointer.x, pointer.y);
    const spot = snapSpot(placing, 0, w.x, w.y);
    boxAt(placing, spot.x, spot.y, 0, box);
    const inZone = st.zones.some((z) => z.team === st!.side && Math.abs(spot.x - z.x) + box.hl <= z.w / 2 + 0.01 && Math.abs(spot.y - z.y) + box.hw <= z.h / 2 + 0.01);
    const clear = st.buildings.every((b) => Math.max(Math.abs(b.x - spot.x) - (b.def.geometry.length + placing!.geometry.length) / 2, Math.abs(b.y - spot.y) - (b.def.geometry.width + placing!.geometry.width) / 2) >= Math.max(b.def.spacing, placing!.spacing));
    return { x: spot.x, y: spot.y, ok: inZone && clear && st.wallet >= placing.price };
  };

  /** What lies under the pointer: the player's own rally flags first, then buildings, then pads. */
  const pickAt = (ctx: ClientContext, sx: number, sy: number): CmdPick | null => {
    if (!st) return null;
    const p = project(ctx);
    for (const l of st.lanes) {
      if (l.team !== st.side) continue;
      alongPath(l.path, l.rally, at);
      const s = p(at.x, at.y);
      const fx = s.x;
      const fy = s.y - SIZE.flag - 10;
      if (Math.hypot(fx - sx, fy - sy) <= SIZE.flag + 4 || Math.hypot(s.x - sx, s.y - sy) <= 9) return { kind: "rally", lane: l.index };
    }
    const metre = metreOf(ctx);
    let best: CmdPick | null = null;
    let bestD = Infinity;
    for (const b of st.buildings) {
      const s = p(b.x, b.y);
      const reach = Math.max(lod.icons > 0.5 ? (b.hq ? SIZE.hq : SIZE.building) + 3 : 0, (Math.max(b.def.geometry.length, b.def.geometry.width) / 2) * metre);
      const d = Math.hypot(s.x - sx, s.y - sy);
      if (d <= reach && d < bestD) {
        bestD = d;
        best = { kind: "building", id: b.id };
      }
    }
    if (best) return best;
    for (const [i, pad] of st.pads.entries()) {
      const s = p(pad.x, pad.y);
      if (Math.hypot(s.x - sx, s.y - sy) <= Math.max(SIZE.pad + 3, pad.radius * metre)) return { kind: "pad", index: i };
    }
    return null;
  };

  /** The unit under the pointer (either side's; null: none): the nearest within reach of its spot. */
  const unitAt = (ctx: ClientContext, sx: number, sy: number): number | null => {
    if (!st) return null;
    const p = project(ctx);
    const reach = Math.max(UNIT_REACH, metreOf(ctx) * 0.9);
    let best: number | null = null;
    let bestD = reach;
    for (const u of st.units) {
      const s = p(u.x, u.y);
      const d = Math.hypot(s.x - sx, s.y - sy);
      if (d <= bestD) {
        bestD = d;
        best = u.id;
      }
    }
    return best;
  };

  /** Take unit `id` of the player's side: the camera dives to it as the match is asked (`possess`). */
  const take = (id: number): void => {
    if (!st || ride.swoop || ride.riding || st.riding) return;
    const u = st.units.find((x) => x.id === id);
    if (!u || u.team !== st.side) return;
    if (demo) {
      hud?.say("Taking a unit needs a real match");
      return;
    }
    if (!takeable(u.def)) {
      hud?.say(WHY.kind!);
      return;
    }
    ride.start(u, zoom, clock, zoom.most * START.share);
    picked = null;
    pickedUnit = null;
    startPlacing(null);
    port?.order({ order: "possess", args: [id] }, (why) => {
      if (!why) return;
      ride.refused();
      hud?.say(WHY[why] ?? why);
    });
  };

  /** The commander's view shown, or stepped aside while the player rides a unit (the soldier's HUD, keys and camera). */
  const showView = (ctx: ClientContext, shown: boolean): void => {
    if (overlay) overlay.canvas.style.display = shown ? "" : "none";
    hud?.show(shown);
    matchLayer()?.classList.toggle("is-commander", shown);
    if (shown) return;
    ctx.setControlsEnabled(true);
    const cam = ctx.camera;
    if (cam.follow === zoom.spot) cam.follow = null;
    if (cam.followAim === zoom.spot) cam.followAim = null;
    cam.baseHeight = ctx.settings.cameraHeight;
  };

  const startPlacing = (def: BuildingDef | null): void => {
    placing = def;
    if (def) picked = null;
    hud?.placing(def?.id ?? null);
  };

  function mount(ctx: ClientContext): void {
    const root = matchLayer();
    if (!root || overlay) return;
    root.classList.add("is-commander");
    overlay = new CommanderOverlay(root);
    overlay.roleOfUnit = (unit) => port!.role(unit);
    hud = new CommanderHud(root, {
      build: (id) => startPlacing(placing?.id === id ? null : (st?.menu.find((d) => d.id === id) ?? null)),
      stance: (lane, stance) => order({ order: "stance", args: [lane, stance] }),
      lane: (b, lane) => order({ order: "lane", args: [b, lane] }),
      upgrade: (b, branch) => order({ order: "upgrade", args: [b, branch] }),
      age: () => order({ order: "age", args: [] }),
      take: (id) => take(id),
      close: () => {
        picked = null;
        pickedUnit = null;
      },
    });
    rideHint = new RideHint(root);
    hud.markOf = (unit) => port!.role(unit);
    const c = overlay.canvas;
    const listen = <K extends keyof HTMLElementEventMap>(node: HTMLElement | Window, type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions): void => {
      if (ctx.scope) ctx.scope.listen(node as HTMLElement, type, fn as never, opts);
      else node.addEventListener(type, fn as EventListener, opts);
    };
    listen(c, "pointermove", (e) => {
      pointer.x = e.offsetX;
      pointer.y = e.offsetY;
      pointer.inside = true;
      shift = e.shiftKey;
      if (dragWorld) {
        const w = worldAt(ctx, pointer.x, pointer.y);
        zoom.drag(w.x - dragWorld.x, w.y - dragWorld.y);
        // (The camera moved under the pointer: the world point it holds is where it pressed.)
        ctx.camera.x = zoom.spot.x;
        ctx.camera.y = zoom.spot.y;
      }
      if (dragging) {
        const w = worldAt(ctx, pointer.x, pointer.y);
        dragging.x = w.x;
        dragging.y = w.y;
      }
    });
    listen(c, "pointerleave", () => (pointer.inside = false));
    listen(c, "pointerdown", (e) => {
      pointer.x = e.offsetX;
      pointer.y = e.offsetY;
      shift = e.shiftKey;
      c.setPointerCapture?.(e.pointerId);
      if (e.button === 2 || e.button === 1) {
        if (placing && e.button === 2) {
          startPlacing(null);
          return;
        }
        dragWorld = worldAt(ctx, pointer.x, pointer.y);
        return;
      }
      if (e.button !== 0) return;
      if (placing) {
        const plan = planAt(ctx);
        if (!plan) return;
        if (!plan.ok) {
          hud?.say(st && st.wallet < placing.price ? WHY.money! : WHY.ground!);
          return;
        }
        order({ order: "build", args: [placing.id, plan.x, plan.y, 0, laneNear(plan.x, plan.y)] });
        if (!e.shiftKey) startPlacing(null);
        return;
      }
      const hit = pickAt(ctx, pointer.x, pointer.y);
      if (hit?.kind === "rally") {
        const w = worldAt(ctx, pointer.x, pointer.y);
        dragging = { lane: hit.lane, x: w.x, y: w.y };
        return;
      }
      // (A unit before the building it stands by, once the bodies are drawn; from high up, a building first.)
      const unit = unitAt(ctx, pointer.x, pointer.y);
      if (unit !== null && (lod.bodies > 0.5 || hit?.kind !== "building")) {
        pickedUnit = unit;
        picked = null;
        return;
      }
      picked = hit?.kind === "building" ? hit.id : null;
      pickedUnit = null;
    });
    listen(c, "pointerup", (e) => {
      c.releasePointerCapture?.(e.pointerId);
      if (dragWorld && (e.button === 2 || e.button === 1)) dragWorld = null;
      if (dragging && e.button === 0) {
        order({ order: "rally", args: [dragging.lane, dragging.x, dragging.y] });
        dragging = null;
      }
    });
    listen(c, "contextmenu", (e) => e.preventDefault());
    listen(
      c,
      "wheel",
      (e) => {
        e.preventDefault();
        const notches = Math.sign(e.deltaY) * Math.min(3, Math.max(1, Math.abs(e.deltaY) / 100));
        const w = worldAt(ctx, e.offsetX, e.offsetY);
        zoom.zoomBy(notches, w.x, w.y);
      },
      { passive: false },
    );
    listen(c, "dblclick", (e) => {
      if (placing) return;
      // A unit of the player's side double clicked: into it.
      const unit = unitAt(ctx, e.offsetX, e.offsetY);
      if (unit !== null && st?.units.find((u) => u.id === unit)?.team === st?.side) {
        take(unit);
        return;
      }
      const w = worldAt(ctx, e.offsetX, e.offsetY);
      zoom.dive(w.x, w.y);
    });
    // The view's keys, heard before the game's (Input.claimKeys): Space, Esc while a plan or a card is up, 1–0, F over
    // or with a unit; riding a unit, B alone (back to command).
    const commanding = (e: KeyboardEvent): boolean =>
      e.code === "Space" || (e.code === "Escape" && (placing !== null || picked !== null || pickedUnit !== null || dragging !== null)) || /^Digit[0-9]$/.test(e.code) || (e.code === "KeyF" && (pickedUnit !== null || hoverUnit !== null));
    const claim = (e: KeyboardEvent): boolean => on && (ride.riding ? e.code === "KeyB" : ride.swoop === null && commanding(e));
    const releaseClaim = ctx.input.claimKeys?.(claim);
    if (releaseClaim) ctx.scope?.add?.(releaseClaim);
    listen(window, "keydown", (e) => {
      if (!on || e.repeat || !claim(e)) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      e.preventDefault();
      if (e.code === "KeyB") port?.order({ order: "release", args: [] });
      else if (e.code === "KeyF") take((pickedUnit ?? hoverUnit)!);
      else if (e.code === "Space") {
        if (zoom.target >= zoom.most * 0.98) {
          const w = pointer.inside ? worldAt(ctx, pointer.x, pointer.y) : zoom.spot;
          zoom.dive(w.x, w.y);
        } else zoom.overview();
      } else if (e.code === "Escape") {
        if (dragging) dragging = null;
        else if (placing) startPlacing(null);
        else picked = pickedUnit = null;
      } else {
        const i = (Number(e.code.slice(5)) + 9) % 10;
        const def = st?.menu[i] ?? null;
        startPlacing(def && placing?.id !== def.id ? def : null);
      }
    });
    listen(window, "keyup", (e) => (shift = e.shiftKey));
  }

  function unmount(): void {
    if (overlay) context?.setControlsEnabled(true);
    overlay?.canvas.remove();
    hud?.dispose();
    rideHint?.dispose();
    overlay = null;
    hud = null;
    rideHint = null;
    ride.reset();
    matchLayer()?.classList.remove("is-commander");
    if (context && (context.camera.follow === zoom.spot || context.camera.followAim === zoom.spot)) {
      context.camera.follow = null;
      context.camera.followAim = null;
    }
    if (context?.camera.ear === ear) context.camera.ear = null;
  }

  return {
    name: "commander",
    attach(ctx) {
      context = ctx;
      const map = ctx.sim.map;
      if (demoAsked()) {
        demo = demoPort(map.w, map.h, mapMarks(map.data as unknown as Parameters<typeof mapMarks>[0]));
        // (Nothing is hidden in base war: the stand-in shows the map as the mode will.)
        ctx.dispatch({ type: "setRules", rules: { fogOfWar: false } });
        port = demo;
      } else port = livePort(ctx.sim, () => ctx.localId, (a) => ctx.dispatch(a));
      const ev = ctx.sim.events;
      const t = (): number => clock;
      const offs = [
        bodies.attach(ctx),
        ev.on("shot", (e) => {
          if (on && e.mountId !== undefined) pulses.add(e.x, e.y, t(), 0.5);
        }),
        ev.on("hit", (e) => on && pulses.add(e.x, e.y, t(), 1)),
        ev.on("death", (e) => on && pulses.add(e.x, e.y, t(), 3)),
        registerDebug("commander", {
          /** The view's state: up, its zoom, what is picked and held. */
          state: () => ({ on, view: zoom.view, target: zoom.target, most: zoom.most, spot: { ...zoom.spot }, lod, picked, pickedUnit, placing: placing?.id ?? null, squads: squads.length, units: st?.units.length ?? 0, riding: ride.riding, swoop: ride.swoop?.unit ?? null }),
          /** Take unit `id` (possession: the dive, then the soldier), and give it back. */
          take: (id: number) => take(id),
          release: () => port?.order({ order: "release", args: [] }),
          pickUnit: (id: number | null) => (pickedUnit = id),
          /** Look at (x, y) with a view `h` m tall, at once. */
          look: (x: number, y: number, h: number) => zoom.place(x, y, h),
          /** Ease to a view `h` m tall over (x, y). */
          zoomTo: (x: number, y: number, h: number) => {
            zoom.target = Math.max(zoom.least, Math.min(zoom.most, h));
            zoom.goal.x = x;
            zoom.goal.y = y;
          },
          pick: (id: number | null) => (picked = id),
          place: (id: string | null, x?: number, y?: number) => {
            startPlacing(id ? (st?.menu.find((d) => d.id === id) ?? null) : null);
            if (x !== undefined && y !== undefined && context) {
              const s = project(context)(x, y);
              pointer.x = s.x;
              pointer.y = s.y;
              pointer.inside = true;
            }
          },
          order: (o: CmdOrder) => order(o),
          /** Step the stand-in battle `s` seconds at once (the demo). */
          fastForward: (s: number) => {
            for (let i = 0; i < s * 30; i++) demo?.step(1 / 30);
          },
          read: () => st,
        }),
      ];
      return () => {
        for (const off of offs) off();
        unmount();
      };
    },
    update(ctx, frame) {
      context = ctx;
      st = port?.read() ?? null;
      if (!st) {
        if (on) {
          on = false;
          unmount();
        }
        return;
      }
      const map = ctx.sim.map;
      zoom.bound(map.w, map.h, ctx.settings.viewHeight);
      if (!on) {
        on = true;
        mount(ctx);
        const hq = st.hqs.find((h) => h.team === st!.side) ?? { x: map.w / 2, y: map.h / 2 };
        zoom.place(hq.x, hq.y, zoom.most * START.share);
      }
      clock += frame.realDt;
      const cam = ctx.camera;
      const me = ctx.sim.soldier(st.me) ?? null;
      const was = ride.riding;
      if (ride.frame(st, zoom, clock, cam, me, (shown) => showView(ctx, shown)) === "ride") {
        if (!was) {
          picked = pickedUnit = null;
          startPlacing(null);
        }
        rideHint?.set(st.riding ? (UNITS.find(st.riding)?.name ?? st.riding) : null);
        // Riding a unit, the player hears with its soldier's ears again.
        if (cam.ear === ear) cam.ear = null;
        // (Its fellow units are still drawn as soldiers about it; the fights' marks fade unseen.)
        pulses.update(frame.realDt);
        lod = lodOf(cam.viewHeight);
        bodies.update(ctx, frame, st.units, lod.bodies);
        return;
      }
      rideHint?.set(null);
      if (demo) {
        demo.step(frame.dt);
        for (const f of demo.fights()) {
          pulses.add(f.x, f.y, clock, f.w);
          if (f.id !== undefined) bodies.down(f.id, f.angle ?? 0);
        }
      }
      pulses.update(frame.realDt);
      // The keys are the commander's, not the soldier's: its body stands (nothing of the command is sent), the move
      // keys pan — unless the clock is stopped (a menu over the match).
      ctx.setControlsEnabled(false);
      if (!ctx.paused && !dragWorld) zoom.pan(ctx.input.moveVector(), shift, frame.realDt);
      zoom.update(frame.realDt);
      // The camera is the commander's: where the zoom looks, as tall as it is, at the height that keeps Scrim's lens.
      cam.follow = zoom.spot;
      cam.followAim = zoom.spot;
      cam.x = zoom.spot.x;
      cam.y = zoom.spot.y;
      cam.viewHeight = cam.baseViewHeight = zoom.view;
      cam.height = cam.baseHeight = heightFor(zoom.view, ctx.settings.cameraHeight / CAMERA_HEIGHT);
      // The ear is the view's: the fight it shows is heard, however wide (zoom.ts `earOver`).
      cam.ear = earOver(zoom.spot, zoom.view, zoom.least, ear);
      lod = lodOf(zoom.view);
      squads = squadsOf(st.units);
      if (!dragging && !dragWorld && pointer.inside && !placing) {
        hover = pickAt(ctx, pointer.x, pointer.y);
        hoverUnit = hover?.kind === "rally" ? null : unitAt(ctx, pointer.x, pointer.y);
      } else if (!pointer.inside) hover = hoverUnit = null;
      if (picked !== null && !st.buildings.some((b) => b.id === picked)) picked = null;
      if (pickedUnit !== null && !st.units.some((u) => u.id === pickedUnit)) pickedUnit = null;
      hud?.render(hudModel(st, picked, (id) => port!.def(id), pickedUnit));
      bodies.update(ctx, frame, st.units, lod.bodies);
      if (overlay) {
        overlay.canvas.classList.toggle("is-placing", placing !== null);
        overlay.canvas.classList.toggle("is-pointing", (hover !== null || hoverUnit !== null) && !placing);
        overlay.canvas.classList.toggle("is-dragging", dragging !== null || dragWorld !== null);
      }
    },
    draw(ctx, frame, out) {
      if (!on || !st || !overlay) return;
      if (ride.riding) {
        bodies.draw(ctx, frame, out, lod.bodies);
        return;
      }
      const s = size(ctx);
      overlay.resize(s.w, s.h);
      const plan = planAt(ctx);
      if (placing && plan) {
        const look = BUILDING_LOOKS.find(placing.id);
        if (look) drawGhost(out, ctx.camera.view(), ctx.glow, placing, look, { x: plan.x, y: plan.y, angle: 0 }, plan.ok);
      }
      bodies.draw(ctx, frame, out, lod.bodies);
      const colors = st.sides.map((_, i) => teamCss(ctx.sim.state, i) ?? "#d9c9b0");
      overlay.draw({
        state: st,
        squads,
        pulses: pulses.list,
        lod,
        time: clock,
        project: project(ctx),
        metre: metreOf(ctx),
        colors,
        hover,
        picked: picked === null ? null : { kind: "building", id: picked },
        placing: placing && plan ? { w: placing.geometry.length, h: placing.geometry.width, x: plan.x, y: plan.y, ok: plan.ok } : null,
        dragging,
      });
    },
    dispose() {
      unmount();
      bodies.reset();
    },
  };
}
