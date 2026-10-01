/**
 * The radar's spotting, the radar under a flashbang, and an HE's deafness
 * (the user's three asks after P2), on Dust Yard:
 *
 * - `radar-spotting`: Viper 24 m down an open line from the player — in his
 *   line of sight, off his screen: the radar (far zoom) shows nothing (it
 *   used to); a bot teammate 8 m from Viper spots him: the blip; Viper slips
 *   behind the low-roofed wall's end out of the teammate's sight: a fading
 *   mark where he was last seen, gone after LAST_SEEN_FADE; Viper steps into
 *   the player's own view: the blip again.
 * - `radar-flash`: the player's whiteout washes the radar out with the
 *   world: a full flash (facing it, 3 m) — white, then fading through the
 *   afterimage of what the radar showed at the pop — and a partial one (at
 *   his back): partly washed. Stills of the page and close-ups of the radar.
 * - `radar-he`: an HE 2.5 m from the player (god mode): the `deafened`
 *   status and the audio's muffle and ringing (`__scrim.ext.audio.stats()`),
 *   logged at the blast and as they recover; a bot 3 m off deafened too.
 *
 * Every check logs `[radar] ok: …` and fails the run otherwise.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { FIRE, grenadeInHand, hold, postState, stepUntil, warmUp } from "./effects-kit";
import { frameAt, js, put, recruit, stage } from "./signature-kit";
import { clip } from "./ui-kit";

function check(ok: boolean, label: string): void {
  console.log(`[radar] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

interface Contacts {
  enemies: { x: number; y: number }[];
  ghosts: { x: number; y: number; fade: number }[];
  friends: number;
}

const contacts = async (page: Page): Promise<Contacts> => JSON.parse((await run(page, "JSON.stringify(__scrim.ext.ui.radarContacts())")) as string) as Contacts;

/** A still of the page and a close-up of the radar (its bloom included). */
async function radarShot(page: Page, snap: (n: string) => Promise<void>, label: string): Promise<void> {
  await frameAt(page, snap, label, null);
  const r = (await run(page, `(() => { const b = document.querySelector(".radar").getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`)) as number[];
  const pad = 26;
  await clip(page, label, Math.floor(r[0]! - pad), Math.floor(r[1]! - pad), Math.ceil(r[2]! + pad * 2), Math.ceil(r[3]! + pad * 2));
}

/** The radar's zoom, cycled with M until it is `zoom`. */
async function zoomTo(page: Page, zoom: string): Promise<void> {
  for (let i = 0; i < 3; i++) {
    if ((await run(page, "__scrim.ext.ui.radarZoom()")) === zoom) return;
    await page.keyboard.press("KeyM");
    await hold(page, 1 / 64);
  }
  fail(`the radar would not zoom to ${zoom}`);
}

/** Team 0's record of soldier `id` (sim/team-sight.ts), or null. */
const sighting = async (page: Page, id: number): Promise<{ seen: boolean; by: number; x: number; y: number } | null> =>
  JSON.parse((await run(page, `JSON.stringify(__scrim.game.sim.state.sightings.find((r) => r.team === 0 && r.id === ${id}) ?? null)`)) as string);

/** Throw a grenade of `kind` from where the player stands onto `at`, turn to face `face` while it flies; step to its pop. */
async function throwOnto(page: Page, kind: "flash" | "he", at: { x: number; y: number }, face: { x: number; y: number }): Promise<void> {
  const event = kind === "flash" ? "flash" : "explode";
  await run(page, `window.__pops = __scrim.ext.effects.stats().events.${event} || 0`);
  await grenadeInHand(page, kind);
  await run(page, `__scrim.setAim(${at.x}, ${at.y})`);
  await hold(page, 0.25, { buttons: FIRE });
  await hold(page, 0.05);
  await run(page, `__scrim.setAim(${face.x}, ${face.y})`);
  await stepUntil(page, `(fx().events.${event} || 0) > window.__pops`, 3);
}

