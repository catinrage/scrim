/**
 * ui track scenarios (own file): the HUD at spawn and mid-fight (hit markers,
 * kill feed, damage numbers, name tags), the scoreboard, pause and settings,
 * the sandbox panel and every toggle in it, each debug view, the respawn
 * prompt, sound pings. Each checks through the page that what it did took
 * effect, and fails the run (common.ts `fail`) when it did not.
 */
import { run, type Scenarios } from "./common";
import { UI_LIVE_SCENARIOS } from "./ui-live";
import { check, checkLayout, patient, clip, control, domWrites, faceViper, fillScene, focused, get, ids, layer, press, reopenWithBots, shot, shown, slide, stage, step, text } from "./ui-kit";

export const UI_SCENARIOS: Scenarios = patient({
  ...UI_LIVE_SCENARIOS,
  /** The HUD at spawn: vitals, ammo, weapon, grenades, the crosshair at the aim, radar, an enemy's name tag. */
  async "ui-hud"(page, snap) {
    await stage(page);
    await faceViper(page);
    await step(page, 0.6);
    check((await text(page, '[data-ui="mag"]')) === "30", "the magazine reads 30");
    check((await text(page, '[data-ui="hp-value"]')) === "100", "health reads 100");
    check((await text(page, '[data-ui="weapon"]')) === "Carbine", "the weapon is the Carbine");
    check(await shown(page, ".nametag"), "the enemy in sight has a name tag");
    check(await shown(page, ".radar"), "the radar is up");
    check(!(await shown(page, ".crosshair.is-hidden")), "the crosshair shows");
    await step(page, 1);
    const writes = await domWrites(page, 0.5);
    check(writes.length === 0, `a still world writes nothing to the DOM (${writes.length ? writes.slice(0, 6).join(", ") : "no mutations in 15 frames"})`);
    await shot(page, snap, "spawn");

    // The crosshair sits on the cursor and its gap follows the spread cone: still, running, then firing.
    await run(page, "__echo.setAim(null)");
    await page.mouse.move(900, 300);
    await step(page, 0.3);
    await step(page, 1.2);
    const at = await get<{ x: number; y: number }>(page, `(() => { const b = document.querySelector(".ch-dot").getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    check(Math.abs(at.x - 900) < 0.6 && Math.abs(at.y - 300) < 0.6, `the crosshair is centred on the cursor (${at.x}, ${at.y})`);
    const still = await get<number>(page, "__echo.ext.ui.crosshairGap()");
    const aimed = await get<{ x: number; y: number }>(page, `(() => { const g = __echo.game; const p = g.camera.worldToScreen(g.aim.x, g.aim.y, g.aspect(), 1.2); return { x: p.x * innerWidth, y: p.y * innerHeight }; })()`);
    check(Math.hypot(aimed.x - 900, aimed.y - 300) < 2, `the aim point is under the cursor (${aimed.x.toFixed(1)}, ${aimed.y.toFixed(1)})`);
    await step(page, 0.5, { moveX: -1 });
    const running = await get<number>(page, "__echo.ext.ui.crosshairGap()");
    check(running > still + 2, `running opens the crosshair (${still.toFixed(1)} → ${running.toFixed(1)} px)`);
    await step(page, 1.2);
    await step(page, 0.4, { buttons: 1 });
    const firing = await get<number>(page, "__echo.ext.ui.crosshairGap()");
    check(firing > still + 2, `a burst opens it (${still.toFixed(1)} → ${firing.toFixed(1)} px)`);
    await step(page, 1.5);
    const settled = await get<{ gap: number; target: number }>(page, "({ gap: __echo.ext.ui.crosshairGap(), target: __echo.ext.ui.crosshairTarget() })");
    check(Math.abs(settled.gap - still) < 1 && Math.abs(settled.gap - settled.target) < 0.5, `and it closes again as the spread recovers (${settled.gap.toFixed(1)} px)`);
    await faceViper(page);

    // Ammo hints: counted ammo, a nearly empty magazine, then a reload.
    await run(page, `(() => { const g = __echo.game; g.settings.infiniteAmmo = false; g.applySettings(); g.sim.soldier(g.localId).slots[0].mag = 3; })()`);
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

    // A gun on the floor: G tosses the Carbine, walking up to it the hint offers it, E takes it.
    await press(page, "Digit1");
    await step(page, 0.8);
    await press(page, "KeyG");
    await step(page, 1.2);
    check(!(await text(page, '[data-ui="hint"]')).includes("Pick up"), "G tosses the Carbine out of reach: no pickup hint");
    await run(page, `(() => { const d = __echo.game.sim.state.drops.find((x) => !x.fromRack); __echo.teleport(d.x - 0.8, d.y); })()`);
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
    check(await get<boolean>(page, "__echo.game.paused"), "the game is paused");
    const t0 = await get<number>(page, "__echo.game.sim.state.tick");
    await step(page, 0.5, { moveX: 1 });
    check((await get<number>(page, "__echo.game.sim.state.tick")) === t0, "pausing freezes the sim");
    check(await get<boolean>(page, "document.body.classList.contains('ui-cursor')"), "the OS cursor is back over the menu");
    await shot(page, snap, "pause");
    await page.click('[data-ui="pause"] [data-action="settings"]');
    await step(page, 1 / 30);
    check((await layer(page)) === "settings", "Settings opens");
    // The keyboard: the first control has focus, → moves the slider, ↓ the focus, Space flips a switch.
    await step(page, 0.1);
    check((await focused(page)) === "master", `Settings opens on the first control (${await focused(page)})`);
    await press(page, "ArrowRight");
    check(Math.abs((await get<number>(page, "__echo.game.settings.volumeMaster")) - 0.84) < 1e-6, "→ turns the master volume up a step");
    for (let i = 0; i < 5; i++) await press(page, "ArrowDown");
    check((await focused(page)) === "screen-shake", `↓ moves through the controls (${await focused(page)})`);
    await press(page, "Space");
    check((await get<number>(page, "__echo.game.camera.shakeScale")) === 0, "Space flips Screen shake off (the camera's shake scale is 0)");
    await press(page, "Space");
    // Camera and display settings reach the game, not just the settings object.
    await slide(page, "settings", "view", 20);
    await slide(page, "settings", "height", 26);
    await control(page, "settings", "fog-of-war");
    const cam = await get<{ base: number; h: number; fog: boolean; drawn: number }>(page, `(() => { const g = __echo.game; __echo.debugStep(0.05, 30); return { base: g.camera.baseViewHeight, h: g.camera.height, fog: g.visibility.enabled, drawn: g.builder.lists.fog.enabled }; })()`);
    check(cam.base === 20 && cam.h === 26, `View and Height move the camera (${cam.base} tiles, ${cam.h} m)`);
    check(!cam.fog && !cam.drawn, "Fog of war off: visibility and the renderer's fog both off");
    await control(page, "settings", "fog-of-war");
    await slide(page, "settings", "view", 15);
    await slide(page, "settings", "height", 20.4);
    await slide(page, "settings", "effects", 0.5);
    await slide(page, "settings", "ambience", 0.25);
    const vol = await get<number[]>(page, "[__echo.game.settings.volumeSfx, __echo.game.settings.volumeAmbience]");
    check(vol[0] === 0.5 && vol[1] === 0.25, `the effects and ambience sliders set their volumes (${vol}; the audio reads them every frame)`);
    await slide(page, "settings", "master", 0.35);
    await control(page, "settings", "damage-numbers");
    const s = await get<{ v: number; dn: boolean; stored: string }>(page, `({ v: __echo.game.settings.volumeMaster, dn: __echo.game.settings.damageNumbers, stored: localStorage.getItem("echo-strike:settings:v1") ?? "" })`);
    check(Math.abs(s.v - 0.35) < 1e-6, `the master volume slider sets the volume (${s.v})`);
    check(!s.dn, "the damage numbers switch turns them off");
    check(s.stored.includes('"volumeMaster":0.35') && s.stored.includes('"damageNumbers":false'), "settings are remembered in localStorage");
    await shot(page, snap, "settings");
    await press(page, "Escape");
    check((await layer(page)) === "pause", "Esc goes back from Settings to the menu");
    const shots = await get<number>(page, "__echo.game.sim.state.soldiers.find((s) => s.id === __echo.game.localId).shotCount");
    await page.click('[data-ui="pause"] [data-action="resume"]');
    await step(page, 0.3);
    check((await layer(page)) === "none" && !(await get<boolean>(page, "__echo.game.paused")), "Resume (a click) closes the menu");
    check((await get<number>(page, "__echo.game.sim.state.soldiers.find((s) => s.id === __echo.game.localId).shotCount")) === shots, "the click on Resume does not fire the gun");
    await press(page, "Escape");
    await press(page, "Escape");
    check((await layer(page)) === "none" && !(await get<boolean>(page, "__echo.game.paused")), "Esc opens and Esc again resumes");
    await step(page, 0.3, { moveX: 1 });
    check((await get<number>(page, "__echo.game.sim.state.tick")) > t0, "the sim runs again");
  },

  /** Tab shows the scoreboard while held. */
  async "ui-score"(page, snap) {
    await reopenWithBots(page);
    await stage(page, { fog: false });
    await run(page, `(() => { const s = __echo.game.sim.state.soldiers; s[0].kills = 3; s[0].deaths = 1; s[1].kills = 2; s[2].deaths = 2; })()`);
    await page.keyboard.down("Tab");
    await step(page, 0.1);
    check(await shown(page, '[data-ui="scoreboard"]'), "Tab shows the scoreboard");
    const rows = await get<number>(page, `document.querySelectorAll(".score-row").length`);
    const total = await get<number>(page, "__echo.game.sim.state.soldiers.length");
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
    const hits = await get<{ hits: number; numbers: number }>(page, "__echo.ext.ui.stats()");
    check(hits.hits > 0 && hits.numbers > 0, `shots land: ${hits.hits} hits, ${hits.numbers} damage numbers`);
    check(await get<boolean>(page, `document.querySelector(".hitmarker").classList.contains("is-on")`), "a hit marker flashes");
    check(await get<boolean>(page, `document.querySelector(".crosshair").classList.contains("is-flash") && document.querySelectorAll(".dmg").length > 0`), "the hit flash lights the crosshair and a damage number floats");
    await shot(page, snap, "hits", ["hitmark", "ripple"]);
    await clip(page, "crosshair", 560, 220, 420, 260);
    for (let i = 0; i < 12 && (await get<boolean>(page, `__echo.game.sim.soldier(${enemy}).alive`)); i++) await step(page, 1 / 15, { buttons: 1 });
    check(!(await get<boolean>(page, `__echo.game.sim.soldier(${enemy}).alive`)), "Viper goes down");
    await step(page, 1 / 30);
    const feed = await get<{ killer: string; victim: string; source: string; local: boolean }[]>(page, "__echo.ext.ui.feed()");
    check(feed.some((e) => e.victim === "Viper" && e.killer === "Player" && e.local), `the kill feed reads Player → Viper (${JSON.stringify(feed)})`);
    check(await get<boolean>(page, `document.querySelector(".hitmarker").classList.contains("is-kill")`), "the kill marker is the red one");
    await shot(page, snap, "kill", ["hitmark", "ripple"]);
    await clip(page, "killfeed", 880, 0, 400, 120);

    // Damage numbers and the hit flash switched off: hits on a range dummy show neither.
    await run(page, `(() => { const g = __echo.game; Object.assign(g.settings, { damageNumbers: false, hitFlash: false }); g.applySettings(); const d = g.sim.state.dummies[0]; g.teleport(d.x - 4, d.y); __echo.setAim(d.x, d.y); })()`);
    await step(page, 0.5);
    const h0 = (await get<{ hits: number }>(page, "__echo.ext.ui.stats()")).hits;
    await step(page, 0.12, { buttons: 1 });
    const off = await get<{ hits: number; dmg: number; flash: boolean }>(page, `({ hits: __echo.ext.ui.stats().hits, dmg: document.querySelectorAll(".dmg").length, flash: document.querySelector(".crosshair").classList.contains("is-flash") })`);
    check(off.hits > h0 && off.dmg === 0 && !off.flash, `switched off: ${off.hits - h0} hits on a dummy, no numbers, no flash`);
  },

  /** Viper kills the player: the respawn prompt counts down, then Space brings the player back. */
  async "ui-respawn"(page, snap) {
    await stage(page, { fog: false });
    const { me, enemy } = await ids(page);
    await run(page, `(() => { const g = __echo.game; g.teleport(7.5, 17.5, ${enemy}); g.sim.soldier(${me}).hp = 8; g.settings.botsAi = true; g.applySettings(); })()`);
    await run(page, `__echo.setAim(7.5, 17.5)`);
    for (let i = 0; i < 20 && (await get<boolean>(page, `__echo.game.sim.soldier(${me}).alive`)); i++) await step(page, 0.1);
    check(!(await get<boolean>(page, `__echo.game.sim.soldier(${me}).alive`)), "the player is killed");
    await run(page, `(() => { const g = __echo.game; g.settings.botsAi = false; g.applySettings(); })()`);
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
    check(await get<boolean>(page, `__echo.game.sim.soldier(${me}).alive`), "Space respawns at once");
    check(!(await shown(page, '[data-ui="respawn"]')), "the prompt goes away");
  },

  /** F1 opens the sandbox panel; every control in it changes the game, checked through the page. */
  async "ui-panel"(page, snap) {
    await stage(page);
    await press(page, "F1");
    check((await layer(page)) === "panel", "F1 opens the sandbox panel");
    check(!(await get<boolean>(page, "__echo.game.controls.enabled")), "the player's input is held while it is open");
    check(!(await get<boolean>(page, "__echo.game.paused")), "the world keeps running");
    const g = (expr: string) => get<unknown>(page, `(() => { const g = __echo.game; return ${expr}; })()`);

    // The keyboard in the drawer: ↓ to the time presets, → picks the next one, ↓ ← → on the hour slider.
    await press(page, "ArrowDown");
    await press(page, "ArrowDown");
    check((await focused(page)) === "time-of-day-noon", `↓ reaches the time presets (${await focused(page)})`);
    await press(page, "ArrowRight");
    await press(page, "ArrowRight");
    check((await g("g.settings.timeOfDay")) === 0, "→ → chooses Night");
    await press(page, "ArrowDown");
    await press(page, "ArrowRight");
    check((await g("g.settings.timeOfDay")) === 1, "→ on the hour slider: 01:00");
    await press(page, "KeyD");
    check((await g("g.settings.timeOfDay")) === 1 && (await focused(page)) === "hour", "D, the player's key, leaves the slider alone");

    const shots = await get<number>(page, "__echo.game.sim.soldier(__echo.game.localId).shotCount");
    await page.mouse.click(400, 360);
    await step(page, 0.2);
    check((await get<number>(page, "__echo.game.sim.soldier(__echo.game.localId).shotCount")) === shots, "a click on the game while the panel is open does not fire");
    await control(page, "sandbox", "time-of-day-night");
    check((await g("g.settings.timeOfDay")) === 0, "Night sets the hour to 0");
    await step(page, 0.3);
    await shot(page, snap, "night");
    await control(page, "sandbox", "time-of-day-noon");
    check((await g("g.settings.timeOfDay")) === 12, "Noon sets 12");
    await slide(page, "sandbox", "hour", 16.5);
    check((await g("g.settings.timeOfDay")) === 16.5, "the hour slider sets 16.5");
    await control(page, "sandbox", "time-of-day-golden");
    check((await g("g.settings.timeOfDay")) === 18, "Golden sets 18");
    await step(page, 1 / 30);
    check((await g("g.builder.lists.sky.timeOfDay")) === 18, "and the sky draws 18:00");

    await control(page, "sandbox", "fog-of-war");
    check((await g("g.settings.fogOfWar")) === false && (await g("g.visibility.enabled")) === false && (await g("g.builder.lists.fog.enabled")) === 0, "fog of war off: everything is visible, the renderer's fog is off");
    await control(page, "sandbox", "fog-of-war");
    check((await g("g.visibility.enabled")) === true, "fog of war back on");
    await control(page, "sandbox", "sound-pings");
    check((await g("g.settings.soundPings")) === false, "sound pings off");
    await control(page, "sandbox", "sound-pings");

    await control(page, "sandbox", "god-mode");
    check((await g("g.sim.rules.godMode")) === true, "god mode reaches the sim rules");
    check((await text(page, '[data-ui="status"]')).includes("God mode"), "the HUD shows a God mode chip");
    await control(page, "sandbox", "infinite-ammo");
    check((await g("g.sim.rules.infiniteAmmo")) === false, "infinite ammo off reaches the sim rules");
    await control(page, "sandbox", "armour");
    check((await g("g.sim.rules.armour")) === true, "armour on reaches the sim rules");
    const viper = "g.sim.state.soldiers.find((s) => s.isBot)";
    const where = async () => (await g(`[${viper}.x, ${viper}.y]`)) as number[];
    await control(page, "sandbox", "bots-think");
    const a0 = await where();
    await step(page, 1.5);
    const a1 = await where();
    check((await g("g.sim.rules.botsAi")) === true && Math.hypot(a1[0]! - a0[0]!, a1[1]! - a0[1]!) > 0.5, `bots think: Viper moves (${Math.hypot(a1[0]! - a0[0]!, a1[1]! - a0[1]!).toFixed(1)} m)`);
    await control(page, "sandbox", "bots-think");
    await step(page, 0.3);
    const b0 = await where();
    await step(page, 1);
    const b1 = await where();
    check((await g("g.sim.rules.botsAi")) === false && Math.hypot(b1[0]! - b0[0]!, b1[1]! - b0[1]!) < 0.05, "bots stand still (AI off): Viper stops");
    await control(page, "sandbox", "bots-fire");
    check((await g("g.sim.rules.botsFire")) === false, "bots hold fire");
    await control(page, "sandbox", "bots-fire");

    const before = (await g("[g.sim.state.soldiers.filter((s) => s.team === 0 && s.isBot).length, g.sim.state.soldiers.filter((s) => s.team === 1 && s.isBot).length]")) as number[];
    await control(page, "sandbox", "raiders-add");
    await control(page, "sandbox", "task-force-add");
    await control(page, "sandbox", "task-force-add");
    const after = (await g("[g.sim.state.soldiers.filter((s) => s.team === 0 && s.isBot).length, g.sim.state.soldiers.filter((s) => s.team === 1 && s.isBot).length]")) as number[];
    check(after[0] === before[0]! + 1 && after[1] === before[1]! + 2, `bots added per team (${before} → ${after})`);
    await control(page, "sandbox", "task-force-remove");
    const removed = (await g("g.sim.state.soldiers.filter((s) => s.team === 1 && s.isBot).length")) as number;
    check(removed === after[1]! - 1, "a bot removed");
    await shot(page, snap, "panel");

    await control(page, "sandbox", "slow-motion-quarter");
    check((await g("g.settings.slowMotion")) === 0.25 && (await g("g.loop.timeScale")) === 0.25, "¼× slows the loop to a quarter");
    await control(page, "sandbox", "slow-motion-half");
    check((await g("g.loop.timeScale")) === 0.5, "½× to a half");
    await control(page, "sandbox", "slow-motion-full");
    check((await g("g.loop.timeScale")) === 1, "1× is full speed again");

    await page.click('[data-ui="sandbox"] [data-action="restart"]');
    await step(page, 0.1);
    check((await layer(page)) === "none", "Restart closes the panel");
    check((await g("g.sim.soldier(g.localId).armour")) === 100, "after the restart the player spawns armoured");
    await press(page, "Backquote");
    check((await layer(page)) === "panel", "` opens it too");
    await press(page, "Escape");
    check((await layer(page)) === "none" && (await get<boolean>(page, "__echo.game.controls.enabled")), "Esc closes it and hands the controls back");
  },

  /** Each debug view on its own, then all together: hitboxes, bullet rays, occlusion rows, frame stats. */
  async "ui-debug"(page, snap) {
    await stage(page, { time: "night" });
    await faceViper(page, true);
    await run(page, `(() => { const g = __echo.game; g.settings.godMode = true; g.applySettings(); })()`);
    const views: [string, string][] = [
      ["showHitboxes", "hitboxes"],
      ["showBulletRays", "rays"],
      ["showOcclusion", "occlusion"],
      ["showStats", "stats"],
    ];
    for (const [key, name] of views) {
      await run(page, `(() => { const s = __echo.game.settings; s.showHitboxes = s.showBulletRays = s.showOcclusion = s.showStats = false; s.${key} = true; })()`);
      await step(page, 0.15, { buttons: 1 });
      const d = await get<{ bodies: number; rays: number; rows: number; lights: number }>(page, "__echo.ext.ui.debug()");
      if (name === "hitboxes") check(d.bodies >= 2, `hitboxes drawn round ${d.bodies} bodies`);
      if (name === "rays") check(d.rays > 0, `${d.rays} bullet rays drawn`);
      if (name === "occlusion") check(d.rows >= 2 && d.lights >= 1, `occlusion rows: the eye and ${d.lights} shadowed lights`);
      if (name === "stats") check(await shown(page, ".debug-card"), "the frame stats card shows");
      await shot(page, snap, name);
    }
    await run(page, `(() => { const s = __echo.game.settings; s.showHitboxes = s.showBulletRays = s.showOcclusion = s.showStats = false; })()`);
    await step(page, 1 / 30);
    const off = await get<{ bodies: number; rays: number; rows: number }>(page, "__echo.ext.ui.debug()");
    check(off.bodies + off.rays + off.rows === 0 && !(await shown(page, ".debug-card")), "all views off: nothing drawn");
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
    await checkLayout(page, "pause", [".menu-column", ".controls-card"]);
    await shot(page, snap, "pause");
    await page.click('[data-ui="pause"] [data-action="settings"]');
    await step(page, 1 / 30);
    await checkLayout(page, "settings", ['[data-ui="settings"] .settings-panel']);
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
    await run(page, `__echo.setAim(12, 17.5)`);
    await step(page, 0.2);
    // The radar's lit area is the fog of war's line of sight: just inside each ray's reach is seen, just past it is not.
    const agree = await get<{ n: number; bad: number; same: boolean }>(
      page,
      `(() => { const r = __echo.ext.ui.radarSight(); const v = __echo.game.visibility; let n = 0, bad = 0; const N = r.reach.length;
        for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2, d = r.reach[i], c = Math.cos(a), s = Math.sin(a); if (d > 30 || d < 0.6) continue; n++;
          if (!v.canSee(r.x + c * (d - 0.3), r.y + s * (d - 0.3)) || v.canSee(r.x + c * (d + 0.3), r.y + s * (d + 0.3))) bad++; }
        return { n, bad, same: Math.hypot(r.x - v.eyeX, r.y - v.eyeY) < 1e-6 }; })()`,
    );
    check(agree.same && agree.n > 60 && agree.bad <= agree.n * 0.05, `the radar's sight edge is the fog of war's (${agree.n - agree.bad} of ${agree.n} rays agree)`);
    // Somewhere the player hears but cannot see (behind the spawn's north wall).
    const spot = await get<{ x: number; y: number } | null>(
      page,
      `(() => { const v = __echo.game.visibility; for (const [x, y] of [[8.5, 11.5], [6.5, 11.5], [12.5, 11.5], [24.5, 13.5], [14.5, 22.5]]) if (!v.canSee(x, y)) return { x, y }; return null; })()`,
    );
    check(spot !== null, "found a spot out of sight");
    if (!spot) return;
    const emit = (type: string, extra: string) => run(page, `__echo.game.sim.events.emit(${JSON.stringify(type)}, { x: ${spot.x}, y: ${spot.y}, ${extra} })`);
    const before = await get<{ pings: number; rings: number }>(page, "__echo.ext.ui.stats()");
    await emit("shot", `soldierId: 999, weapon: "carbine", z: 1.2, angle: 0, burst: 0, mag: 29`);
    await step(page, 0.12);
    await run(page, `__echo.game.sim.events.emit("step", { soldierId: 998, x: ${spot.x + 2.5}, y: ${spot.y + 0.5}, foot: 0, surface: "sand", speed: 4.6, loud: true })`);
    await step(page, 0.2);
    const mid = await get<{ pings: number; rings: number }>(page, "__echo.ext.ui.stats()");
    check(mid.pings === before.pings + 2 && mid.rings > before.rings, `a shot and a running step out of sight: 2 pings, ${mid.rings - before.rings} rings in the world`);
    await shot(page, snap, "rings");
    await clip(page, "radar", 0, 0, 240, 240);
    await emit("explode", `grenadeId: 998, ownerId: 999, z: 0.1, radius: 4.5`);
    await step(page, 0.1);
    const after = await get<{ pings: number; rings: number }>(page, "__echo.ext.ui.stats()");
    check(after.pings === mid.pings + 1, "an unseen blast pings too");
    const n = after.pings;
    await run(page, `__echo.game.sim.events.emit("shot", { soldierId: 999, weapon: "carbine", x: 6.5, y: 17.5, z: 1.2, angle: 0, burst: 0, mag: 29 })`);
    check((await get<{ pings: number }>(page, "__echo.ext.ui.stats()")).pings === n, "a shot in plain sight makes no ping");
    await run(page, `__echo.game.settings.soundPings = false`);
    await emit("explode", `grenadeId: 997, ownerId: 999, z: 0.1, radius: 4.5`);
    check((await get<{ pings: number }>(page, "__echo.ext.ui.stats()")).pings === n, "switched off: no pings");
    // Fog of war off: the world hides nothing, so the radar lights its whole disc.
    await run(page, `(() => { const g = __echo.game; g.settings.fogOfWar = false; g.applySettings(); })()`);
    await step(page, 0.1);
    await clip(page, "radar-no-fog", 0, 0, 240, 240);
  },
});
