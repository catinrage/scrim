/**
 * Capture the Flag (sim/ctf/, client/renderers/flag.ts, ui/ctf-hud.ts), stills on Dust Yard, each with the checks a
 * still cannot make by eye (what the HUD says against the sim, the marks that are there). Nothing is drawn round a
 * flag: no ring, no wave — its marker says where it is.
 *
 *   stand:    the raiders' flag on its stand at the north end of their spawn room, the player beside it for scale
 *   carried:  the player with the task force's flag on its back, running: the cloth streaming, the carrier's line
 *   side:     the same, the camera well off to one side of him: the staff and the cloth seen aslant
 *   empty:    the task force's stand once its flag is taken: the plinth and its team's band alone
 *   dropped:  the flag lying where its carrier fell, its marker counting the seconds before it goes home
 *   hud:      the whole HUD with both flags away — ours on an enemy's back, theirs down with its clock
 *   capture:  the player on its own base with their flag: the capture's headline, the captures on the bar
 *   setup:    the main menu's games, Capture the Flag's setup
 *
 * The world is staged by hand where it must be (who carries a flag, where one lies). CTF_SHOTS=stand,carried: only
 * those. Every check logs `[ctf] ok: …` and fails the run otherwise.
 */
import type { Page } from "playwright-core";
import { BASE_VIEW_HEIGHT, CAMERA_HEIGHT } from "../../src/client/camera";
import { asDesktop, fail, reopen, run, warmUp, type Scenarios } from "./common";
import { hold, js } from "./effects-kit";
import { stage } from "./signature-kit";
import { settle } from "./ui-kit";