export const RADAR_SCENARIOS: Scenarios = {
  async "radar-spotting"(page, snap) {
    const [me, viper] = await stage(page, { time: "noon", ai: false, keepBots: 1, god: true });
    // Row 19 of Dust Yard is open from wall to wall: 24 m of clear line between them.
    await put(page, me!, 20.5, 19.5, 0);
    await put(page, viper!, 44.5, 19.5, Math.PI);
    await run(page, `__scrim.setAim(24.5, 19.5)`);
    await zoomTo(page, "far");
    await hold(page, 0.3);
    await warmUp(page);
    const los = (await run(page, `__scrim.game.visibility.canSeeSoldier(44.5, 19.5)`)) as boolean;
    let c = await contacts(page);
    await radarShot(page, snap, "0-in-sight-off-screen");
    check(los, "Viper is in the player's line of sight (the fog of war's rule), 24 m off");
    check(c.enemies.length === 0 && c.ghosts.length === 0, `off the player's screen and nobody's else: the radar shows nothing (${js(c)})`);

    // A bot teammate 8 m from Viper spots him: the team sees him, so the radar does.
    const hawk = await recruit(page, 0, "Hawk");
    await put(page, hawk, 36.5, 19.5, 0);
    await hold(page, 0.2);
    c = await contacts(page);
    const spotted = await sighting(page, viper!);
    await radarShot(page, snap, "1-spotted-by-hawk");
    check(spotted?.seen === true && spotted.by === hawk, `team sight: Viper seen by Hawk (${js(spotted)})`);
    check(c.enemies.length === 1 && Math.abs(c.enemies[0]!.x - 44.5) < 0.01, `the radar shows Viper where he stands (${js(c.enemies)})`);

    // Viper slips south behind the wall at x 42 (y 24–26): lost; a mark where Hawk last saw him, fading.
    await put(page, viper!, 43.5, 25.5, Math.PI);
    await hold(page, 0.2);
    const lost = await sighting(page, viper!);
    c = await contacts(page);
    await radarShot(page, snap, "2-lost-mark");
    check(lost?.seen === false, `behind the wall, the team no longer sees him (${js(lost)})`);
    check(c.enemies.length === 0 && c.ghosts.length === 1 && Math.abs(c.ghosts[0]!.x - 44.5) < 0.01 && c.ghosts[0]!.fade > 0.9, `a mark where he was last seen, fresh (${js(c.ghosts)})`);
    await hold(page, 1.6);
    c = await contacts(page);
    await radarShot(page, snap, "3-mark-fading");
    check(c.ghosts.length === 1 && c.ghosts[0]!.fade < 0.5 && c.ghosts[0]!.fade > 0.2, `the mark fades (${js(c.ghosts)})`);
    await hold(page, 1.4);
    c = await contacts(page);
    await radarShot(page, snap, "4-mark-gone");
    check(c.enemies.length === 0 && c.ghosts.length === 0, `3 s on, nothing (${js(c)})`);

    // Into the player's own view: seen, the blip again.
    await put(page, viper!, 27.5, 19.5, Math.PI);
    await hold(page, 0.2);
    c = await contacts(page);
    await radarShot(page, snap, "5-seen-by-me");
    check(c.enemies.length === 1, `seen by the player himself: the blip (${js(c.enemies)})`);
  },

  async "radar-flash"(page, snap) {
    const [me] = await stage(page, { time: "noon", ai: false, keepBots: 0, god: true });
    const hawk = await recruit(page, 0, "Hawk");
    // The courtyard: open sky, a teammate close by, the radar busy with the sight fan and the plan.
    const at = { x: 23.5, y: 13.5 };
    await put(page, me!, at.x, at.y, 0);
    await put(page, hawk, at.x - 2, at.y + 2.5, 0);
    await hold(page, 0.4);
    await warmUp(page);
    // After the pop: [seconds, still, walking?] — the player walks south as it fades, so the afterimage (the radar at
    // the pop) stands apart from the live radar, which moves with him.
    const WALK = { moveX: 0, moveY: 1, buttons: 0 };
    const FULL = [
      [1.0, "2-held", false],
      [1.95, "3-held-late", false],
      [0.4, "4-fading", true],
      [0.55, "5-fading-more", true],
      [0.45, "6-late", true],
      [1.2, "7-clear", false],
    ] as const;
    const PARTIAL = [
      [0.3, "2-held", false],
      [0.4, "3-fading", true],
      [0.3, "4-late", true],
      [0.8, "5-clear", false],
    ] as const;
    for (const [label, flash, face, want, steps] of [
      ["full", { x: at.x + 3, y: at.y }, { x: at.x + 3, y: at.y }, [0.97, 1], FULL],
      ["partial", { x: at.x + 3, y: at.y }, { x: at.x - 5, y: at.y }, [0.3, 0.5], PARTIAL],
    ] as const) {
      await put(page, me!, at.x, at.y, 0);
      await hold(page, 3.5);
      await radarShot(page, snap, `${label}-0-before`);
      await throwOnto(page, "flash", flash, face);
      await hold(page, 0.05);
      const pop = await postState(page);
      const glare = JSON.parse((await run(page, "JSON.stringify(__scrim.ext.ui.radarGlare())")) as string) as { afterimage: boolean; glare: number };
      console.log(`[radar] ${label} at the pop: whiteout ${pop.whiteout?.toFixed(3)}, radar ${js(glare)}`);
      await radarShot(page, snap, `${label}-1-pop`);
      check(pop.whiteout! >= want[0] && pop.whiteout! <= want[1], `${label}: whiteout ${pop.whiteout?.toFixed(2)} in [${want[0]}, ${want[1]}]`);
      check(Math.abs(glare.glare - pop.whiteout!) < 0.01 && glare.afterimage, `${label}: the radar washes out with it (${glare.glare}), the afterimage captured`);
      for (const [t, name, walk] of steps) {
        await hold(page, t, walk ? WALK : null);
        const now = await postState(page);
        const g = JSON.parse((await run(page, "JSON.stringify(__scrim.ext.ui.radarGlare())")) as string) as { afterimage: boolean; glare: number };
        console.log(`[radar] ${label} ${name}: whiteout ${(now.whiteout ?? 0).toFixed(3)}, radar ${js(g)}`);
        await radarShot(page, snap, `${label}-${name}`);
        check(Math.abs(g.glare - (now.whiteout ?? 0)) < 0.01, `${label} ${name}: the radar follows the whiteout`);
      }
    }
  },

  async "radar-he"(page, snap) {
    const [me] = await stage(page, { time: "noon", ai: false, keepBots: 0, god: true });
    const kite = await recruit(page, 1, "Kite");
    const at = { x: 23.5, y: 13.5 };
    await put(page, me!, at.x, at.y, 0);
    await put(page, kite, at.x + 5.5, at.y, Math.PI);
    await run(page, `__scrim.game.sim.soldier(${kite}).hp = 1e5`);
    const state = await run(page, "__scrim.ext.audio.unlock()");
    await hold(page, 0.4);
    await warmUp(page);
    const audio = async (label: string) => {
      const a = JSON.parse(
        (await run(
          page,
          `JSON.stringify((() => { const s = __scrim.ext.audio.stats(); const g = __scrim.game.sim; const deaf = (id) => +(g.soldier(id).status.find((i) => i.id === "deafened")?.amount ?? 0).toFixed(3);
            return { state: s.state, muffle: +s.muffle.toFixed(3), ringing: s.ringing, tinnitus: s.played.tinnitus || 0, explode: s.played.explode || 0, meDeaf: deaf(${me}), kiteDeaf: deaf(${kite}) }; })())`,
        )) as string,
      ) as { state: string; muffle: number; ringing: boolean; tinnitus: number; explode: number; meDeaf: number; kiteDeaf: number };
      console.log(`[radar] HE ${label}: ${js(a)}`);
      return a;
    };
    console.log(`[radar] audio context: ${js(state)}`);
    await audio("before");
    // The HE lands 2.5 m east of the player, 3 m short of Kite.
    await throwOnto(page, "he", { x: at.x + 2.5, y: at.y }, { x: at.x + 2.5, y: at.y });
    await hold(page, 0.1);
    const blast = await audio("at the blast");
    await frameAt(page, snap, "he-0-blast", null);
    check(blast.meDeaf > 0.9 && blast.kiteDeaf > 0.8, `both deafened close to the blast (${blast.meDeaf}, ${blast.kiteDeaf})`);
    if (blast.state === "running") {
      check(blast.ringing && blast.muffle > 0.9 && blast.tinnitus >= 1, `the audio muffles and rings (muffle ${blast.muffle}, ringing ${blast.ringing}, tinnitus cues ${blast.tinnitus})`);
    } else {
      console.log(`[radar] the audio context is ${blast.state}: no sound checks`);
    }
    await hold(page, 2);
    const mid = await audio("2 s on");
    await hold(page, 2.5);
    const late = await audio("4.5 s on");
    check(mid.meDeaf < blast.meDeaf && late.meDeaf === 0, `it recovers: ${blast.meDeaf} → ${mid.meDeaf} → ${late.meDeaf}`);
    if (late.state === "running") check(!late.ringing && late.muffle === 0, `the muffle lifts and the ringing ends (muffle ${late.muffle}, ringing ${late.ringing})`);
  },
};
