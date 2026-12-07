import { describe, expect, test } from "bun:test";
import { FrameBuilder } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import { customVfxSystem } from "../src/client/systems/custom-vfx";
import { installCustomVfx, parseVfxData } from "../src/packages/vfx";
import { MAX_LIGHTS } from "../src/render/frame-uniforms";
import { DECAL_KIND } from "../src/render/decal-layout";
import { scriptsFor } from "../src/sim/scripts/shown";
import type { SimEventMap } from "../src/sim/events";
import { harness } from "./effects-fixtures";
import { hostedMatch, hostOn, run, source } from "./script-host-fixtures";

describe("Server Script VFX API (`vfx.*` from \"scrim\")", () => {
  test("roundtrips define, emit, addLight/removeLight, addBeam/removeBeam, addDecal/removeDecal, and clear", async () => {
    const code = `
      import { vfx, store, players, after } from "scrim";

      const defOk = vfx.define("void-burst", {
        layers: [
          { kind: "particles", count: 12, shape: "spark", speed: [2, 5], life: [0.3, 0.6], sizeStart: 0.05, sizeEnd: 0.01, colorStart: "#9944ff" },
          { kind: "shock", radius: 4, strength: 0.6, duration: 0.4, color: "#aa55ff" },
          { kind: "light", color: "#aa55ff", radius: 7, intensity: 3, duration: 0.4 },
          { kind: "beam", width: 0.1, color: "#aa55ff", colorEnd: "#ffffff", glow: 1.5, jitter: 0.25, duration: 0.35 },
          { kind: "decal", style: "scorch", radius: 1.5, color: "#1a1220" },
        ],
      });
      const badDef = vfx.define("BAD ID", { layers: [] });
      const lightOk = vfx.addLight("beacon", { x: 10, y: 10, z: 2, color: "#ffaa22", radius: 9, intensity: 3, coneAngle: 1.1, coneDir: 0.5, flicker: 0.2, pulseSpeed: 2, duration: 10 });
      const beamOk = vfx.addBeam("tether", { x: 8, y: 8, z: 1.2, tx: 14, ty: 10, tz: 1.5, width: 0.09, color: "#33ccff", glow: 1.8, jitter: 0.3, duration: 10 });
      const decalOk = vfx.addDecal("sigil", { x: 12, y: 12, style: "rune", radius: 2.2, color: "#44ddff", angle: 0.7, duration: 10 });

      store.set("init", { defOk, badDef, lightOk, beamOk, decalOk });

      after(0.1, () => {
        const p = players.all()[0];
        const emitAll = vfx.emit("void-burst", { x: 10, y: 10, z: 0.5, tx: 14, ty: 10, tz: 1.2, scale: 1.5, color: "#ff44cc", angle: 0.5 });
        const emitTo = vfx.emit("void-burst", { x: 10, y: 10, to: p.id });
        const emitTeam = vfx.emit("void-burst", { x: 10, y: 10, team: 0 });
        const emitBothInvalid = vfx.emit("void-burst", { x: 10, y: 10, to: p.id, team: 0 });
        store.set("emits", { emitAll, emitTo, emitTeam, emitBothInvalid });
      });

      after(0.2, () => {
        const rmLight = vfx.removeLight("beacon");
        const rmLightAgain = vfx.removeLight("beacon");
        const rmBeam = vfx.removeBeam("tether");
        const rmDecal = vfx.removeDecal("sigil");
        store.set("removed", { rmLight, rmLightAgain, rmBeam, rmDecal });
      });

      after(0.3, () => {
        vfx.addLight("l2", { x: 10, y: 10, color: "#ffffff", radius: 5 });
        vfx.addBeam("b2", { x: 10, y: 10, tx: 12, ty: 10 });
        vfx.addDecal("d2", { x: 10, y: 10, style: "ring", radius: 1.5 });
        vfx.clear();
      });
    `;

    const { sim, host } = await hostedMatch({ mode: "tdm", map: "dust-yard", bots: [1, 1], seed: 11 }, [source("vfx-mod", code)]);
    const mediaEvents: SimEventMap["scriptMedia"][] = [];
    sim.events.on("scriptMedia", (e) => mediaEvents.push(e));

    const bag = () => sim.state.scripts!.bags["vfx-mod"]!;
    expect(bag().data.init).toEqual({ defOk: true, badDef: false, lightOk: true, beamOk: true, decalOk: true });
    expect(bag().shown["$vfx:defs"]).toBe("public");
    expect(bag().shown["$vfx:lights"]).toBe("public");
    expect(bag().shown["$vfx:beams"]).toBe("public");
    expect(bag().shown["$vfx:decals"]).toBe("public");

    // Replicated public view keeps all $vfx:* keys for clients
    const publicScripts = scriptsFor(sim.state.scripts!, { soldierGroups: () => 0, knowsEntity: () => false });
    const pubData = publicScripts.bags["vfx-mod"]!.data;
    expect(pubData["$vfx:defs"]).toBeDefined();
    expect(pubData["$vfx:lights"]).toBeDefined();
    expect(pubData["$vfx:beams"]).toBeDefined();
    expect(pubData["$vfx:decals"]).toBeDefined();

    // Advance past 0.1s emits
    run(sim, 8);
    expect(bag().data.emits).toEqual({ emitAll: true, emitTo: true, emitTeam: true, emitBothInvalid: false });
    expect(mediaEvents).toHaveLength(3);
    expect(mediaEvents[0]).toMatchObject({ kind: "vfx", id: "void-burst", x: 10, y: 10, z: 0.5, tx: 14, ty: 10, tz: 1.2, scale: 1.5, color: 0xff44cc, angle: 0.5, to: -1, team: -1 });
    expect(mediaEvents[1]!.to).toBeGreaterThanOrEqual(0);
    expect(mediaEvents[2]!.team).toBe(0);

    // Advance past 0.2s removals
    run(sim, 8);
    expect(bag().data.removed).toEqual({ rmLight: true, rmLightAgain: false, rmBeam: true, rmDecal: true });
    expect(bag().data["$vfx:lights"]).toBeUndefined();
    expect(bag().data["$vfx:beams"]).toBeUndefined();
    expect(bag().data["$vfx:decals"]).toBeUndefined();

    // Advance past 0.3s clear() — persistent items cleared, defs retained
    run(sim, 8);
    expect(bag().data["$vfx:lights"]).toBeUndefined();
    expect(bag().data["$vfx:beams"]).toBeUndefined();
    expect(bag().data["$vfx:decals"]).toBeUndefined();
    expect(bag().data["$vfx:defs"]).toBeDefined();

    // Detaching script via sim action cleans up all $vfx:* keys
    sim.dispatch({ type: "script", op: "detach", id: "vfx-mod" });
    expect(bag().data["$vfx:defs"]).toBeUndefined();
    host.close();
  });

  test("enforces per-script caps (64 defs, 16 lights, 16 beams, 32 decals)", async () => {
    const code = `
      import { vfx, store } from "scrim";
      let defs = 0, lights = 0, beams = 0, decals = 0;
      for (let i = 0; i < 70; i++) {
        if (vfx.define("fx-" + i, { layers: [{ kind: "shock", radius: 2 }] })) defs++;
      }
      // Updating an existing definition still succeeds at cap
      const updateAtCap = vfx.define("fx-0", { layers: [{ kind: "shock", radius: 5 }] });
      for (let i = 0; i < 20; i++) {
        if (vfx.addLight("l-" + i, { x: 10, y: 10, color: "#ffaa00", radius: 5 })) lights++;
      }
      for (let i = 0; i < 20; i++) {
        if (vfx.addBeam("b-" + i, { x: 10, y: 10, tx: 14, ty: 10 })) beams++;
      }
      for (let i = 0; i < 40; i++) {
        if (vfx.addDecal("d-" + i, { x: 10, y: 10, style: "ring", radius: 1 })) decals++;
      }
      store.set("caps", { defs, updateAtCap, lights, beams, decals });
    `;
    const { sim, host } = await hostedMatch({ mode: "tdm", map: "dust-yard", bots: [1, 1], seed: 12 }, [source("caps", code)]);
    expect(sim.state.scripts!.bags.caps!.data.caps).toEqual({
      defs: 64,
      updateAtCap: true,
      lights: 16,
      beams: 16,
      decals: 32,
    });
    host.close();
  });
});

