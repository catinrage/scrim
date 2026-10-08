/**
 * The owner's item asks of 2026-10-08 (tools/shot.ts; stills `<part>-…`, each with what the sim says of it):
 *
 *   items-torch   Dust Yard at night, the moon low: a raider with the flashlight and one with the high-power torch side
 *                 by side, both lights on down the courtyard (`torch-beams`); the torch on a shoulder close up, lit
 *                 (`torch-shoulder`)
 *   items-cuffs   the sandbox by day: the player tases Viper, the Give panel's cuffs come into its hands, and Fire held
 *                 over him puts them on (`cuffs-cuffing`, the HUD shown: the dial), then he kneels cuffed (`cuffs-done`)
 *   items-baton   the baton in hand (`baton-hand`), a quick blow and the heavy one (`baton-swing`, `baton-heavy`); the
 *                 baton and the torch lying on the paving by day (`floor`)
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { hold, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { frameAt, js, put, stage } from "./signature-kit";

type Snap = (n: string) => Promise<void>;

const FIRE = 1;
const ALT = 2;

function check(ok: boolean, label: string): void {
  console.log(`[items] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

/** Give soldier `id` item `item` (the Give panel's action). */
const give = (page: Page, id: number, item: string): Promise<unknown> => run(page, `__scrim.game.sim.give(${id}, ${js(item)})`);

/** What soldier `id` holds, carries and suffers. */
const facts = (page: Page, id: number) =>
  get<{ hand: string | null; items: string[]; statuses: string[]; flashlight: boolean; lit: boolean; crouch: number; busy: string | null }>(
    page,
    `(() => { const s = __scrim.game.sim.soldier(${id}); const h = s.items.find((i) => i.uid === s.hand); return { hand: h ? h.def : null, items: s.items.map((i) => i.def), statuses: s.status.map((x) => x.id), flashlight: s.flashlight, lit: s.lit, crouch: s.crouch, busy: s.busy ? s.busy.what : null }; })()`,
  );

/** Two lamps side by side down the courtyard's open rows at night: the flashlight north, the torch south. */
async function torch(page: Page, snap: Snap): Promise<void> {
  const [me, other] = (await stage(page, { time: "night", keepBots: 1, ai: false, god: true })) as [number, number];
  await run(page, `(() => { const g = __scrim.game; g.settings.moonlight = 0.15; g.applySettings(); })()`);
  await hud(page, false);
  await put(page, other!, 21.5, 17.2, 0);
  await put(page, me, 21.5, 21.6, 0);
  await give(page, me, "power-torch");
  await run(page, `(() => { const g = __scrim.game; for (const id of ${js([me, other])}) { const s = g.sim.soldier(id); s.flashlight = true; s.spawnGuard = 0; } g.puppets.set(${other}, { aimAngle: 0 }); __scrim.setAim(48, 21.6); })()`);
  await hold(page, 0.5);
  await warmUp(page);
  const [a, b] = [await facts(page, other!), await facts(page, me)];
  console.log(`[items] the flashlight: ${js(a)}; the torch: ${js(b)}`);
  check(a.flashlight && a.items.includes("flashlight"), "the north raider's flashlight is on");
  check(b.flashlight && b.items.includes("power-torch") && !b.items.includes("flashlight"), "the south raider wears the torch in the flashlight's place, lit");
  await frameAt(page, snap, "torch-beams", [32.8, 19.4, 13]);
  if (process.env.ITEMS_DARK) {
    // (Each lamp alone, to judge its beam's shape.)
    for (const [label, on] of [["torch-only", me], ["flash-only", other!]] as const) {
      await run(page, `(() => { const g = __scrim.game; for (const id of ${js([me, other])}) g.sim.soldier(id).flashlight = id === ${on}; })()`);
      await hold(page, 0.1);
      await frameAt(page, snap, label, [32.8, 19.4, 13]);
    }
    await run(page, `(() => { const g = __scrim.game; for (const id of ${js([me, other])}) g.sim.soldier(id).flashlight = true; })()`);
    await hold(page, 0.1);
  }
  await frameAt(page, snap, "torch-shoulder", [21.65, 21.45, 1.6]);
}