function check(ok: boolean, label: string): void {
  console.log(`[ctf] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

/** The stands (src/maps/dust-yard.ts CTF_BASES): the raiders' in the west room, the task force's in the east. */
const WEST = { x: 4.5, y: 11.5 } as const;
const EAST = { x: 59.5, y: 11.5 } as const;

/** The page's helpers: the match, a flag by team, the local soldier, a bot of a team, a flag laid down by hand. */
const PRELUDE = `
  const g = __scrim.game; const sim = g.sim; const st = () => sim.state.mode.state;
  const flag = (team) => sim.state.entities.find((e) => e.kind === "flag" && e.team === team);
  const me = () => sim.soldier(g.localId);
  const botOf = (team) => sim.state.soldiers.find((s) => s.isBot && s.team === team);
  const lay = (team, x, y, left) => { const f = flag(team); const c = sim.state.soldiers.find((s) => s.id === f.carrier);
    if (c) c.status = c.status.filter((i) => i.id !== "flag-carrier");
    Object.assign(f, { state: "dropped", carrier: -1, x, y, angle: 0.6, since: sim.state.time - (20 - left), until: sim.state.time + left, by: -1 }); };
`;
const page$ = (page: Page, body: string): Promise<unknown> => run(page, `(() => { ${PRELUDE} ${body} })()`);

interface View {
  cards: { whose: string; word: string; state: string }[];
  carry: string;
  news: string;
  caption: string;
  tiles: string[];
  clock: string;
  marks: { kind: string; label: string }[];
  chips: string[];
}
const view = (page: Page) =>
  get<View>(
    page,
    `(() => { const q = (s) => document.querySelector(s); const t = (s) => (q(s)?.textContent ?? "").trim(); const up = (s) => { const n = q(s); return !!n && !n.hidden; };
      return { cards: [...document.querySelectorAll(".ctf-flag")].map((n) => ({ whose: n.querySelector(".ctf-flag-whose").textContent, word: n.querySelector(".ctf-flag-word").textContent, state: n.dataset.state })),
        carry: up('[data-ui="ctf-carry"]') ? t('[data-ui="ctf-carry"]') : "", news: up('[data-ui="ctf-news"]') ? t('[data-ui="ctf-news"]') : "",
        caption: t(".mode-caption"), tiles: [...document.querySelectorAll(".mode-scores .mode-tile")].map((n) => n.textContent.trim()), clock: t(".mode-clock"),
        marks: [...document.querySelectorAll(".pingmark")].map((n) => ({ kind: n.dataset.kind, label: n.querySelector(".pingmark-label")?.textContent ?? "" })),
        chips: [...document.querySelectorAll(".status-chip, [data-ui=statuses] *[title]")].map((n) => n.getAttribute("title") ?? n.textContent.trim()) }; })()`,
  );

/** A still: the CSS settled, the world rendered, then a frame. */
async function still(page: Page, snap: (n: string) => Promise<void>, label: string): Promise<void> {
  await run(page, "__scrim.game.render()");
  await settle(page);
  await snap(label);
}

/** The camera following the player (null), or `tiles` tall (the play camera is 15) pinned over (x, y) — "me": over the player where it stands now. */
const pin = (page: Page, at: { x: number; y: number } | "me" | null, tiles = 15): Promise<unknown> =>
  at === null
    ? run(page, "__scrim.camera(null)")
    : run(page, `(() => { ${PRELUDE} const at = ${at === "me" ? "{ x: me().x, y: me().y }" : js(at)}; __scrim.camera({ x: at.x, y: at.y, viewHeight: ${tiles}, height: ${(CAMERA_HEIGHT * tiles) / BASE_VIEW_HEIGHT} }); })()`);

/** The match at golden hour on the yard, the bots still where they spawned (thinking off), the fog of war on. */
async function open(page: Page): Promise<void> {
  await reopen(page, "mode=ctf&map=dust-yard");
  await stage(page, { time: "golden", ai: false, keepBots: 7, fog: true, god: true });
  await hold(page, 0.3);
  const m = await get<{ mode: string; flags: string[]; team: number }>(page, `(() => { ${PRELUDE} return { mode: sim.state.mode.id, flags: [flag(0).state, flag(1).state], team: me().team }; })()`);
  check(m.mode === "ctf" && m.flags.join() === "home,home" && m.team === 0, `a match of Capture the Flag, both flags home, the player a raider (${js(m)})`);
}

/** Put the local soldier at (x, y), aiming at `toward`, at rest. */
const place = (page: Page, at: { x: number; y: number }, toward: { x: number; y: number }): Promise<unknown> => run(page, `(() => { __scrim.teleport(${at.x}, ${at.y}); __scrim.setAim(${toward.x}, ${toward.y}); })()`);

/** The player takes the task force's flag off its stand. */
async function takeTheirs(page: Page): Promise<void> {
  await place(page, EAST, { x: EAST.x - 4, y: EAST.y + 2 });
  await hold(page, 0.1);
  const f = await get<{ state: string; carrier: number; me: number }>(page, `(() => { ${PRELUDE} return { state: flag(1).state, carrier: flag(1).carrier, me: me().id }; })()`);
  check(f.state === "carried" && f.carrier === f.me, `the player takes the task force's flag at its stand (${js(f)})`);
}

/** No ring or wave round a flag: its marks show their tag alone. */
const ringless = (page: Page): Promise<boolean> => get<boolean>(page, `[...document.querySelectorAll('.pingmark[data-kind="flag"] .pingmark-ground')].every((n) => getComputedStyle(n).display === "none")`);

const SHOTS = {
  /** The raiders' flag on its stand. */
  async stand(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    await place(page, { x: WEST.x + 1.4, y: WEST.y + 1.1 }, { x: WEST.x + 6, y: WEST.y + 4 });
    await pin(page, { x: WEST.x + 0.7, y: WEST.y + 0.9 }, 7);
    await hold(page, 0.5);
    const v = await view(page);
    console.log(`[ctf] stand: ${js(v)}`);
    check(v.cards.length === 2 && v.cards.every((c) => c.state === "home" && c.word === "Home"), `both flags' cards: home (${js(v.cards)})`);
    check(v.cards[0]!.whose === "Your flag" && v.cards[1]!.whose === "Enemy flag", "the player's own flag first, the enemy's second");
    check(v.caption.includes("Capture the Flag") && v.caption.includes("First to 3 captures"), `the bar: the mode and what wins it (${v.caption})`);
    check(await ringless(page), "nothing on the ground round a flag's mark");
    await still(page, snap, "1-stand");
  },

  /** Their flag on the player's back, running home. */
  async carried(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    await takeTheirs(page);
    // West along the open court, the cloth streaming behind.
    await place(page, { x: 44.5, y: 16.5 }, { x: 30, y: 16.5 });
    await hold(page, 0.7, { moveX: -1, moveY: 0 });
    await pin(page, "me", 6);
    await hold(page, 0.05, { moveX: -1, moveY: 0 });
    const v = await view(page);
    console.log(`[ctf] carried: ${js(v)}`);
    check(v.cards[1]!.state === "carried" && v.cards[1]!.word === "Taken · You", `their card: taken, by the player (${v.cards[1]!.word})`);
    check(v.carry === "You have their flag · bring it home", `the carrier's line (${v.carry})`);
    await still(page, snap, "2-carried");
  },

  /** Their flag on the player's back, the camera well off to his side. */
  async side(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    await takeTheirs(page);
    await place(page, { x: 44.5, y: 16.5 }, { x: 30, y: 16.5 });
    await hold(page, 0.7, { moveX: -1, moveY: 0 });
    await run(page, `(() => { ${PRELUDE} __scrim.camera({ x: me().x - 2.2, y: me().y - 2, viewHeight: 8, height: ${(CAMERA_HEIGHT * 8) / BASE_VIEW_HEIGHT} }); })()`);
    await hold(page, 0.05, { moveX: -1, moveY: 0 });
    const v = await view(page);
    check(v.cards[1]!.state === "carried", `their flag on the player's back (${v.cards[1]!.word})`);
    await still(page, snap, "3-side");
  },

  /** The task force's stand with its flag away. */
  async empty(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    await takeTheirs(page);
    await place(page, { x: EAST.x - 3, y: EAST.y + 3.5 }, { x: EAST.x - 8, y: EAST.y + 4 });
    await pin(page, { x: EAST.x - 1.2, y: EAST.y + 1.4 }, 7);
    await hold(page, 0.3);
    const v = await view(page);
    check(v.cards[1]!.state === "carried", `their flag away: the stand empty (${v.cards[1]!.word})`);
    await still(page, snap, "4-empty");
  },

  /** Their flag lying where its carrier fell, its clock running. */
  async dropped(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    await page$(page, `lay(1, 30.5, 13.5, 14.4);`);
    await place(page, { x: 26.5, y: 15.5 }, { x: 30.5, y: 13.5 });
    await pin(page, { x: 29.5, y: 14.2 }, 7);
    await hold(page, 0.3);
    const v = await view(page);
    console.log(`[ctf] dropped: ${js(v)}`);
    const mark = v.marks.find((m) => m.kind === "flag" && m.label.startsWith("Enemy flag"));
    check(!!mark && /^Enemy flag · 1[45]$/.test(mark.label), `its mark counts down to its going home (${js(mark)})`);
    check(v.cards[1]!.state === "dropped" && /^Down1[45]$/.test(v.cards[1]!.word), `its card: down, and the seconds (${v.cards[1]!.word})`);
    await still(page, snap, "5-dropped");
  },

  /** Both flags away: the HUD whole. */
  async hud(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    // A task force bot takes the raiders' flag, and stands off in the north-west yard; theirs lies in the court.
    await page$(page, `const b = botOf(1); __scrim.teleport(${WEST.x}, ${WEST.y}, b.id);`);
    await hold(page, 0.1);
    await page$(page, `const b = botOf(1); __scrim.teleport(9.5, 5.5, b.id); lay(1, 33.5, 20.5, 16.2);`);
    await place(page, { x: 24.5, y: 17.5 }, { x: 33.5, y: 20.5 });
    await pin(page, null);
    await hold(page, 0.3);
    const v = await view(page);
    console.log(`[ctf] hud: ${js(v)}`);
    check(v.cards[0]!.state === "carried" && v.cards[0]!.word.startsWith("Taken · "), `our card: taken, by whom (${v.cards[0]!.word})`);
    check(v.cards[1]!.state === "dropped", `their card: down (${v.cards[1]!.word})`);
    check(v.marks.filter((m) => m.kind === "flag").length === 2, `a mark for each flag (${js(v.marks)})`);
    await still(page, snap, "6-hud");
  },

  /** The player brings their flag home: the capture. */
  async capture(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await open(page);
    await takeTheirs(page);
    await place(page, { x: WEST.x + 0.5, y: WEST.y + 1 }, { x: WEST.x + 6, y: WEST.y + 4 });
    await hold(page, 0.5);
    const m = await get<{ captures: number[]; flag: string }>(page, `(() => { ${PRELUDE} return { captures: st().captures, flag: flag(1).state }; })()`);
    check(m.captures.join() === "1,0" && m.flag === "home", `a capture: the raiders 1, their flag home again (${js(m)})`);
    await pin(page, null);
    const v = await view(page);
    console.log(`[ctf] capture: ${js(v)}`);
    check(v.news.includes("Capture") && v.news.includes("You scored · 1 – 0"), `the headline (${v.news})`);
    check(v.tiles[0]!.includes("1"), `the bar's tile counts it (${js(v.tiles)})`);
    await still(page, snap, "7-capture");
  },

  /** The menu: Capture the Flag's setup. */
  async setup(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
    await asDesktop(page);
    await reopen(page, "menu=1");
    await run(page, "__scrim.debugStep(3)");
    await page.keyboard.press("Enter");
    const games = (await run(page, `[...document.querySelectorAll('.shell-list--games .k-entry-label')].map((n) => n.textContent)`)) as string[];
    const at = games.indexOf("Capture the Flag");
    check(at >= 0, `the games list it (${games.join(", ")})`);
    for (let i = 0; i < at; i++) await page.keyboard.press("ArrowDown");
    await run(page, "__scrim.debugStep(1.5)");
    await page.keyboard.press("Enter");
    await run(page, "__scrim.debugStep(4)");
    await warmUp(page);
    const s = await get<{ level: string; setup: { mode: string; map: string } | null }>(page, "__scrim.ext.shell.state()");
    const rows = (await run(page, `[...document.querySelectorAll('.shell-setup .k-entry, .shell-panel .k-entry')].map((n) => n.textContent.trim())`)) as string[];
    console.log(`[ctf] setup: ${js(s)} ${js(rows)}`);
    check(s.level === "setup" && s.setup?.mode === "ctf" && s.setup.map === "dust-yard", "Capture the Flag's setup, on the yard");
    check(((await run(page, "__scrim.ext.shell.startUrl()")) as string).includes("mode=ctf"), "Start opens it by its address");
    await settle(page);
    await snap("8-setup");
  },
};

export const CTF_SCENARIOS: Scenarios = {
  async ctf(page, snap) {
    const wanted = process.env.CTF_SHOTS?.split(",").map((n) => n.trim());
    for (const [name, shoot] of Object.entries(SHOTS)) if (!wanted || wanted.includes(name)) await shoot(page, snap);
  },
};
