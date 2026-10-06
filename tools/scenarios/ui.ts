/**
 * ui track scenarios (own file): the HUD at spawn and mid-fight (hit markers,
 * kill feed, damage numbers, name tags), the scoreboard, pause and settings,
 * the sandbox panel and every toggle in it, each debug view, the respawn
 * prompt, sound pings. Each checks through the page that what it did took
 * effect, and fails the run (common.ts `fail`) when it did not.
 */
import { OWN_DROP_WAIT } from "../../src/sim/pickup";
import { run, viewport, type Scenarios } from "./common";
import { UI_LIVE_SCENARIOS } from "./ui-live";
import { UI_SANDBOX_SCENARIOS } from "./ui-sandbox";
import { check, checkLayout, patient, clip, control, domWrites, faceViper, fillScene, focused, get, ids, js, layer, press, reopenWithBots, setting, settingOf, settingsRow, settingsState, shot, shown, slide, stage, step, text } from "./ui-kit";

export const UI_SCENARIOS: Scenarios = patient({
  ...UI_LIVE_SCENARIOS,
  ...UI_SANDBOX_SCENARIOS,
  /** The HUD at spawn: vitals, ammo, weapon, grenades, the crosshair at the aim, radar, an enemy's name tag. */
  async "ui-hud"(page, snap) {
    await stage(page);
    await faceViper(page);
    await step(page, 0.6);
    check((await text(page, '[data-ui="mag"]')) === "30", "the magazine reads 30");
    check((await text(page, '[data-ui="hp-value"]')) === "100", "health reads 100");
    check((await text(page, '[data-ui="weapon"]')) === "Carbine", "the weapon is the Carbine");
    // An enemy in plain sight has no name and no bar over it; the sandbox's debug view (on for the scenarios:
    // common.ts) gives it one.
    await run(page, "__scrim.game.settings.showFoeTags = false");
    await step(page, 1 / 30);
    check(!(await shown(page, ".nametag")), "the enemy in sight has no name tag");
    await run(page, "__scrim.game.settings.showFoeTags = true");
    await step(page, 1 / 30);
    check(await shown(page, ".nametag"), "the sandbox's debug view tags it");
    check(await shown(page, ".radar"), "the radar is up");
    check(!(await shown(page, ".crosshair.is-hidden")), "the crosshair shows");
    // The stance's figure and its key stand on the line the numbers of health and armour stand on (the row's baseline:
    // an empty box put in the row sits on it). Centred in the row they floated above the numbers.
    const line = await get<{ figure: number; key: number; base: number }>(
      page,
      `(() => {
        const probe = document.createElement("i");
        probe.style.cssText = "align-self: baseline; width: 0; height: 0";
        document.querySelector(".vitals-row").append(probe);
        const base = probe.getBoundingClientRect().bottom;
        probe.remove();
        const foot = (s) => document.querySelector(s).getBoundingClientRect().bottom;
        return { figure: foot(".stance-icon"), key: foot(".stance kbd"), base };
      })()`,
    );
    check(Math.abs(line.figure - line.base) < 1 && Math.abs(line.key - line.base) < 1, `the stance stands on the vitals' line (figure ${line.figure.toFixed(1)}, key ${line.key.toFixed(1)}, line ${line.base.toFixed(1)})`);
    await step(page, 1);
    const writes = await domWrites(page, 0.5);
    check(writes.length === 0, `a still world writes nothing to the DOM (${writes.length ? writes.slice(0, 6).join(", ") : "no mutations in 15 frames"})`);
    await shot(page, snap, "spawn");

    // The crosshair sits on the cursor and its gap follows the spread cone: still, running, then firing.
    await run(page, "__scrim.setAim(null)");
    await page.mouse.move(900, 300);
    await step(page, 0.3);
    await step(page, 1.2);
    const at = await get<{ x: number; y: number }>(page, `(() => { const b = document.querySelector(".ch-dot").getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    check(Math.abs(at.x - 900) < 0.6 && Math.abs(at.y - 300) < 0.6, `the crosshair is centred on the cursor (${at.x}, ${at.y})`);
    const still = await get<number>(page, "__scrim.ext.ui.crosshairGap()");
    const aimed = await get<{ x: number; y: number }>(page, `(() => { const g = __scrim.game; const p = g.camera.worldToScreen(g.aim.x, g.aim.y, g.aspect(), 1.2); return { x: p.x * innerWidth, y: p.y * innerHeight }; })()`);
    check(Math.hypot(aimed.x - 900, aimed.y - 300) < 2, `the aim point is under the cursor (${aimed.x.toFixed(1)}, ${aimed.y.toFixed(1)})`);
    await step(page, 0.5, { moveX: -1 });
    const running = await get<number>(page, "__scrim.ext.ui.crosshairGap()");
    check(running > still + 2, `running opens the crosshair (${still.toFixed(1)} → ${running.toFixed(1)} px)`);
    await step(page, 1.2);
    await step(page, 0.4, { buttons: 1 });
    const firing = await get<number>(page, "__scrim.ext.ui.crosshairGap()");
    check(firing > still + 2, `a burst opens it (${still.toFixed(1)} → ${firing.toFixed(1)} px)`);
    await step(page, 1.5);
    const settled = await get<{ gap: number; target: number }>(page, "({ gap: __scrim.ext.ui.crosshairGap(), target: __scrim.ext.ui.crosshairTarget() })");
    check(Math.abs(settled.gap - still) < 1 && Math.abs(settled.gap - settled.target) < 0.5, `and it closes again as the spread recovers (${settled.gap.toFixed(1)} px)`);
    await faceViper(page);

    // Ammo hints: counted ammo, a nearly empty magazine, then a reload.
    await run(page, `(() => { const g = __scrim.game; g.settings.infiniteAmmo = false; g.applySettings(); __scrim.carried(0).mag = 3; })()`);
    await step(page, 1 / 30);
    check((await text(page, '[data-ui="hint"]')).includes("Low ammo"), "a low magazine hints at R");
    check((await get<string>(page, `document.querySelector('[data-ui="ammo"]').dataset.state`)) === "low", "the magazine turns amber");
    await press(page, "KeyR");
    await step(page, 0.8);
    check(await get<boolean>(page, `document.querySelector('[data-ui="reload"]').classList.contains("is-on")`), "the reload bar runs");
    check((await text(page, '[data-ui="hint"]')) === "Reloading", "the hint says Reloading");
    await shot(page, snap, "reloading");
    await step(page, 2);
    check((await text(page, '[data-ui="mag"]')) === "30" && (await text(page, '[data-ui="reserve"]')) === "63", "reloaded: 30 │ 63 from the reserve");

    // Grenades: 4 raises one (its chip lights, the hint gives the throw keys), 4 again the next kind.
    await press(page, "Digit4");
    await step(page, 0.6);
    check((await text(page, ".chip.is-selected .chip-label")) === "HE", "4 raises the HE (chip lit)");
    check((await text(page, '[data-ui="hint"]')).includes("to throw"), "the hint gives the throw keys");
    await press(page, "Digit4");
    await step(page, 0.6);
    check((await text(page, ".chip.is-selected .chip-label")) === "Flash", "4 again: the flashbang");
    await shot(page, snap, "grenade");

    // A gun on the floor: G tosses the Carbine, walking up to it the hint offers it, E takes it — once the gun has lain
    // OWN_DROP_WAIT s: until then whoever let go of it cannot take it back (sim/pickup.ts), and E is not offered.
    await press(page, "Digit1");
    await step(page, 0.8);
    await press(page, "KeyG");
    await step(page, 1.2);
    check(!(await text(page, '[data-ui="hint"]')).includes("Pick up"), "G tosses the Carbine out of reach: no pickup hint");
    await step(page, OWN_DROP_WAIT - 1.2 + 0.1);
    await run(page, `(() => { const d = __scrim.game.sim.state.entities.find((x) => x.kind === "pickup" && x.rack < 0); __scrim.teleport(d.x - 0.8, d.y); })()`);
    await step(page, 0.2);
    check((await text(page, '[data-ui="hint"]')).includes("Pick up Carbine"), `a gun within reach: ${await text(page, '[data-ui="hint"]')}`);
    await press(page, "KeyE");
    await step(page, 0.8);
    check((await text(page, '[data-ui="weapon"]')) === "Carbine" && !(await text(page, '[data-ui="hint"]')).includes("Pick up"), "E picks it up and the hint goes");
  },

  /** Esc pauses (the sim stops), Settings opens and a change sticks, Esc backs out and resumes. */
  async "ui-pause"(page, snap) {
    await stage(page);
    await step(page, 0.2);
    await press(page, "Escape");
    check((await layer(page)) === "pause", "Esc opens the pause menu");
    check(await get<boolean>(page, "__scrim.game.paused"), "the game is paused");
    const t0 = await get<number>(page, "__scrim.game.sim.state.tick");
    await step(page, 0.5, { moveX: 1 });
    check((await get<number>(page, "__scrim.game.sim.state.tick")) === t0, "pausing freezes the sim");
    check(await get<boolean>(page, "document.body.classList.contains('ui-cursor')"), "the OS cursor is back over the menu");
    await shot(page, snap, "pause");
    await page.click('[data-ui="pause"] [data-action="settings"]');
    await step(page, 1 / 30);
    check((await layer(page)) === "settings", "Settings opens");
    // The keyboard: the page opens on Video's first row; E turns the tabs, → moves a slider, ↓ the focus, Enter flips a switch.
    await step(page, 0.1);
    let at = await settingsState(page);
    check(at.open && at.tab === "video" && at.focus === 0, `Settings opens on Video's first row (${js(at)})`);
    await press(page, "KeyE");
    at = await settingsState(page);
    check(at.tab === "audio" && at.focus === 0, `E turns to Audio (${js(at)})`);
    await press(page, "ArrowRight");
    check(Math.abs((await get<number>(page, "__scrim.game.settings.volumeMaster")) - 0.85) < 1e-6, "→ turns the master volume up a step");
    await press(page, "ArrowDown");
    check((await settingsState(page)).focus === 1, "↓ moves through the rows");
    await settingsRow(page, "game", "game.shake");
    await shot(page, snap, "settings-keys");
    await press(page, "Enter");
    check((await get<number>(page, "__scrim.game.camera.shakeScale")) === 0, "Enter flips Screen shake off (the camera's shake scale is 0)");
    await press(page, "Enter");
    check((await get<number>(page, "__scrim.game.camera.shakeScale")) === 1, "and on again");
    // Camera and display settings reach the game, not just the settings object.
    await setting(page, "game.view", 20);
    await setting(page, "game.camera_height", 26);
    await setting(page, "rules.fog", false);
    const cam = await get<{ base: number; h: number; fog: boolean; drawn: number }>(page, `(() => { const g = __scrim.game; __scrim.debugStep(0.05, 30); return { base: g.camera.baseViewHeight, h: g.camera.height, fog: g.visibility.enabled, drawn: g.builder.lists.fog.enabled }; })()`);
    check(cam.base === 20 && cam.h === 26, `View and Height move the camera (${cam.base} tiles, ${cam.h} m)`);
    check(!cam.fog && !cam.drawn, "Fog of war off: visibility and the renderer's fog both off");
    await setting(page, "rules.fog", true);
    // Quality: the presets' budgets reach the renderer, the particle pools and the resolution ceiling (client/quality.ts).
    const quality = (q: string) => setting(page, "video.quality", q).then(() => get<{ q: string; bloom: number; glow: number; lit: number; lights: number; scale: number }>(page, `(() => { const g = __scrim.game; return { q: g.settings.graphicsQuality, bloom: g.renderer.bloomLevels, glow: g.glow.budget, lit: g.lit.budget, lights: g.builder.lightBudget, scale: g.perf.maxScale }; })()`));
    const low = await quality("low");
    check(low.q === "low" && low.bloom === 4 && low.glow === 2500 && low.lit === 1200 && low.lights === 8 && low.scale === 0.7, `Quality Low reaches the game (${JSON.stringify(low)})`);
    const medium = await quality("medium");
    check(medium.bloom === 5 && medium.lights === 12 && medium.scale === 0.85, "Quality Medium: 5 bloom levels, 12 lights, 0.85 scale at most");
    const high = await quality("high");
    check(high.bloom === 6 && high.scale === 1 && high.glow === 6000, "Quality High: the game as designed");
    await setting(page, "game.view", 15);
    await setting(page, "game.camera_height", 20.4);
    await setting(page, "audio.effects", 0.5);
    await setting(page, "audio.ambience", 0.25);
    const vol = await get<number[]>(page, "[__scrim.game.settings.volumeSfx, __scrim.game.settings.volumeAmbience]");
    check(vol[0] === 0.5 && vol[1] === 0.25, `the effects and ambience sliders set their volumes (${vol}; the audio reads them every frame)`);
    await setting(page, "audio.master", 0.35);
    await setting(page, "game.damage_numbers", false);
    const s = await get<{ v: number; dn: boolean }>(page, `({ v: __scrim.game.settings.volumeMaster, dn: __scrim.game.settings.damageNumbers })`);
    check(Math.abs(s.v - 0.35) < 1e-6, `the master volume slider sets the volume (${s.v})`);
    check(!s.dn, "the damage numbers switch turns them off");
    check((await settingOf<number>(page, "audio.master")) === 0.35 && (await settingOf<boolean>(page, "game.damage_numbers")) === false, "the page's settings hold them (kept between runs on a player's page: ui-live)");
    await settingsRow(page, "audio", "audio.master");
    await shot(page, snap, "settings");
    await press(page, "Escape");
    check((await layer(page)) === "pause", "Esc goes back from Settings to the menu");
    const shots = await get<number>(page, "__scrim.game.sim.state.soldiers.find((s) => s.id === __scrim.game.localId).shotCount");
    await page.click('[data-ui="pause"] [data-action="resume"]');
    await step(page, 0.3);
    check((await layer(page)) === "none" && !(await get<boolean>(page, "__scrim.game.paused")), "Resume (a click) closes the menu");
    check((await get<number>(page, "__scrim.game.sim.state.soldiers.find((s) => s.id === __scrim.game.localId).shotCount")) === shots, "the click on Resume does not fire the gun");
    await press(page, "Escape");
    await press(page, "Escape");
    check((await layer(page)) === "none" && !(await get<boolean>(page, "__scrim.game.paused")), "Esc opens and Esc again resumes");
    await step(page, 0.3, { moveX: 1 });
    check((await get<number>(page, "__scrim.game.sim.state.tick")) > t0, "the sim runs again");
  },

  /** Tab shows the scoreboard while held. */
  async "ui-score"(page, snap) {
    await reopenWithBots(page);
    await stage(page, { fog: false });
    await run(page, `(() => { const s = __scrim.game.sim.state.soldiers; s[0].kills = 3; s[0].deaths = 1; s[1].kills = 2; s[2].deaths = 2; })()`);
    await page.keyboard.down("Tab");
    await step(page, 0.1);
    check(await shown(page, '[data-ui="scoreboard"]'), "Tab shows the scoreboard");
    const rows = await get<number>(page, `document.querySelectorAll(".score-row").length`);
    const total = await get<number>(page, "__scrim.game.sim.state.soldiers.length");
    check(rows === total, `one row per soldier (${rows} of ${total})`);
    await shot(page, snap, "scoreboard");
    await page.keyboard.up("Tab");
    await step(page, 0.1);
    check(!(await shown(page, '[data-ui="scoreboard"]')), "releasing Tab hides it");
  },

  /** Mid-fight: hit markers, damage numbers and the kill feed as the player guns Viper down. */
  async "ui-fight"(page, snap) {
    await stage(page);
    const { enemy } = await faceViper(page, true);
    await step(page, 0.3);
    await step(page, 0.12, { buttons: 1 });
    const hits = await get<{ hits: number; numbers: number }>(page, "__scrim.ext.ui.stats()");
    check(hits.hits > 0 && hits.numbers > 0, `shots land: ${hits.hits} hits, ${hits.numbers} damage numbers`);
    check(await get<boolean>(page, `document.querySelector(".hitmarker").classList.contains("is-on")`), "a hit marker flashes");
    check(await get<boolean>(page, `document.querySelector(".crosshair").classList.contains("is-flash") && document.querySelectorAll(".dmg").length > 0`), "the hit flash lights the crosshair and a damage number floats");
    await shot(page, snap, "hits", ["hitmark", "ripple"]);
    await clip(page, "crosshair", viewport().w / 2 - 80, viewport().h / 2 - 140, 420, 260);
    for (let i = 0; i < 12 && (await get<boolean>(page, `__scrim.game.sim.soldier(${enemy}).alive`)); i++) await step(page, 1 / 15, { buttons: 1 });
    check(!(await get<boolean>(page, `__scrim.game.sim.soldier(${enemy}).alive`)), "Viper goes down");
    await step(page, 1 / 30);
    const feed = await get<{ killer: string; victim: string; source: string; local: boolean }[]>(page, "__scrim.ext.ui.feed()");
    check(feed.some((e) => e.victim === "Viper" && e.killer === "Player" && e.local), `the kill feed reads Player → Viper (${JSON.stringify(feed)})`);
    check(await get<boolean>(page, `document.querySelector(".hitmarker").classList.contains("is-kill")`), "the kill marker is the red one");
    await shot(page, snap, "kill", ["hitmark", "ripple"]);
    await clip(page, "killfeed", viewport().w - 400, 0, 400, 120);

    // Damage numbers and the hit flash switched off: hits on a range dummy show neither.
    await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { damageNumbers: false, hitFlash: false }); g.applySettings(); const d = g.sim.state.entities.find((e) => e.kind === "dummy"); g.teleport(d.x - 4, d.y); __scrim.setAim(d.x, d.y); })()`);
    await step(page, 0.5);
    const h0 = (await get<{ hits: number }>(page, "__scrim.ext.ui.stats()")).hits;
    await step(page, 0.12, { buttons: 1 });
    const off = await get<{ hits: number; dmg: number; flash: boolean }>(page, `({ hits: __scrim.ext.ui.stats().hits, dmg: document.querySelectorAll(".dmg").length, flash: document.querySelector(".crosshair").classList.contains("is-flash") })`);
    check(off.hits > h0 && off.dmg === 0 && !off.flash, `switched off: ${off.hits - h0} hits on a dummy, no numbers, no flash`);
  },

  /** Viper kills the player: the respawn prompt counts down, then Space brings the player back. */
  async "ui-respawn"(page, snap) {
    await stage(page, { fog: false });
    const { me, enemy } = await ids(page);
    await run(page, `(() => { const g = __scrim.game; g.teleport(7.5, 17.5, ${enemy}); g.sim.soldier(${me}).hp = 8; g.settings.botsAi = true; g.applySettings(); })()`);
    await run(page, `__scrim.setAim(7.5, 17.5)`);
    for (let i = 0; i < 20 && (await get<boolean>(page, `__scrim.game.sim.soldier(${me}).alive`)); i++) await step(page, 0.1);
    check(!(await get<boolean>(page, `__scrim.game.sim.soldier(${me}).alive`)), "the player is killed");
    await run(page, `(() => { const g = __scrim.game; g.settings.botsAi = false; g.applySettings(); })()`);
    await step(page, 0.7);
    check(await shown(page, '[data-ui="respawn"]'), "the respawn prompt shows");
    const by = await text(page, '[data-ui="respawn-by"]');
    check(by.includes("Viper"), `it names the killer (${by})`);
    const c1 = Number(await text(page, '[data-ui="respawn-count"]'));
    await step(page, 0.5);
    const c2 = Number(await text(page, '[data-ui="respawn-count"]'));
    check(c2 < c1 && c2 > 0, `the countdown runs (${c1} → ${c2})`);
    check(await get<boolean>(page, `document.querySelector('[data-ui="respawn-skip"]').classList.contains("is-ready")`), "Space is offered once it may be used");
    await shot(page, snap, "prompt");
    await page.keyboard.press("Space");
    await step(page, 0.1);
    check(await get<boolean>(page, `__scrim.game.sim.soldier(${me}).alive`), "Space respawns at once");
    check(!(await shown(page, '[data-ui="respawn"]')), "the prompt goes away");
  },

  /** Name tags stand clear of each soldier's team ring and body wherever it is on screen; unseen enemies have none. */
  async "ui-tags"(page, snap) {
    await reopenWithBots(page);
    await stage(page, { time: "noon", fog: false });
    // Everyone but the player round the edges of the screen: the top, the bottom, the corners.
    await run(
      page,
      `(() => { const g = __scrim.game; const spots = [[0.3, 0.14], [0.7, 0.14], [0.5, 0.88], [0.18, 0.8], [0.84, 0.82], [0.12, 0.3], [0.9, 0.42]];
        g.sim.state.soldiers.filter((s) => s.id !== g.localId).forEach((s, i) => { const [u, v] = spots[i % spots.length]; const p = g.camera.screenToWorld(u, v, g.aspect(), 0); g.teleport(p.x, p.y, s.id); }); })()`,
    );
    await step(page, 0.3);
    const tags = await get<{ name: string; bottom: number; top: number }[]>(
      page,
      `(() => { const g = __scrim.game; const a = g.aspect(); const H = innerHeight; return [...document.querySelectorAll(".nametag")].map((n) => { const s = g.sim.soldier(Number(n.dataset.id));
        const y = (dy, z) => g.camera.worldToScreen(s.x, s.y - dy, a, z).y * H;
        return { name: s.name, bottom: n.getBoundingClientRect().bottom, top: Math.min(y(0.52, 0), y(0.3, 1.45), y(0.18, 1.8)) }; }); })()`,
    );
    const others = await get<number>(page, "__scrim.game.sim.state.soldiers.length - 1");
    check(tags.length === others, `fog of war off: every other soldier has a tag (${tags.length} of ${others})`);
    const covering = tags.filter((t) => t.bottom > t.top - 1).map((t) => `${t.name} ${t.bottom.toFixed(0)} > ${t.top.toFixed(0)}`);
    check(covering.length === 0, `every tag clears its soldier's ring and body${covering.length ? ` (${covering.join(", ")})` : ""}`);
    await shot(page, snap, "edges");

    // Fog of war on: an enemy behind a wall loses his tag, a teammate there keeps his.
    const who = await get<{ enemy: number; mate: number; x: number; y: number } | null>(
      page,
      `(() => { const g = __scrim.game; g.settings.fogOfWar = true; g.applySettings(); __scrim.debugStep(0.05, 30); const me = g.sim.soldier(g.localId); const v = g.visibility;
        const spot = [[8.5, 11.5], [6.5, 11.5], [12.5, 11.5], [24.5, 13.5]].find(([x, y]) => !v.canSee(x, y)); if (!spot) return null;
        const enemy = g.sim.state.soldiers.find((s) => s.team !== me.team).id; const mate = g.sim.state.soldiers.find((s) => s.team === me.team && s.id !== me.id).id;
        g.teleport(spot[0], spot[1], enemy); g.teleport(spot[0] + 1, spot[1], mate); return { enemy, mate, x: spot[0], y: spot[1] }; })()`,
    );
    check(who !== null, "a spot out of sight");
    if (!who) return;
    await step(page, 0.3);
    const unseen = await get<boolean>(page, `!__scrim.game.visibility.canSee(__scrim.game.sim.soldier(${who.enemy}).x, __scrim.game.sim.soldier(${who.enemy}).y)`);
    check(unseen && !(await shown(page, `.nametag[data-id="${who.enemy}"]`)), "an enemy out of sight has no tag");
    check(await shown(page, `.nametag[data-id="${who.mate}"]`), "a teammate out of sight keeps his");
  },

  /**
   * Layout at the harness size (run it with SHOT_W / SHOT_H: 1280×720, 1920×1080, 960×540): the busy HUD at noon
   * (kill feed, hint, hit marker, damage number, tags), the scoreboard, pause, settings and the panel — each checked
   * to fit the window and not to overlap its neighbours.
   */
  async "ui-layout"(page, snap) {
    await reopenWithBots(page);
    await stage(page, { time: "noon" });
    await fillScene(page);
    await checkLayout(page, "hud", [".radar", ".killfeed", ".hud-status", ".hud-vitals", ".hud-arms", ".hud-hint.is-visible"]);
    await shot(page, snap, "hud", ["hitmark", "ripple"]);
    await page.keyboard.down("Tab");
    await step(page, 1 / 30);
    await checkLayout(page, "scoreboard", [".scoreboard"]);
    await shot(page, snap, "scoreboard");
    await page.keyboard.up("Tab");
    await press(page, "Escape");
    await checkLayout(page, "pause", [".pause-col", ".pause-foot"]);
    await shot(page, snap, "pause");
    await page.click('[data-ui="pause"] [data-action="settings"]');
    await step(page, 1 / 30);
    await checkLayout(page, "settings", [".settings-head", ".settings-tabs", ".settings-body", ".settings-help", ".settings-foot"]);
    await shot(page, snap, "settings");
    await press(page, "Escape");
    await press(page, "Escape");
    await press(page, "F1");
    await checkLayout(page, "panel", [".sandbox", ".killfeed", ".hud-arms"]);
    await page.keyboard.down("Tab");
    await step(page, 1 / 30);
    await checkLayout(page, "panel + scoreboard", [".sandbox", ".scoreboard"]);
    await shot(page, snap, "panel");
    await page.keyboard.up("Tab");
  },

  /** Sound pings: a shot and a blast out of sight ring in the world and on the radar; seen ones and switched-off ones do not. */
  async "ui-pings"(page, snap) {
    await stage(page);
    await run(page, `__scrim.setAim(12, 17.5)`);
    await step(page, 0.2);
    // The radar's lit area is the fog of war's line of sight: along each ray, what it lights (short of a low wall's
    // shadow, then from its end to the reach) is what the eye sees, away from the edges.
    const agree = await get<{ n: number; bad: number; same: boolean }>(
      page,
      `(() => { const r = __scrim.ext.ui.radarSight(); const v = __scrim.game.visibility; let n = 0, bad = 0; const N = r.reach.length;
        for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
          for (let d = 0.8; d < Math.min(30, r.reach[i] + 3); d += 0.5) {
            if ([r.reach[i], r.from[i], r.to[i]].some((e) => Math.abs(d - e) < 0.3)) continue;
            const lit = d < r.from[i] || (d >= r.to[i] && d < r.reach[i]);
            n++; if (lit !== v.canSee(r.x + c * d, r.y + s * d)) bad++; } }
        return { n, bad, same: Math.hypot(r.x - v.eyeX, r.y - v.eyeY) < 1e-6 }; })()`,
    );
    check(agree.same && agree.n > 600 && agree.bad <= agree.n * 0.05, `the radar's lit area is the fog of war's (${agree.n - agree.bad} of ${agree.n} points agree)`);
    // Somewhere the player hears but cannot see (behind the spawn's north wall).
    const spot = await get<{ x: number; y: number } | null>(
      page,
      `(() => { const v = __scrim.game.visibility; for (const [x, y] of [[8.5, 11.5], [6.5, 11.5], [12.5, 11.5], [24.5, 13.5], [14.5, 22.5]]) if (!v.canSee(x, y)) return { x, y }; return null; })()`,
    );
    check(spot !== null, "found a spot out of sight");
    if (!spot) return;
    const emit = (type: string, extra: string) => run(page, `__scrim.game.sim.events.emit(${JSON.stringify(type)}, { x: ${spot.x}, y: ${spot.y}, ${extra} })`);
    const before = await get<{ pings: number; rings: number }>(page, "__scrim.ext.ui.stats()");
    await emit("shot", `soldierId: 999, weapon: "carbine", z: 1.2, angle: 0, burst: 0, mag: 29`);
    await step(page, 0.12);
    await run(page, `__scrim.game.sim.events.emit("step", { soldierId: 998, x: ${spot.x + 2.5}, y: ${spot.y + 0.5}, foot: 0, surface: "sand", speed: 4.6, loud: true })`);
    await step(page, 0.2);
    const mid = await get<{ pings: number; rings: number }>(page, "__scrim.ext.ui.stats()");
    // (A running step is heard, never drawn: ui/ui-events.ts PING_RINGS.)
    check(mid.pings === before.pings + 1 && mid.rings > before.rings, `a shot and a running step out of sight: 1 ping (the shot's), ${mid.rings - before.rings} rings in the world`);
    await shot(page, snap, "rings");
    await clip(page, "radar", 0, 0, 240, 240);
    await emit("explode", `grenadeId: 998, ownerId: 999, z: 0.1, radius: 4.5`);
    await step(page, 0.1);
    const after = await get<{ pings: number; rings: number }>(page, "__scrim.ext.ui.stats()");
    check(after.pings === mid.pings + 1, "an unseen blast pings too");
    const n = after.pings;
    await run(page, `__scrim.game.sim.events.emit("shot", { soldierId: 999, weapon: "carbine", x: 6.5, y: 17.5, z: 1.2, angle: 0, burst: 0, mag: 29 })`);
    check((await get<{ pings: number }>(page, "__scrim.ext.ui.stats()")).pings === n, "a shot in plain sight makes no ping");
    await run(page, `__scrim.game.settings.soundPings = false`);
    await emit("explode", `grenadeId: 997, ownerId: 999, z: 0.1, radius: 4.5`);
    check((await get<{ pings: number }>(page, "__scrim.ext.ui.stats()")).pings === n, "switched off: no pings");
    // Fog of war off: the world hides nothing, so the radar lights its whole disc.
    await run(page, `(() => { const g = __scrim.game; g.settings.fogOfWar = false; g.applySettings(); })()`);
    await step(page, 0.1);
    await clip(page, "radar-no-fog", 0, 0, 240, 240);
  },
});
