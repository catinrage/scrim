/**
 * HTML / XSS hardening tests (track S.4 / G9): verifies that crafted XSS payloads
 * (`<img src=x onerror=...>`, `<script>`, `" onclick="..."`, malicious CSS colors)
 * in player names, team names/colors, chat messages, killfeed rows, HUD widgets,
 * scoreboard, spectate bar, buy menu, and Surface std-hud render strictly as text
 * with zero injected tags, event attributes, or CSS breakout.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { ChatInbox } from "../src/client/net/chat-inbox";
import { escapeHtml, formatKeys, safeCssColor, styleColorAttr } from "../src/ui/dom";
import { ChatBox } from "../src/ui/chat/chat-box";
import { rowHtml } from "../src/ui/killfeed";
import { barHtml, bannerHtml, dealHtml, dealNotesHtml, historyHtml } from "../src/ui/mode-hud";
import { spectateMarkup } from "../src/ui/spectate-bar";
import { flagCardHtml } from "../src/ui/ctf-hud";
import { callHtml } from "../src/ui/nightfall-hud";
import { teamEconomyHtml } from "../src/ui/buy-menu";
import { fatalScreenHtml } from "../src/ui/fatal-screen";
import { mapVoteHtml } from "../src/ui/results/map-vote";
import { jobHtml, alertHtml, carryHtml, cameraWarnHtml } from "../src/ui/stealth-hud";
import { STD_HUD_JS } from "../src/ui/surface/std-hud/js";
import { installFakeDom, type FakeDom } from "./fake-dom";

const XSS_PAYLOADS = [
  `<img src=x onerror="alert(1)">`,
  `<script>alert("xss")</script>`,
  `" onclick="alert(1)" data-x="`,
  `' onmouseover='alert(1)'`,
  `</textarea><svg/onload=alert(1)>`,
];

const MALICIOUS_COLORS = [
  `#fff" onclick="alert(1)`,
  `red; background: url(javascript:alert(1))`,
  `#112233; position: fixed; inset: 0`,
  `expression(alert(1))`,
  `url(https://evil.example/x.png)`,
  `var(--evil)`,
  `#123456789`,
  `rgb(1, 2, 3); color: red`,
  `<script>alert(1)</script>`,
];

let dom: FakeDom | null = null;
afterEach(() => {
  dom?.restore();
  dom = null;
});

/**
 * Parse every HTML start tag in `html` and assert:
 * - No injected dangerous elements (`<script>`, `<img>`, `<iframe>`, `<object>`, `<embed>`, `<style>`, `<link>`).
 * - No `on*` event handler attributes on any element (e.g. `onclick`, `onerror`, `onload`, `onmouseover`).
 * - No CSS injection inside any `style="..."` attribute (no `;`, `url(`, `expression(`, or `javascript:`).
 * - No attribute breakout (`data-x` injected from attribute payload).
 */
function assertNoInjectedMarkup(html: string): void {
  const tagRe = /<([a-z][a-z0-9-]*)(\s[^>]*)?>/gi;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(html)) !== null) {
    const tag = m[1]!.toLowerCase();
    const attrsRaw = m[2] ?? "";
    expect(["script", "img", "iframe", "object", "embed", "style", "link", "base"]).not.toContain(tag);
    // Tokenize attribute name/value pairs on this tag.
    const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let a: RegExpExecArray | null;
    while ((a = attrRe.exec(attrsRaw)) !== null) {
      const name = a[1]!.toLowerCase();
      if (name === "/") continue;
      const val = a[2] ?? a[3] ?? a[4] ?? "";
      expect(name.startsWith("on")).toBe(false);
      expect(name).not.toBe("data-x");
      if (name === "style") {
        expect(val).not.toContain(";");
        expect(val.toLowerCase()).not.toContain("url(");
        expect(val.toLowerCase()).not.toContain("expression(");
        expect(val.toLowerCase()).not.toContain("javascript:");
      }
    }
  }
}

