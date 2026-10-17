/**
 * Keys bound to console lines (client/console/bound-keys.ts), in a real
 * browser: in a match, a key bound with `bind` runs its line once a press and
 * none while the console is up; on the main menu, none at all; and the
 * Controls tab lists them in their own group (the still).
 *
 *   SHOT_W=1920 SHOT_H=1080 bun tools/shot.ts console-binds [outDir]
 */
import type { Page } from "playwright-core";
import { asDesktop, fail, reopen, run, warmUp, type Scenarios } from "./common";
import { settle } from "./ui-kit";

const check = (ok: boolean, what: string): void => {
  if (ok) console.log(`[console-binds] ok: ${what}`);
  else fail(what);
};

const lineRun = (page: Page, line: string): Promise<unknown> => run(page, `__scrim.ext.console.run(${JSON.stringify(line)})`);
const lastLines = (page: Page, n: number): Promise<string[]> => run(page, `__scrim.ext.console.lines().slice(-${n})`) as Promise<string[]>;

export const CONSOLE_BINDS_SCENARIOS: Scenarios = {
  async "console-binds"(page, snap) {
    await run(page, "document.fonts.ready.then(() => true)");
    await run(page, "__scrim.debugStep(2)");
    await warmUp(page);
    // In a match: K runs its line, once a press — and not while the console is up.
    await lineRun(page, 'bind k "say_team rotate B; toggle game.net_info"');
    const before = (await run(page, "__scrim.ext.console.lines().length")) as number;
    await page.keyboard.press("KeyK");
    const after = (await run(page, "__scrim.ext.console.lines().slice(" + before + ")")) as string[];
    check(after.some((l) => l.includes("game.net_info")), `K ran its line in play (${after.join(" / ")})`);
    const shown = after.filter((l) => l.includes("game.net_info")).length;
    await run(page, "__scrim.ext.console.show()");
    await page.keyboard.press("KeyK");
    await run(page, "__scrim.ext.console.hide()");
    const later = (await run(page, "__scrim.ext.console.lines().slice(" + before + ")")) as string[];
    check(later.filter((l) => l.includes("game.net_info")).length === shown, "K typed into the open console runs nothing");

    // On the main menu: the binds made in the console, the Controls tab lists them.
    // (As the settings scenario opens it: the desktop app's menu, Settings two down.)
    await asDesktop(page);
    await reopen(page, "menu=1");
    await run(page, "document.fonts.ready.then(() => true)");
    await run(page, "__scrim.debugStep(4)");
    for (const line of ['bind f "say_team rotate B; spectate"', 'bind mouse4 "jointeam 1"', 'bind h "toggle game.net_info"', 'bind f9 "mp.restartgame 1"']) await lineRun(page, line);
    const said = await lastLines(page, 3);
    console.log(`[console-binds] the console said: ${said.join(" / ")}`);
    const lines = (await run(page, "__scrim.ext.console.lines().length")) as number;
    await page.keyboard.press("KeyH");
    check((await run(page, "__scrim.ext.console.lines().length")) === lines, "on the main menu a bound key runs nothing");
    // (Play, Join a server, Settings: two down.)
    await run(page, "__scrim.debugStep(9)");
    await warmUp(page);
    // (Settings by its place on this page's list: Join, Host and Replays come and go with what the page can do.)
    for (let i = 0; i < 6 && !(await run(page, "__scrim.ext.shell.state().settings")); i++) {
      await run(page, `__scrim.ext.shell.act("down")`);
      if ((await run(page, "document.querySelector('#shell .is-focus')?.textContent ?? ''")) as string) await run(page, "void 0");
      const at = (await run(page, "[...document.querySelectorAll('#shell .k-entry.is-focus .k-entry-label')].map((n) => n.textContent).join()")) as string;
      if (at.includes("Settings")) await run(page, `__scrim.ext.shell.act("accept")`);
    }
    await run(page, "__scrim.debugStep(1)");
    check((await run(page, "!!__scrim.ext.settings")) === true, "Settings opens from the menu");
    await run(page, `__scrim.ext.settings.go("controls")`);
    const row = (await run(page, `[...document.querySelectorAll('.settings-rows > [data-setting], .settings-rows > .settings-reset')].findIndex((n) => n.dataset.setting === "controls.binds")`)) as number;
    check(row >= 0, `the Controls tab has the console binds' row (${row})`);
    await run(page, `__scrim.ext.settings.go("controls", ${row})`);
    await settle(page);
    const items = (await run(page, `[...document.querySelectorAll('.settings-binds .settings-bind')].map((n) => n.textContent)`)) as string[];
    check(items.length === 4, `it lists the four binds (${items.join(" | ")})`);
    const group = (await run(page, `[...document.querySelectorAll('.settings-group')].map((n) => n.textContent).includes("Console binds")`)) as boolean;
    check(group, "under their own heading");
    await snap("console-binds-controls");
  },
};
