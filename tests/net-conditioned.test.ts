/**
 * A link's end made to take time on a real transport (net/conditioned.ts: `?join=…&ping=…`): what is sent waits its
 * way's time before it goes, what arrives waits before it is handed over, nothing overtakes on a stream, and a close
 * is heard after what came before it. On a clock and timers the test hands in: nothing here waits for the machine.
 */
import { describe, expect, test } from "bun:test";
import { conditionedEnd, type ConditionerEnv } from "../src/net/conditioned";
import type { Closing, Lane, LinkEnd } from "../src/net/link";
import { loopback } from "../src/net/loopback";

/** A clock and timers moved by hand. */
function clock() {
  let now = 0;
  let timers: { at: number; fn: () => void; off: boolean }[] = [];
  const env: ConditionerEnv = {
    now: () => now,
    later: (fn, ms) => {
      const t = { at: now + Math.max(0, ms), fn, off: false };
      timers.push(t);
      return () => void (t.off = true);
    },
  };
  /** `ms` pass, a millisecond at a time: every timer due is run. */
  const pass = (ms: number): void => {
    for (const end = now + ms; now < end; ) {
      now++;
      for (;;) {
        const due = timers.filter((t) => !t.off && t.at <= now).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        due.off = true;
        due.fn();
      }
      timers = timers.filter((t) => !t.off);
    }
  };
  return { env, pass, now: () => now, waiting: () => timers.filter((t) => !t.off).length };
}

/** A loopback that delivers at once, its client end conditioned; what each end is handed, with when. */
function linked(o: Parameters<typeof conditionedEnd>[1]) {
  const c = clock();
  const link = loopback<string, string>({ copy: "none" });
  const client = conditionedEnd(link.client as LinkEnd<string, string>, o, c.env);
  const up: string[] = [];
  const down: string[] = [];
  link.server.receive((m, lane) => void up.push(`${c.now()} ${m} ${lane}`));
  client.receive((m, lane) => void down.push(`${c.now()} ${m} ${lane}`));
  return { ...c, link, client, up, down };
}

describe("a link's end made to take time", () => {
  test("what it sends goes its way's time later, what it is sent is handed over as much later: a round trip takes both", () => {
    const l = linked({ out: { latency: 30 }, in: { latency: 50 } });
    l.client.send("a");
    l.pass(29);
    expect(l.up).toEqual([]);
    l.pass(1);
    expect(l.up).toEqual(["30 a reliable"]);
    l.link.server.send("b");
    l.pass(49);
    expect(l.down).toEqual([]);
    l.pass(1);
    expect(l.down).toEqual(["80 b reliable"]);
    // Nothing waits once all is handed over.
    expect(l.waiting()).toBe(0);
  });

  test("the lanes are kept, and on a stream nothing overtakes: a lost message is sent again, and holds up what follows", () => {
    // (Every other message "lost" by this seed's dice at 50 %: each comes late, and the rest wait behind it.)
    const l = linked({ out: { latency: 20, loss: 0.5 }, resend: 40, seed: 5 });
    for (let i = 0; i < 12; i++) {
      l.client.send(`m${i}`, i % 2 === 0 ? "reliable" : "unreliable");
      l.pass(5);
    }
    l.pass(400);
    expect(l.up.map((s) => s.split(" ")[1])).toEqual(Array.from({ length: 12 }, (_, i) => `m${i}`));
    expect(l.up.map((s) => s.split(" ")[2])).toEqual(Array.from({ length: 12 }, (_, i) => (i % 2 === 0 ? "reliable" : "unreliable")));
    const at = l.up.map((s) => Number(s.split(" ")[0]));
    for (let i = 1; i < at.length; i++) expect(at[i]!).toBeGreaterThanOrEqual(at[i - 1]!);
    // Some came late: sent 5 ms apart, they did not all arrive 5 ms apart.
    expect(at.at(-1)! - at[0]!).toBeGreaterThan(11 * 5);
  });

  test("as datagrams, an unreliable message that is lost is gone, and the reliable ones all arrive", () => {
    const l = linked({ out: { latency: 10, loss: 0.5 }, lanes: "datagram", seed: 9 });
    for (let i = 0; i < 40; i++) {
      l.client.send(`u${i}`, "unreliable");
      l.client.send(`r${i}`, "reliable");
      l.pass(2);
    }
    l.pass(500);
    const got = l.up.map((s) => s.split(" ")[1]!);
    expect(got.filter((m) => m.startsWith("r"))).toEqual(Array.from({ length: 40 }, (_, i) => `r${i}`));
    const unreliable = got.filter((m) => m.startsWith("u")).length;
    expect(unreliable).toBeGreaterThan(5);
    expect(unreliable).toBeLessThan(35);
  });

  test("a close by the other end is heard after what it sent before it; nothing is handed over or sent after the end closes it itself", () => {
    const l = linked({ in: { latency: 40 }, out: { latency: 40 } });
    const closed: string[] = [];
    l.client.onClose((why: Closing) => void closed.push(`${l.now()} ${why.code} ${why.reason}`));
    l.link.server.send("refused: full");
    l.link.server.close({ code: 4001, reason: "full" });
    expect(l.client.open).toBe(true);
    l.pass(39);
    expect([l.down, closed]).toEqual([[], []]);
    l.pass(1);
    expect(l.down).toEqual(["40 refused: full reliable"]);
    expect(closed).toEqual(["40 4001 full"]);
    expect(l.client.open).toBe(false);
    // Its own close: at once, and what waited to go is dropped.
    const m = linked({ out: { latency: 40 } });
    m.client.send("never");
    m.client.close();
    m.pass(100);
    expect(m.up).toEqual([]);
    expect([m.client.open, m.link.server.open, m.waiting()]).toEqual([false, false, 0]);
  });

  test("what arrived before anybody listened is handed over, in order, once somebody does — each after its time", () => {
    const c = clock();
    const link = loopback<string, string>({ copy: "none" });
    const client = conditionedEnd(link.client as LinkEnd<string, string>, { in: { latency: 25 } }, c.env);
    link.server.send("one");
    c.pass(10);
    link.server.send("two");
    const got: [number, string, Lane][] = [];
    c.pass(100);
    client.receive((m, lane) => void got.push([c.now(), m, lane]));
    expect(got).toEqual([
      [110, "one", "reliable"],
      [110, "two", "reliable"],
    ]);
  });

  test("with nothing asked of it, it is the end it was given", () => {
    const link = loopback<string, string>({ copy: "none" });
    expect(conditionedEnd(link.client as LinkEnd<string, string>, {})).toBe(link.client);
  });
});
