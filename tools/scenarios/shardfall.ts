/** Shardfall (examples/shardfall): the hero pick, the arena, a hero's kit at work and the HUD, the shop. */
import { run, type Scenarios } from "./common";

/** An operator's command to the game's script; `args` are JS expressions (strings quoted). */
const op = (name: string, ...args: string[]) =>
  `__scrim.game.authority.dispatch({type:"script",op:"call",id:"shardfall",name:"cmd:${name}",args:[-1,${args.map((a) => `String(${a})`).join(",")}]})`;
/** The local player as hero `hero`, the pick over, the round live (`shard`: on, until the shard has fallen). */
const live = (hero: string, shard = false) => `(() => {
  const g=__scrim.game;${op("sf.hero", "g.localId", JSON.stringify(hero))};
  __scrim.debugStep(.3);${op("sf.go")};__scrim.debugStep(${shard ? 24 : 1.5});
})()`;
const at = (x: number, y: number, h: number) => `__scrim.camera({x:${x},y:${y},viewHeight:${h}});__scrim.debugStep(.05)`;

export const SHARDFALL_SCENARIOS: Scenarios = {
  "shardfall-kits": async (page, snap) => {
    await run(page, op("sf.abilities", "0") + `;__scrim.game.authority.dispatch({type:"setRules",rules:{botsAi:false}});__scrim.debugStep(1)`);
    await run(page, live("vex"));
    const only = process.env.SF_HEROES?.split(",") ?? ["vex", "ignis", "volta", "sable", "rook", "nyx", "mara", "thorne", "forge", "lumen"];
    for (const hero of only) {
      await run(page, `(() => { const g=__scrim.game;${op("sf.hero", "g.localId", JSON.stringify(hero))};__scrim.debugStep(.2); })()`);
      for (let slot = 0; slot < 4; slot++) {
        await run(page, `(() => { const g=__scrim.game;${op("sf.cast", "g.localId", String(slot))};__scrim.debugStep(1.5); })()`);
        await snap(`${hero}-${slot}`);
      }
    }
  },
  "shardfall-hud": async (page, snap) => {
    await run(page, op("sf.abilities", "0") + `;__scrim.debugStep(1)`);
    await snap("pick");
    await run(page, `(() => { const g=__scrim.game;${op("sf.hero", "g.localId", '"volta"')};__scrim.debugStep(.3);__scrim.ext.shardfall.shop(true);__scrim.debugStep(.1); })()`);
    await snap("shop");
    await run(page, `__scrim.ext.shardfall.shop(false);${op("sf.go")};__scrim.debugStep(2)`);
    for (const key of ["KeyQ", "KeyE"]) { await page.keyboard.press(key); await run(page, `__scrim.debugStep(.4)`); }
    await run(page, `__scrim.debugStep(1.2)`);
    await snap("bar");
  },
  // The demo (its own mode): the pick with "Start now", the panel, and an ability's tooltip under the pointer.
  "shardfall-demo": async (page, snap) => {
    await run(page, `(() => { const g=__scrim.game;${op("sf.hero", "g.localId", '"mara"')};__scrim.debugStep(.5); })()`);
    await snap("pick");
    await run(page, `document.querySelector(".sf-skip")?.click();__scrim.debugStep(1.5)`);
    const box = await page.evaluate(() => { const r = document.querySelector(".sf-tile:nth-child(2)")!.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.mouse.move(box.x, box.y);
    await run(page, `__scrim.debugStep(.1)`);
    await snap("panel");
  },
  "shardfall-look": async (page, snap) => {
    await run(page, `__scrim.debugStep(1)`);
    await snap("select");
    await run(page, live("ignis", true));
    await run(page, `document.getElementById("ui").style.visibility="hidden";__scrim.timeOfDay(16.5);` + at(36, 24, 60));
    await snap("meridian");
    await run(page, `document.getElementById("ui").style.visibility=""`);
    await run(page, `(() => { const g=__scrim.game,me=g.authority.state.soldiers.find(s=>s.id===g.localId);return me&&[me.x,me.y]; })()`);
    await run(page, at(36, 24, 22));
    await snap("shard");
  },
};