/** The sandbox by day: Viper tased, the cuffs given, held, put on him. */
async function cuffs(page: Page, snap: Snap): Promise<void> {
  const [me, viper] = (await stage(page, { time: "noon", keepBots: 1, ai: false, god: false })) as [number, number];
  await put(page, viper!, 24.5, 19.5, Math.PI);
  await put(page, me, 21.5, 19.5, 0, "taser");
  await run(page, `(() => { const g = __scrim.game; for (const id of ${js([me, viper])}) g.sim.soldier(id).spawnGuard = 0; g.puppets.set(${viper}, { aimAngle: ${Math.PI} }); __scrim.setAim(30, 19.5); })()`);
  await hold(page, 0.6);
  const events = await run(page, `(() => { window.__items = []; for (const t of ["shot", "launch", "hit", "status", "stun"]) __scrim.game.sim.events.on(t, (e) => window.__items.push(t)); return 1; })()`);
  await hold(page, 3 / 64, { buttons: FIRE });
  await hold(page, 0.4, { buttons: 0 });
  console.log(`[items] taser: ${events} ${js(await get<string[]>(page, "window.__items"))} ${js(await facts(page, me))}`);
  check((await facts(page, viper!)).statuses.includes("stunned"), "the taser's probes stunned Viper");
  await give(page, me, "cuffs");
  await run(page, `__scrim.teleport(23.4, 19.5)`);
  await hold(page, 0.1);
  const held = await facts(page, me);
  console.log(`[items] given the cuffs: ${js(held)}`);
  check(held.hand === "cuffs", "the Give panel's cuffs are in the player's hands");
  await hold(page, 1.1, { buttons: FIRE });
  check((await facts(page, me)).busy === "restrain", "Fire held over him: the cuffs going on");
  await frameAt(page, snap, "cuffs-cuffing", [23.9, 19.5, 3.2]);
  await hold(page, 1.2, { buttons: FIRE });
  await hold(page, 1.5, { buttons: 0 });
  const caught = await facts(page, viper!);
  console.log(`[items] Viper: ${js(caught)}`);
  check(caught.statuses.includes("cuffed") && caught.crouch > 0.95, "Viper kneels in cuffs");
  await hud(page, false);
  await frameAt(page, snap, "cuffs-done", [23.9, 19.5, 2.6]);
  await hud(page, true);
}

/** The baton: in hand, a quick blow and the heavy one on a foe; then on the paving with the torch, by day. */
async function baton(page: Page, snap: Snap): Promise<void> {
  const [me, foe] = (await stage(page, { time: "noon", keepBots: 1, ai: false, god: true })) as [number, number];
  await hud(page, false);
  await put(page, foe!, 23.6, 19.5, Math.PI, "knife");
  await put(page, me, 22.5, 19.5, 0, "baton");
  await run(page, `(() => { const g = __scrim.game; for (const id of ${js([me, foe])}) g.sim.soldier(id).spawnGuard = 0; g.puppets.set(${foe}, { aimAngle: ${Math.PI} }); __scrim.setAim(30, 19.5); })()`);
  await hold(page, 0.3);
  await warmUp(page);
  check((await facts(page, me)).hand === "baton", "the baton in hand");
  await frameAt(page, snap, "baton-hand", [22.7, 19.5, 2.2]);
  await hold(page, 1 / 64, { buttons: FIRE });
  await hold(page, 0.09, { buttons: 0 });
  await frameAt(page, snap, "baton-swing", [23, 19.5, 2.6]);
  await hold(page, 0.6, { buttons: 0 });
  // The heavy blow: the baton raised over the head in its wind-up.
  await hold(page, 1 / 64, { buttons: ALT });
  await hold(page, 0.14, { buttons: 0 });
  await frameAt(page, snap, "baton-heavy", [23, 19.5, 2.6]);
  if (process.env.ITEMS_CLOSE) await frameAt(page, snap, "baton-heavy-close", [22.4, 19.85, 1.0]);
  await hold(page, 0.4, { buttons: 0 });
  const dazed = await facts(page, foe!);
  console.log(`[items] the foe after the heavy blow: ${js(dazed)}`);
  // On the paving: the baton and the torch let go of, side by side.
  await run(page, `__scrim.game.sim.removeSoldier(${foe})`);
  await give(page, me, "power-torch");
  await hold(page, 0.1);
  await hold(page, 1 / 64, { dropGear: 3 });
  await hold(page, 0.4, { buttons: 0 });
  await hold(page, 1 / 64, { buttons: 1 << 10 });
  await hold(page, 0.8, { buttons: 0 });
  const lying = await get<string[]>(page, `(() => { const g = __scrim.game; const out = []; for (const id of g.sim.world.near(22.5, 19.5, 4, 0x7fffffff, [])) { const e = g.sim.world.get(id); if (e && e.item) out.push(e.item.def); } return out; })()`);
  console.log(`[items] lying: ${js(lying)}`);
  check(lying.includes("baton") && lying.includes("power-torch"), "the baton and the torch lie on the paving");
  await run(page, `__scrim.teleport(20.5, 21.5)`);
  await hold(page, 0.2);
  await frameAt(page, snap, "floor", [24.3, 19.5, 1.7]);
}

export const ITEMS_BATON_SCENARIOS: Scenarios = {
  "items-torch": torch,
  "items-cuffs": cuffs,
  "items-baton": baton,
};