describe("Client 3D Custom VFX System (`src/client/systems/custom-vfx.ts`)", () => {
  test("renders emitted multi-layer recipes (particles, shocks, lights, beams, decals) and cleans up on reset", async () => {
    const h = harness({ fog: false });
    const customVfx = customVfxSystem();
    customVfx.attach?.(h.ctx);
    const builder = new FrameBuilder(createPost());

    // Also install a package recipe from data/vfx.json
    const pkgRecipes = parseVfxData(
      JSON.stringify([
        {
          id: "pkg-nova",
          layers: [
            { kind: "particles", count: 10, shape: "spark", speed: [2, 4], life: [0.5, 0.8], sizeStart: 0.05, sizeEnd: 0.01, colorStart: "#ff8822" },
            { kind: "particles", count: 4, shape: "smoke", speed: [0.5, 1], life: [0.6, 1.0], sizeStart: 0.3, sizeEnd: 0.8, colorStart: "#555555" },
            { kind: "shock", radius: 5, strength: 0.7, duration: 0.5, color: "#ffaa44" },
            { kind: "light", color: "#ff8822", radius: 8, intensity: 3, duration: 0.5, flicker: 0.3 },
            { kind: "beam", width: 0.1, color: "#ffaa22", colorEnd: "#ffffff", glow: 1.5, jitter: 0.25, duration: 0.5 },
            { kind: "decal", style: "scorch", radius: 2, color: "#181412" },
          ],
        },
      ]),
    );
    const offPkg = installCustomVfx(pkgRecipes);

    try {
      const cx = h.ctx.camera.view().x;
      const cy = h.ctx.camera.view().y;
      h.emit("scriptMedia", {
        script: "mod",
        kind: "vfx",
        id: "pkg-nova",
        x: cx,
        y: cy,
        z: 0.5,
        tx: cx + 4,
        ty: cy + 1,
        tz: 1.0,
        volume: 1,
        scale: 1,
        to: -1,
        team: -1,
      });

      customVfx.update?.(h.ctx, h.frame(0.05));
      const view = builder.build(h.ctx, h.frame(0.05), [customVfx]);

      expect(view.glow.count).toBeGreaterThan(10); // sparks + shock ring + beam glow segments
      expect(view.lit.count).toBeGreaterThan(4); // smoke + beam core segments
      expect(view.shocks.length).toBeGreaterThanOrEqual(1);
      expect(view.lights.length).toBeGreaterThanOrEqual(1);
      expect(view.lights.length).toBeLessThanOrEqual(MAX_LIGHTS);
      expect(view.decals.some((d) => d.kind === DECAL_KIND.Scorch)).toBe(true);

      // Reset clears all active transient shocks, lights, beams, and decals
      h.emit("reset", { seed: 7 });
      h.ctx.glow.clear();
      h.ctx.lit.clear();
      const afterReset = builder.build(h.ctx, h.frame(0.05), [customVfx]);
      expect(afterReset.shocks).toHaveLength(0);
      expect(afterReset.lights).toHaveLength(0);
      expect(afterReset.decals).toHaveLength(0);
      expect(afterReset.glow.count).toBe(0);
      expect(afterReset.lit.count).toBe(0);
    } finally {
      offPkg();
      customVfx.dispose?.();
    }
  });

  test("renders persistent $vfx:lights (within MAX_LIGHTS, with spotlight cones), $vfx:beams, and $vfx:decals, and expires timed ones", async () => {
    const h = harness({ fog: false });
    const customVfx = customVfxSystem();
    customVfx.attach?.(h.ctx);
    const builder = new FrameBuilder(createPost());

    const cx = Math.max(2, Math.min(h.ctx.sim.map.w - 4, h.ctx.camera.view().x));
    const cy = Math.max(2, Math.min(h.ctx.sim.map.h - 4, h.ctx.camera.view().y));
    h.ctx.camera.snap(cx, cy);

    const code = `
      import { vfx } from "scrim";
      // Add 16 lights (more than MAX_LIGHTS when combined with other lights) including a spotlight cone
      vfx.addLight("spot-0", { x: ${cx}, y: ${cy}, z: 2, color: "#44ccff", radius: 9, intensity: 4, coneAngle: 1.0, coneDir: 0.4, flicker: 0.3, pulseSpeed: 2, duration: 0.4 });
      for (let i = 1; i < 16; i++) {
        vfx.addLight("pt-" + i, { x: ${cx} + (i % 4) * 0.4, y: ${cy} + Math.floor(i / 4) * 0.4, color: "#ffaa44", radius: 6, intensity: 2, duration: 0.4 });
      }
      vfx.addBeam("arc-1", { x: ${cx}, y: ${cy}, z: 1, tx: ${cx + 3}, ty: ${cy}, tz: 1.2, width: 0.08, color: "#33ddff", glow: 1.6, jitter: 0.3, duration: 0.4 });
      vfx.addDecal("rune-1", { x: ${cx}, y: ${cy}, style: "rune", radius: 2, color: "#66aaff", angle: 0.5, duration: 0.4 });
      vfx.addDecal("scorch-perm", { x: ${cx + 1}, y: ${cy}, style: "scorch", radius: 1.5, color: "#151210" });
      vfx.addDecal("enemy-only", { x: ${cx}, y: ${cy}, style: "ring", radius: 2, color: "#ff2222", team: 1 });
    `;
    const hosted = await hostOn(h.ctx.sim, [source("persist", code)]);

    try {
      customVfx.update?.(h.ctx, h.frame(0.05));
      const view = builder.build(h.ctx, h.frame(0.05), [customVfx]);

      // FrameBuilder enforces MAX_LIGHTS cap cleanly even with 16 persistent lights + beam/rune glow lights
      expect(view.lights.length).toBeGreaterThan(0);
      expect(view.lights.length).toBeLessThanOrEqual(MAX_LIGHTS);
      expect(view.lights.some((l) => l.coneOuter > -1)).toBe(true);
      // Beam + rune particles emitted into glow & lit batches
      expect(view.glow.count).toBeGreaterThan(0);
      expect(view.lit.count).toBeGreaterThan(0);
      // Non-timed scorch decal stamped into decal map once
      expect(view.decals.filter((d) => d.kind === DECAL_KIND.Scorch)).toHaveLength(1);

      // Second frame does not duplicate the permanent scorch stamp
      const view2 = builder.build(h.ctx, h.frame(0.05), [customVfx]);
      expect(view2.decals.filter((d) => d.kind === DECAL_KIND.Scorch)).toHaveLength(0);

      // Advance sim time past 0.4s duration: timed lights, beam, and rune expire automatically
      run(h.ctx.sim, 32); // 0.5s at 64 Hz
      customVfx.update?.(h.ctx, h.frame(0.05));
      h.ctx.glow.clear();
      h.ctx.lit.clear();
      const afterExpire = builder.build(h.ctx, h.frame(0.05), [customVfx]);
      expect(afterExpire.lights).toHaveLength(0);
    } finally {
      hosted.host.close();
      customVfx.dispose?.();
    }
  });
});