describe("S.4 CSS color validation and HTML escaping helpers", () => {
  test("safeCssColor accepts valid CSS colors and rejects injections", () => {
    for (const valid of [
      "#abc",
      "#abcd",
      "#ff7556",
      "#ff7556cc",
      "rgb(255, 128, 0)",
      "rgba(255, 128, 0, 0.45)",
      "rgb(255 128 0 / 50%)",
      "hsl(120, 100%, 50%)",
      "hsla(120deg, 100%, 50%, 0.5)",
      "transparent",
      "currentColor",
    ]) {
      expect(safeCssColor(valid)).toBe(valid);
    }
    for (const bad of [...MALICIOUS_COLORS, "", "   ", null, undefined]) {
      expect(safeCssColor(bad)).toBeNull();
      expect(styleColorAttr("--team", bad)).toBe("");
    }
  });

  test("escapeHtml and formatKeys neutralize all XSS payloads", () => {
    for (const p of XSS_PAYLOADS) {
      assertNoInjectedMarkup(escapeHtml(p));
      assertNoInjectedMarkup(formatKeys(`Press [${p}] to ${p}`));
    }
  });
});

describe("S.4 Killfeed, Mode HUD, Spectate, CTF, Nightfall, Buy Menu, Stealth, Fatal, MapVote XSS hardening", () => {
  test("killfeed rowHtml escapes names, notes, server says, and validates colors", () => {
    for (const payload of XSS_PAYLOADS) {
      for (const badColor of MALICIOUS_COLORS) {
        const kill = rowHtml(
          { killer: payload, victim: payload, assister: payload, flashAssist: false, source: "ak47", killerTeam: 0, victimTeam: 1, assisterTeam: 0, age: 0, local: true, self: false },
          () => badColor,
        );
        assertNoInjectedMarkup(kill);
        expect(kill).not.toContain(`style="--team:`);

        const note = rowHtml(
          { killer: "", victim: payload, assister: "", assisterTeam: -1, flashAssist: false, source: "", killerTeam: -1, victimTeam: 0, age: 0, local: false, self: false, note: payload as never },
          () => badColor,
        );
        assertNoInjectedMarkup(note);

        const said = rowHtml(
          { killer: "", victim: payload, assister: "", assisterTeam: -1, flashAssist: false, source: "", killerTeam: -1, victimTeam: -1, age: 0, local: false, self: false, said: payload },
          () => badColor,
        );
        assertNoInjectedMarkup(said);
      }
    }
  });

  test("mode HUD barHtml, bannerHtml, dealHtml, dealNotesHtml, historyHtml neutralize payloads and colors", () => {
    const xss = XSS_PAYLOADS[0]!;
    const badCol = MALICIOUS_COLORS[0]!;
    const bar = barHtml({
      title: xss,
      goal: XSS_PAYLOADS[1]!,
      clock: { seconds: 30, urgent: false },
      scores: [{ label: xss, value: 5, color: badCol, mine: true, lead: true, rank: 1, note: XSS_PAYLOADS[2]! }],
      board: [{ label: XSS_PAYLOADS[2]!, value: 12, color: MALICIOUS_COLORS[1]!, mine: false, lead: true, rank: 1 }],
      history: [{ round: 1, mark: xss, reason: XSS_PAYLOADS[2]!, color: badCol, label: xss, mine: false }],
      banner: null,
    });
    assertNoInjectedMarkup(bar);

    const banner = bannerHtml({
      eyebrow: xss,
      title: XSS_PAYLOADS[1]!,
      color: badCol,
      outcome: "win",
      detail: XSS_PAYLOADS[2]!,
      podium: [{ label: xss, value: 9, color: MALICIOUS_COLORS[2]!, mine: true, lead: true, rank: 1 }],
      facts: [{ label: xss, value: XSS_PAYLOADS[3]! }],
      hint: xss,
      next: 5,
    });
    assertNoInjectedMarkup(banner);

    assertNoInjectedMarkup(dealHtml({ rank: xss, suit: XSS_PAYLOADS[1]!, name: XSS_PAYLOADS[2]!, place: xss, status: xss, rule: xss, tone: XSS_PAYLOADS[2]! as never, red: true }));
    assertNoInjectedMarkup(dealNotesHtml({ rank: "A", suit: "♠", name: xss, place: xss, status: xss, rule: XSS_PAYLOADS[1]!, tone: XSS_PAYLOADS[2]! as never, red: false }));
    assertNoInjectedMarkup(historyHtml([{ round: 1, mark: xss, reason: XSS_PAYLOADS[2]!, color: badCol, label: XSS_PAYLOADS[3]!, mine: true }]));
  });

  test("spectateMarkup, flagCardHtml, callHtml, teamEconomyHtml, stealth, fatal, mapVote neutralize payloads", () => {
    const xss = XSS_PAYLOADS[0]!;
    const attrXss = XSS_PAYLOADS[2]!;
    const badCol = MALICIOUS_COLORS[1]!;

    assertNoInjectedMarkup(
      spectateMarkup({
        mode: "follow",
        rule: xss,
        followed: { name: xss, side: attrXss, color: badCol, hp: 80, hpFill: 0.8, armour: 50, weapon: null, weaponName: xss },
        more: true,
        canFree: true,
        waiting: xss,
        respawn: false,
        note: xss,
      }),
    );

    assertNoInjectedMarkup(flagCardHtml({ team: 0, whose: xss, word: attrXss, state: attrXss as never, color: badCol, mine: false, clock: null }));
    assertNoInjectedMarkup(callHtml({ eyebrow: xss, title: attrXss, tone: "turn", color: badCol }));
    assertNoInjectedMarkup(
      teamEconomyHtml({
        bank: 5000,
        matesBank: 5000,
        lossRung: 1,
        nextLoss: 1900,
        mates: [{ id: 1, name: xss, weapon: attrXss, armour: 100, helmet: true, kit: true, bomb: false, money: 2400, alive: true, mine: false }],
      }),
    );
    assertNoInjectedMarkup(jobHtml({ eyebrow: xss, line: attrXss, steps: [{ state: attrXss as never, label: xss }], marker: null }));
    assertNoInjectedMarkup(alertHtml({ title: xss, line: attrXss, tone: "alarm", seconds: 10 }));
    assertNoInjectedMarkup(carryHtml({ count: 3, label: xss }));
    assertNoInjectedMarkup(cameraWarnHtml({ label: xss, level: 0.5, spotted: true }));
    assertNoInjectedMarkup(fatalScreenHtml({ title: xss, note: XSS_PAYLOADS[1]!, hint: attrXss, detail: XSS_PAYLOADS[4]! }));
    assertNoInjectedMarkup(
      mapVoteHtml({
        id: 1,
        left: 10,
        voters: 4,
        yours: 0,
        tallies: [1],
        candidates: [{ id: 0, map: "m", mode: "tdm", mapName: xss, modeName: attrXss }],
      }),
    );
  });

  test("ChatBox renders malicious speaker names and messages as plain text and ignores invalid team colors", () => {
    dom = installFakeDom("?manual");
    const inbox = new ChatInbox(() => {});
    const box = new ChatBox(dom.document.body as unknown as HTMLElement, {
      inbox,
      colorOf: () => MALICIOUS_COLORS[0]!,
      target: null,
    });
    for (const payload of XSS_PAYLOADS) {
      inbox.take({ t: "chat", n: 1, from: "player", name: payload, side: 0, text: payload });
    }
    box.update(0.1);
    const lines = box.root.querySelectorAll(".chat-line");
    expect(lines.length).toBe(XSS_PAYLOADS.length);
    for (let i = 0; i < XSS_PAYLOADS.length; i++) {
      const li = lines[i]!;
      expect(li.querySelector(".chat-name")?.textContent).toBe(XSS_PAYLOADS[i]);
      expect(li.querySelector(".chat-text")?.textContent).toBe(XSS_PAYLOADS[i]);
      expect(li.querySelector("script")).toBeNull();
      expect(li.querySelector("img")).toBeNull();
      // Invalid CSS color must not be applied to --team
      expect((li.querySelector(".chat-name") as HTMLElement).style.getPropertyValue("--team")).toBe("");
    }
    box.dispose();
  });

  test("Surface std-hud/js.ts escapes names/chat/teams and strips malicious CSS colors", () => {
    const htmlById = new Map<string, string>();
    const propById = new Map<string, Map<string, string>>();
    const makeEl = (id: string) => ({
      id,
      hidden: false,
      textContent: "",
      classList: { toggle() {} },
      setAttribute() {},
      addEventListener() {},
      querySelector() {
        return null;
      },
      querySelectorAll() {
        return [];
      },
      parentElement: {
        style: { setProperty() {} },
        classList: { toggle() {} },
      },
      style: {
        setProperty(k: string, v: string) {
          let m = propById.get(id);
          if (!m) propById.set(id, (m = new Map()));
          m.set(k, v);
        },
      },
      get innerHTML() {
        return htmlById.get(id) ?? "";
      },
      set innerHTML(v: string) {
        htmlById.set(id, v);
      },
    });
    const els = new Map<string, ReturnType<typeof makeEl>>();
    const fakeDoc = {
      documentElement: makeEl("html"),
      getElementById(id: string) {
        let el = els.get(id);
        if (!el) els.set(id, (el = makeEl(id)));
        return el;
      },
    };
    let onFrameCb: ((hud: unknown, self: unknown, match: unknown, roster: unknown) => void) | null = null;
    const fakeWin = {
      addEventListener() {},
      ScrimUI: {
        keys: () => ({ C: "C", R: "R", Tab: "Tab", Z: "Z" }),
        radarMap: () => null,
        setInteractive() {},
        send() {},
        tables: { subscribe() {} },
        onFrame(cb: (hud: unknown, self: unknown, match: unknown, roster: unknown) => void) {
          onFrameCb = cb;
        },
      },
    };

    const run = new Function("window", "document", STD_HUD_JS);
    run(fakeWin, fakeDoc);
    expect(onFrameCb).not.toBeNull();

    const xss = XSS_PAYLOADS[0]!;
    const attrXss = XSS_PAYLOADS[2]!;
    const badCol = MALICIOUS_COLORS[0]!;

    onFrameCb!(
      {
        alive: false,
        spectating: false,
        hp: 0,
        hpFill: 0,
        armour: 0,
        armourFill: 0,
        crouch: 0,
        mending: false,
        weaponName: xss,
        weaponGlyph: "",
        weaponMode: "",
        hasAmmo: false,
        ammoState: "none",
        magText: "—",
        reserveText: "",
        reload: -1,
        heat: -1,
        overheated: false,
        tileRows: [],
        statuses: [{ id: "burn", label: xss, color: badCol, left: 3, stacks: 2 }],
        worn: [],
        hull: null,
        hint: `Press [${xss}]`,
        channel: null,
        respawn: { seconds: 2.5, progress: 0.5, canSkip: false, killerName: xss, killerSource: attrXss, killerColor: badCol },
        matchTitle: xss,
        matchGoal: attrXss,
        phase: "live",
        round: 1,
        timeLeft: 42,
        urgent: false,
        ffa: false,
        teams: [{ index: 0, id: "t0", name: xss, color: badCol, score: 3, mine: true, lead: true }],
        banner: null,
        objectives: [{ id: 1, x: 0, y: 0, z: 0, label: xss, color: badCol, shape: "flag", state: attrXss, team: 0, carrier: -1 }],
        statusChips: [xss],
        feed: [{ killer: xss, victim: attrXss, source: xss, killerColor: badCol, victimColor: MALICIOUS_COLORS[1]!, assister: xss, local: true, note: "", said: null }],
        radar: { enabled: false },
        scoreboardOpen: true,
        keysFade: false,
        sandboxKey: false,
        briefKey: false,
        config: { mode: "default", hide: [] },
      },
      { id: 1 },
      { map: xss },
      [{ id: 1, name: xss, team: 0, alive: true, kills: 3, assists: 1, deaths: 0, ping: 12 }],
    );

    for (const key of ["match-scores", "objective-chips", "status-chips", "sec-killfeed", "status-row", "respawn-killer", "sb-body"]) {
      const rendered = htmlById.get(key) ?? "";
      expect(rendered.length).toBeGreaterThan(0);
      assertNoInjectedMarkup(rendered);
    }
  });
});
