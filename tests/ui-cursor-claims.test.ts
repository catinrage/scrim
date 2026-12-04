/**
 * Coordinated modal/cursor claims across GameUi, scriptScreenSystem, shardfallSystem, and scriptToolsSystem,
 * plus SandboxPanel / GiveTip disposal from GameUi.dispose().
 */
import { afterEach, describe, expect, test } from "bun:test";
import { GameUi } from "../src/ui/game-ui";
import { UiEvents } from "../src/ui/ui-events";
import { listenerFor } from "../src/client/systems/hud";
import { scriptScreenSystem } from "../src/client/systems/script-screen";
import { shardfallSystem } from "../src/client/systems/shardfall/shardfall-system";
import { scriptToolsSystem } from "../src/client/systems/script-tools";
import { GIVE_TIP_REST_MS } from "../src/ui/give-tip";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { harness } from "./effects-fixtures";

let dom: FakeDom | null = null;
afterEach(() => {
  dom?.restore();
  dom = null;
});

function makeCtx(controls: { enabled: boolean; calls: boolean[] }) {
  const h = harness({ fog: false });
  h.ctx.setControlsEnabled = (on: boolean) => {
    controls.enabled = on;
    controls.calls.push(on);
  };
  h.ctx.setPaused = (p: boolean) => {
    (h.ctx as { paused: boolean }).paused = p;
  };
  return h;
}

