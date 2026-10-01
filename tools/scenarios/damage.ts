/**
 * The damage model's scenarios (foundation P2; the flashbang rework,
 * docs/ROADMAP.md), on Dust Yard:
 *
 * - `flash-light`: the local player's whiteout from a flashbang 3 m off —
 *   facing it, side-on, with it at his back — in the open courtyard, then the
 *   same at his back and side-on under the arcade's roof: stills at the pop
 *   and as it fades, and the whiteout, blindness and deafness logged (and
 *   checked against the targets: facing a full whiteout, side-on ~70 %, away
 *   ~40 %; indoors stronger).
 * - `flash-hud`: what the HUD pins to the world fades with the whiteout —
 *   Viper's name tag and the damage numbers over him, clear before the pop,
 *   at 60 % through a flash at the player's back, gone facing one — while
 *   the HUD's own panels stay.
 * - `hit-zones`: a round through the 5 m dummy's centre (a solid hit: the
 *   heavier amber marker and an amber number, ×1.25) and one grazing its
 *   edge (the plain marker, ×0.75), close up on the firing range.
 * - `flash-bots`: two bots 3 m from a flash in the courtyard, one facing it
 *   (blinded past the limit: the arm over the eyes, turning away, backing
 *   off) and one with it at its back (a partial whiteout: no panic), the
 *   player far off; then a bot with it at its back under the arcade's roof
 *   (it panics).
 *
 * The player throws the flash himself (the throw lands on the cursor) and
 * turns as it flies; the frames are the same every run.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { FIRE, grenadeInHand, hold, postState, stepUntil, warmUp } from "./effects-kit";
import { frameAt, js, put, recruit, stage } from "./signature-kit";

interface Spot {
  readonly x: number;
  readonly y: number;
}

/** The courtyard (open sky, walls far) and the arcade (a roof over it, walls close). */
const OPEN = { flash: { x: 26.5, y: 13.5 }, me: { x: 23.5, y: 13.5 } } as const;
const ROOF = { flash: { x: 28.5, y: 6.5 }, me: { x: 25.5, y: 6.5 } } as const;

function check(ok: boolean, label: string): void {
  console.log(`[damage] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

/** The local player's flash state now: blindness, deafness, daze, and the post chain's whiteout. */
async function mine(page: Page): Promise<{ blind: number; deaf: number; dazed: number; whiteout: number }> {
  const s = JSON.parse(
    (await run(
      page,
      `JSON.stringify((() => { const s = __scrim.game.sim.soldier(__scrim.game.localId); const a = (id) => s.status.find((i) => i.id === id)?.amount ?? 0;
        return { blind: a("blinded"), deaf: a("deafened"), dazed: a("dazed") }; })())`,
    )) as string,
  ) as { blind: number; deaf: number; dazed: number };
  return { ...s, whiteout: (await postState(page)).whiteout ?? 0 };
}

/** Throw a flashbang from where the player stands onto `at`, then turn to face `face` while it flies; step to the pop. */
async function flashOn(page: Page, at: Spot, face: Spot): Promise<void> {
  await grenadeInHand(page, "flash");
  await run(page, `__scrim.setAim(${at.x}, ${at.y})`);
  await hold(page, 0.25, { buttons: FIRE });
  await hold(page, 0.05);
  await run(page, `__scrim.setAim(${face.x}, ${face.y})`);
  await stepUntil(page, "(fx().events.flash || 0) > window.__flashes", 3);
  await run(page, "window.__flashes = __scrim.ext.effects.stats().events.flash || 0");
}

/** One case of `flash-light`: the pop, and the whiteout as it fades. */
async function whiteoutCase(page: Page, snap: (n: string) => Promise<void>, label: string, where: { readonly flash: Spot; readonly me: Spot }, face: Spot, want: [number, number]): Promise<number> {
  await stage(page, { time: "noon", ai: false, keepBots: 0, god: true });
  const me = (await run(page, "__scrim.game.localId")) as number;
  await put(page, me, where.me.x, where.me.y, 0);
  await hold(page, 0.4);
  await flashOn(page, where.flash, face);
  await hold(page, 0.05);
  const pop = await mine(page);
  console.log(`[damage] ${label}: at the pop ${js(pop)}`);
  await frameAt(page, snap, `${label}-0-pop`, null);
  for (const [t, name] of [
    [1.0, "1-1s"],
    [1.5, "2-2.5s"],
    [1.5, "3-4s"],
  ] as const) {
    await hold(page, t);
    console.log(`[damage] ${label} ${name}: ${js(await mine(page))}`);
    await frameAt(page, snap, `${label}-${name}`, null);
  }
  check(pop.whiteout >= want[0] && pop.whiteout <= want[1], `${label}: whiteout ${pop.whiteout.toFixed(2)} in [${want[0]}, ${want[1]}]`);
  check(Math.abs(pop.whiteout - pop.blind) < 1e-6, `${label}: the whiteout is the blindness (no floor under a partial flash)`);
  check(pop.deaf > 0.9, `${label}: deafened ${pop.deaf.toFixed(2)} by the bang 3 m off, whichever way he faced`);
  return pop.whiteout;
}

export const DAMAGE_SCENARIOS: Scenarios = {
  async "flash-light"(page, snap) {
    await run(page, "window.__flashes = 0");
    await warmUp(page);
    const { me, flash } = OPEN;
    const facing = await whiteoutCase(page, snap, "open-facing", OPEN, flash, [0.97, 1]);
    const side = await whiteoutCase(page, snap, "open-side", OPEN, { x: me.x, y: me.y - 5 }, [0.55, 0.8]);
    const away = await whiteoutCase(page, snap, "open-away", OPEN, { x: me.x - 5, y: me.y }, [0.3, 0.5]);
    const r = ROOF.me;
    const roofAway = await whiteoutCase(page, snap, "roof-away", ROOF, { x: r.x - 5, y: r.y }, [0.7, 1]);
    const roofSide = await whiteoutCase(page, snap, "roof-side", ROOF, { x: r.x, y: r.y + 5 }, [0.8, 1]);
    check(facing > side && side > away, "facing > side-on > away");
    check(roofAway > away + 0.25 && roofSide > side, "under the roof, stronger at every angle");
  },

  async "flash-hud"(page, snap) {
    await run(page, "window.__flashes = 0");
    for (const [label, flash] of [
      ["away", { x: 26.5, y: 13.5 }],
      ["facing", { x: 20.5, y: 12.5 }],
    ] as const) {
      const [me, viper] = await stage(page, { time: "noon", ai: false, keepBots: 1, god: true });
      await put(page, me!, 23.5, 13.5, Math.PI);
      await put(page, viper!, 18.5, 13.5, 0);
      await run(page, `__scrim.game.sim.soldier(${viper}).hp = 1e5`);
      await hold(page, 0.3);
      await warmUp(page);
      // The flash: thrown east (at his back once he turns) or just short of Viper (in his face), then Viper shot at.
      await grenadeInHand(page, "flash");
      await run(page, `__scrim.setAim(${flash.x}, ${flash.y})`);
      await hold(page, 0.25, { buttons: FIRE });
      await hold(page, 0.05);
      await run(page, `(() => { const s = __scrim.game.sim.soldier(${me}); __scrim.stow("carbine", { mag: 30, reserve: 90 }, ${me}); __scrim.pick("carbine", ${me}); s.drawTimer = 0; s.grenadeHold = 0; __scrim.setAim(18.5, 13.5); })()`);
      await hold(page, 0.6, { buttons: FIRE });
      await hold(page, 0.35);
      await frameAt(page, snap, `hud-${label}-0-before`, null);
      await stepUntil(page, "(fx().events.flash || 0) > window.__flashes", 2);
      await run(page, "window.__flashes = __scrim.ext.effects.stats().events.flash || 0");
      await hold(page, 0.05);
      const tag = (await run(page, `(() => { const t = document.querySelector('.nametag[data-id="${viper}"]'); return t ? Number(getComputedStyle(t).opacity) : 0; })()`)) as number;
      const numbers = (await run(page, `[...document.querySelectorAll(".dmg")].map((n) => Number(n.style.opacity || 1)).filter((o) => o > 0)`)) as number[];
      const state = await mine(page);
      console.log(`[damage] hud ${label}: whiteout ${state.whiteout.toFixed(2)}, Viper's tag ${tag.toFixed(2)}, numbers ${js(numbers.map((o) => +o.toFixed(2)))}`);
      await frameAt(page, snap, `hud-${label}-1-pop`, null);
      check(Math.abs(tag - (1 - state.whiteout)) < 0.06, `${label}: the tag shows ${tag.toFixed(2)} through a ${state.whiteout.toFixed(2)} whiteout`);
      check(numbers.every((o) => o <= 1 - state.whiteout + 0.02), `${label}: the damage numbers fade with it`);
    }
  },

  async "hit-zones"(page, snap) {
    const [me] = await stage(page, { time: "noon", ai: false, keepBots: 0, god: true });
    const dummy = { x: 9.5, y: 37.5 };
    await put(page, me!, 4.5, 37.5, 0);
    await hold(page, 0.3);
    await warmUp(page);
    const view: [number, number, number] = [7.2, 37.2, 7];
    for (const [label, dy, want] of [
      ["graze", 0.26, "graze"],
      ["centre", 0, "centre"],
    ] as const) {
      await run(page, `(() => { window.__hits = []; __scrim.game.sim.events.on("hit", (e) => window.__hits.push(e)); __scrim.setAim(${dummy.x}, ${dummy.y + dy}); })()`);
      await hold(page, 0.3);
      await hold(page, 1 / 64, { buttons: FIRE });
      await hold(page, 0.06);
      // The still first: the marker is a CSS animation on the page's own clock.
      await frameAt(page, snap, `zone-${label}`, view);
      const hit = JSON.parse((await run(page, "JSON.stringify(window.__hits[0] || null)")) as string) as { zone?: string; damage: number } | null;
      const solid = (await run(page, `document.querySelector(".hitmarker")?.classList.contains("is-solid") ?? false`)) as boolean;
      const number = (await run(page, `(() => { const n = [...document.querySelectorAll(".dmg")].find((d) => d.style.opacity !== "0"); return n ? { text: n.textContent, solid: n.classList.contains("is-solid") } : null; })()`)) as { text: string; solid: boolean } | null;
      console.log(`[damage] ${label}: hit ${js(hit)}, marker solid ${solid}, number ${js(number)}`);
      check(hit?.zone === want, `${label}: the round struck the ${hit?.zone} zone`);
      check(solid === (want === "centre") && number?.solid === (want === "centre"), `${label}: the marker and the number ${want === "centre" ? "show" : "do not show"} a solid hit`);
      await hold(page, 1.4);
    }
  },

  async "flash-bots"(page, snap) {
    const [me, viper] = await stage(page, { time: "noon", ai: true, keepBots: 1, god: true, fog: false });
    const kestrel = await recruit(page, 1, "Kestrel");
    // Open sand in the courtyard, nothing between the flash and either bot (the square's palm would shield Viper).
    const f = { x: 24.5, y: 13.5 };
    // Viper faces the flash 3 m west of him; Kestrel stands 3 m west of it with his back to it.
    await put(page, viper!, f.x + 3, f.y, Math.PI);
    await put(page, kestrel, f.x - 3, f.y, Math.PI);
    await put(page, me!, f.x, f.y + 4, -Math.PI / 2);
    await run(page, `(() => { const g = __scrim.game; g.puppets.set(${viper}, { aimAngle: Math.PI }); g.puppets.set(${kestrel}, { aimAngle: Math.PI }); window.__flashes = 0; })()`);
    await hold(page, 0.3);
    await warmUp(page);
    await grenadeInHand(page, "flash");
    await run(page, `__scrim.setAim(${f.x}, ${f.y})`);
    await hold(page, 0.25, { buttons: FIRE });
    await hold(page, 0.05);
    // The player walks off the stage (far west, facing away): the bots are what we watch.
    await run(page, `(() => { __scrim.teleport(4.5, 17.5); __scrim.setAim(0.5, 17.5); })()`);
    await stepUntil(page, "(fx().events.flash || 0) >= 1", 3);
    await run(page, `(() => { const g = __scrim.game; g.puppets.delete(${viper}); g.puppets.delete(${kestrel}); })()`);
    const state = async (label: string): Promise<{ n: string; mode: string; blind: number; deaf: number }[]> => {
      const r = JSON.parse(
        (await run(
          page,
          `JSON.stringify(${js([viper, kestrel])}.map((id) => { const s = __scrim.game.sim.soldier(id); const a = (k) => +(s.status.find((i) => i.id === k)?.amount ?? 0).toFixed(2);
            return { n: s.name, mode: s.bot.mode, blind: a("blinded"), deaf: a("deafened"), x: +s.x.toFixed(2), aim: +s.aim.toFixed(2) }; }))`,
        )) as string,
      ) as { n: string; mode: string; blind: number; deaf: number }[];
      console.log(`[damage] bots ${label}: ${js(r)}`);
      return r;
    };
    const view: [number, number, number] = [f.x, f.y, 10];
    await hold(page, 0.1);
    const [v0, k0] = await state("pop");
    await frameAt(page, snap, "bots-0-pop", view);
    for (const [t, label] of [
      [0.4, "1-covering"],
      [0.8, "2-backing-off"],
      [1.2, "3-fading"],
      [2.0, "4-recovered"],
    ] as const) {
      await hold(page, t);
      await state(label);
      await frameAt(page, snap, `bots-${label}`, view);
    }
    check(v0!.blind > 0.9 && v0!.mode === "blind", `Viper, facing it: blinded ${v0!.blind} and panicking (${v0!.mode})`);
    check(k0!.blind > 0.3 && k0!.blind < 0.5 && k0!.mode !== "blind", `Kestrel, with it at his back in the open: partly blinded ${k0!.blind}, no panic (${k0!.mode})`);
    check(k0!.deaf > 0.9 && v0!.deaf > 0.9, "both deafened by the bang, whichever way they faced");
    // Under the arcade's roof, the same flash at a bot's back blinds it past the limit.
    await put(page, kestrel, ROOF.me.x, ROOF.me.y, Math.PI);
    await put(page, me!, ROOF.flash.x + 4, ROOF.flash.y, Math.PI);
    await run(page, `__scrim.game.puppets.set(${kestrel}, { aimAngle: Math.PI })`);
    await hold(page, 3);
    await grenadeInHand(page, "flash");
    await run(page, `__scrim.setAim(${ROOF.flash.x}, ${ROOF.flash.y})`);
    await hold(page, 0.25, { buttons: FIRE });
    await hold(page, 0.05);
    await run(page, `(() => { __scrim.teleport(4.5, 17.5); __scrim.setAim(0.5, 17.5); })()`);
    await stepUntil(page, "(fx().events.flash || 0) >= 2", 3);
    await run(page, `__scrim.game.puppets.delete(${kestrel})`);
    await hold(page, 0.3);
    const [, k1] = await state("under the roof");
    await frameAt(page, snap, "bots-5-roof", [ROOF.me.x + 1, ROOF.me.y + 1, 10]);
    check(k1!.blind > 0.5 && k1!.mode === "blind", `Kestrel, with it at his back under the roof: blinded ${k1!.blind} past the limit (${k1!.mode})`);
  },
};