describe("coordinated DOM modal/cursor managers", () => {
  test("closing shardfall overlay while GameUi pause/panel is open never strips ui-cursor or re-enables controls", () => {
    const d = (dom = installFakeDom("?manual"));
    const controls = { enabled: true, calls: [] as boolean[] };
    const h = makeCtx(controls);
    const mount = d.document.querySelector<FakeElement>("#ui")!;
    const ui = new GameUi(mount as unknown as HTMLElement, h.ctx, new UiEvents(h.ctx.sim, listenerFor(h.ctx)));
    const sf = shardfallSystem();
    const offSf = sf.attach?.(h.ctx);
    try {
      // Activate Shardfall select screen so shardfall holds cursor & controls.
      h.ctx.sim.state.scripts = {
        bags: {
          shardfall: {
            rng: 1,
            data: {
              sf: { phase: "select", ends: 30, round: 1, result: "", shard: null },
            },
            soldiers: {},
            entities: {},
            shown: {},
          },
        },
        events: [],
        inside: {},
        zones: [],
      };
      sf.update?.(h.ctx, h.frame(1 / 60));
      expect(document.body.classList.contains("ui-cursor")).toBe(true);
      expect(controls.enabled).toBe(false);

      // Now open GameUi's sandbox panel over it, then clear shardfall (e.g. select ended).
      ui.setLayer("panel");
      expect(document.body.classList.contains("ui-cursor")).toBe(true);
      expect(controls.enabled).toBe(false);

      // Shardfall unmounts while panel is STILL open: must NOT strip ui-cursor or re-enable controls!
      h.ctx.sim.state.scripts = undefined;
      sf.update?.(h.ctx, h.frame(1 / 60));
      expect(document.body.classList.contains("ui-cursor")).toBe(true);
      expect(controls.enabled).toBe(false);

      // Closing GameUi panel back to "none" and ticking update finally releases cursor and controls.
      ui.setLayer("none");
      ui.update(h.ctx, h.frame(1 / 60));
      expect(document.body.classList.contains("ui-cursor")).toBe(false);
      expect(controls.enabled).toBe(true);
    } finally {
      if (typeof offSf === "function") offSf();
      ui.dispose();
    }
  });

  test("closing GameUi layer while scriptTools modal dialog is open keeps ui-cursor and suppresses controls", () => {
    const d = (dom = installFakeDom("?manual"));
    const controls = { enabled: true, calls: [] as boolean[] };
    const h = makeCtx(controls);
    const mount = d.document.querySelector<FakeElement>("#ui")!;
    const ui = new GameUi(mount as unknown as HTMLElement, h.ctx, new UiEvents(h.ctx.sim, listenerFor(h.ctx)));
    const tools = scriptToolsSystem();
    const offTools = tools.attach?.(h.ctx);
    try {
      // Open a modal dialog via scriptToolsSystem.
      const meId = h.ctx.localId;
      h.ctx.sim.state.scripts = {
        bags: {
          mod: {
            rng: 1,
            data: {},
            soldiers: {
              [String(meId)]: {
                $widgets: [{ id: "confirm", kind: "dialog", serial: 1, title: "Confirm", text: ["Proceed?"], buttons: [{ label: "Yes", command: "!yes" }] }],
              },
            },
            entities: {},
            shown: {},
          },
        },
        events: [],
        inside: {},
        zones: [],
      };
      tools.update?.(h.ctx, h.frame(1 / 60));
      expect(document.body.classList.contains("ui-cursor")).toBe(true);
      expect(controls.enabled).toBe(false);

      // GameUi opens and closes its panel while the modal dialog is STILL open: must keep cursor & disabled controls!
      ui.setLayer("panel");
      ui.setLayer("none");
      ui.update(h.ctx, h.frame(1 / 60));
      expect(document.body.classList.contains("ui-cursor")).toBe(true);
      expect(controls.enabled).toBe(false);

      // Removing the dialog finally restores cursor and controls.
      h.ctx.sim.state.scripts = undefined;
      tools.update?.(h.ctx, h.frame(1 / 60));
      expect(document.body.classList.contains("ui-cursor")).toBe(false);
      expect(controls.enabled).toBe(true);
    } finally {
      if (typeof offTools === "function") offTools();
      ui.dispose();
    }
  });

  test("closing scriptScreen while GameUi panel is open never strips ui-cursor or re-enables controls", () => {
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCancel = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = (() => 1) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = (() => {}) as typeof cancelAnimationFrame;
    try {
      const d = (dom = installFakeDom("?manual"));
      const controls = { enabled: true, calls: [] as boolean[] };
      const h = makeCtx(controls);
      const mount = d.document.querySelector<FakeElement>("#ui")!;
      const ui = new GameUi(mount as unknown as HTMLElement, h.ctx, new UiEvents(h.ctx.sim, listenerFor(h.ctx)));
      const ss = scriptScreenSystem();
      const offSs = ss.attach?.(h.ctx);
      try {
        const meId = h.ctx.localId;
        h.ctx.sim.state.scripts = {
          bags: {
            mod: {
              rng: 1,
              data: {},
              soldiers: {
                [String(meId)]: {
                  $screen: { version: 1, title: "Mod", phase: "over", stageLabel: "Wave", stage: 1, remaining: 0, total: 1, deadline: 0, balance: 0, currency: "g", objective: "Done" },
                },
              },
              entities: {},
              shown: {},
            },
          },
          events: [],
          inside: {},
          zones: [],
        };
        ss.update?.(h.ctx, h.frame(1 / 60));
        expect(document.body.classList.contains("ui-cursor")).toBe(true);
        expect(controls.enabled).toBe(false);

        // Open GameUi panel, then clear scriptScreen while panel stays open.
        ui.setLayer("panel");
        h.ctx.sim.state.scripts = undefined;
        ss.update?.(h.ctx, h.frame(1 / 60));
        expect(document.body.classList.contains("ui-cursor")).toBe(true);
        expect(controls.enabled).toBe(false);

        ui.setLayer("none");
        ui.update(h.ctx, h.frame(1 / 60));
        expect(document.body.classList.contains("ui-cursor")).toBe(false);
        expect(controls.enabled).toBe(true);
      } finally {
        if (typeof offSs === "function") offSs();
        ui.dispose();
      }
    } finally {
      if (prevRaf === undefined) delete (globalThis as Record<string, unknown>).requestAnimationFrame;
      else globalThis.requestAnimationFrame = prevRaf;
      if (prevCancel === undefined) delete (globalThis as Record<string, unknown>).cancelAnimationFrame;
      else globalThis.cancelAnimationFrame = prevCancel;
    }
  });

  test("GameUi.dispose() disposes SandboxPanel and cancels pending GiveTip hover timers", async () => {
    const d = (dom = installFakeDom("?manual"));
    const controls = { enabled: true, calls: [] as boolean[] };
    const h = makeCtx(controls);
    const mount = d.document.querySelector<FakeElement>("#ui")!;
    const ui = new GameUi(mount as unknown as HTMLElement, h.ctx, new UiEvents(h.ctx.sim, listenerFor(h.ctx)));
    ui.setLayer("panel");
    const panelEl = ui.panel.root as unknown as FakeElement;
    const giveItem = panelEl.querySelector<FakeElement>(".give-item[data-item]")!;
    const tipCard = panelEl.querySelector<FakeElement>(".give-tip")!;
    expect(giveItem).toBeDefined();
    panelEl.fire(fakeEvent("pointerover", { target: giveItem }));
    ui.dispose();
    expect(panelEl.listeners.length).toBe(0);
    await Bun.sleep(GIVE_TIP_REST_MS + 40);
    expect(tipCard.hidden).toBe(true);
    expect(tipCard.innerHTML).toBe("");
  });
});
