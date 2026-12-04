/**
 * Regression tests for UDP lane security (`src/net/lane-server.ts`, `src/net/lane.ts`, `src/net/datagram.ts`):
 * 1. Spoofed source-IP migration cannot redirect 64 Hz game states to a victim (peer IP pinning, IPv4-mapped IPv6
 *    normalization, challenge-response validation, <= 1x pre-validation amplification, no WS close on unvalidated fault).
 * 2. A `NUMBER_MOST` datagram cannot permanently kill an active UDP lane.
 * 3. Pre-auth / unauthenticated clients cannot obtain a UDP token before admission.
 * 4. Spoofing >4096 source IPs cannot flush the global UDP rate-limit map.
 */
import { describe, expect, test } from "bun:test";
import { CHALLENGE_SIZE, KIND, NUMBER_MOST, PROBE_SIZE, readDatagram, readToken48, writeDatagram } from "../src/net/datagram";
import { LaneHub, plainAddress } from "../src/net/lane-server";
import { laneLoopback } from "../src/net/lane-loopback";
import { loopback } from "../src/net/loopback";
import { pack } from "../src/net/wire";

describe("UDP lane security regressions", () => {
  test("Issue 1: spoofed probe or message from an unverified victim IP cannot hijack outbound game states (>1x amplification)", () => {
    const link = laneLoopback<{ t: string; i?: number; pad?: string }, { t: string; i?: number; pad?: string }>({ seed: 10 });
    const atClient: unknown[] = [];
    link.client.receive((m) => void atClient.push(m));
    link.server.receive(() => {});
    link.server.send({ t: "hello" });
    link.flush();
    for (let t = 0; t < 200; t++) link.advance(1);
    expect(link.server.datagrams).toBe(true);
    const legit = { ...link.server.address! };

    // Attacker knows the token and spoofs a Probe and a Message with source = victim IP:port.
    const victim = { address: "203.0.113.55", port: 53 };
    const probe = writeDatagram(KIND.Probe, false, link.server.key, 50, null, null, PROBE_SIZE)!;
    link.inject(probe, victim);
    const msg = writeDatagram(KIND.Message, false, link.server.key, 51, null, pack({ t: "m", i: 1 }))!;
    link.inject(msg, victim);

    // Server MUST NOT migrate `address` to the unverified victim!
    expect(link.server.address).toEqual(legit);

    // Sending 64 Hz game states MUST go to the legitimate client, NOT reflect to the victim!
    const victimBefore = link.strays.get("203.0.113.55:53")?.length ?? 0;
    for (let i = 0; i < 64; i++) {
      link.server.send({ t: "m", i, pad: "x".repeat(800) }, "unreliable");
    }
    const victimAfter = link.strays.get("203.0.113.55:53")?.length ?? 0;
    expect(victimAfter).toBe(victimBefore);
    // Total bytes sent to the unverified victim must stay <= total inbound bytes sent by the victim (<= 1x amplification).
    const victimBytes = (link.strays.get("203.0.113.55:53") ?? []).reduce((n, b) => n + b.length, 0);
    expect(victimBytes).toBeLessThanOrEqual(probe.length + msg.length);
  });

  test("Issue 1: peerAddress pinning drops mismatched source IPs with 0 bytes sent and normalizes IPv4-mapped IPv6", () => {
    expect(plainAddress("::ffff:127.0.0.1")).toBe("127.0.0.1");
    expect(plainAddress("::FFFF:198.51.100.7")).toBe("198.51.100.7");
    expect(plainAddress("::1")).toBe("::1");

    const sent: { bytes: Uint8Array; to: { address: string; port: number } }[] = [];
    let tokenSeq = 100;
    const hub = new LaneHub({
      port: 4477,
      now: () => 1000,
      token: () => ++tokenSeq,
      send: (bytes, to) => void sent.push({ bytes, to }),
    });
    const inner = loopback<{ t: string; on?: boolean; challenge?: number }, { t: string }>();
    const end = hub.wrap(inner.server, "::ffff:127.0.0.1");
    end.receive(() => {});
    inner.client.receive(() => {});

    // Spoofed probe from a completely different IP gets ZERO response (0x amplification) and sets no address.
    const spoofedProbe = writeDatagram(KIND.Probe, false, end.key, 1, null, null, PROBE_SIZE)!;
    hub.datagram(spoofedProbe, { address: "203.0.113.99", port: 53 });
    expect(sent).toHaveLength(0);
    expect(end.address).toBeNull();
    expect(end.datagrams).toBe(false);

    // Pre-validation Message (even from matching IP) is rejected without setting address.
    const earlyMsg = writeDatagram(KIND.Message, false, end.key, 1, null, pack({ t: "m" }))!;
    hub.datagram(earlyMsg, { address: "127.0.0.1", port: 50000 });
    expect(sent).toHaveLength(0);
    expect(end.address).toBeNull();

    // Pre-validation `{ t: "lane", on: true }` without a valid challenge does NOT enable UDP.
    inner.client.send({ t: "lane", on: true });
    expect(end.datagrams).toBe(false);

    // Legitimate Probe from IPv4 `127.0.0.1` matches pinned `::ffff:127.0.0.1` and receives a <=1x challenge Answer.
    const realProbe = writeDatagram(KIND.Probe, false, end.key, 1, null, null, PROBE_SIZE)!;
    hub.datagram(realProbe, { address: "127.0.0.1", port: 50000 });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.bytes.length).toBeLessThanOrEqual(realProbe.length);
    const ans = readDatagram(sent[0]!.bytes)!;
    expect(ans.kind).toBe(KIND.Answer);
    expect(ans.payload.length).toBe(CHALLENGE_SIZE);
    const challenge = readToken48(ans.payload, 0);

    // Wrong challenge does NOT activate the lane.
    inner.client.send({ t: "lane", on: true, challenge: challenge + 1 });
    expect(end.datagrams).toBe(false);
    expect(end.address).toBeNull();

    // Correct challenge activates the lane and pins the validated endpoint.
    inner.client.send({ t: "lane", on: true, challenge });
    expect(end.datagrams).toBe(true);
    expect(end.address).toEqual({ address: "127.0.0.1", port: 50000 });
  });

  test("Issue 1: a fault caused by an unvalidated/migrating UDP endpoint does NOT close the victim's WebSocket link", () => {
    const faults: unknown[] = [];
    let tokenSeq = 500;
    const hub = new LaneHub({
      port: 4477,
      now: () => 1000,
      token: () => ++tokenSeq,
      send: () => {},
      fault: (e) => void faults.push(e),
    });
    const inner = loopback<{ t: string; on?: boolean; challenge?: number; boom?: boolean }, { t: string }>();
    const end = hub.wrap(inner.server);
    end.receive((m) => {
      if (m.boom) throw new Error("handler boom");
    });
    inner.client.receive(() => {});

    // Bring lane up from legit endpoint 10.0.0.2:50000.
    const sent: Uint8Array[] = [];
    const realSend = hub.send.bind(hub);
    hub.send = (bytes, to) => {
      sent.push(bytes.slice());
      realSend(bytes, to);
    };
    hub.datagram(writeDatagram(KIND.Probe, false, end.key, 1, null, null, PROBE_SIZE)!, { address: "10.0.0.2", port: 50000 });
    const challenge = readToken48(readDatagram(sent[0]!)!.payload, 0);
    inner.client.send({ t: "lane", on: true, challenge });
    expect(end.datagrams).toBe(true);

    // A faulty Message from an unvalidated/different endpoint must NOT close the victim's WebSocket link.
    hub.datagram(writeDatagram(KIND.Message, false, end.key, 2, null, pack({ t: "m", boom: true }))!, { address: "203.0.113.99", port: 9999 });
    expect(faults).toHaveLength(1);
    expect(end.open).toBe(true);
    expect(inner.client.open).toBe(true);

    // A fault from the validated endpoint itself DOES close the link.
    hub.datagram(writeDatagram(KIND.Message, false, end.key, 3, null, pack({ t: "m", boom: true }))!, { address: "10.0.0.2", port: 50000 });
    expect(faults).toHaveLength(2);
    expect(end.open).toBe(false);
  });

  test("Issue 2: a single NUMBER_MOST datagram cannot permanently kill the UDP lane", () => {
    const link = laneLoopback<{ t: string; i?: number }, { t: string; i?: number }>({ seed: 11 });
    const atServer: { t: string; i?: number }[] = [];
    link.client.receive(() => {});
    link.server.receive((m) => void atServer.push(m));
    link.server.send({ t: "hello" });
    link.flush();
    for (let t = 0; t < 200; t++) link.advance(1);
    expect(link.server.datagrams).toBe(true);

    // Inject a poisoned packet with sequence number = NUMBER_MOST from the client's address.
    const poison = writeDatagram(KIND.Message, false, link.server.key, NUMBER_MOST, null, pack({ t: "m", i: 999 }))!;
    link.inject(poison, link.server.address!);

    // The legitimate client's next datagrams MUST still be accepted!
    const before = atServer.length;
    link.client.send({ t: "m", i: 42 }, "unreliable");
    link.advance(16);
    expect(atServer.length).toBe(before + 1);
    expect(atServer.at(-1)).toEqual({ t: "m", i: 42 });
  });

  test("Issue 3: gated LaneServerEnd refuses pre-auth UDP token asks and UDP packets until hello or allow()", () => {
    const sentUdp: Uint8Array[] = [];
    let tokenSeq = 700;
    const hub = new LaneHub({
      port: 4477,
      now: () => 1000,
      token: () => ++tokenSeq,
      send: (bytes) => void sentUdp.push(bytes),
    });
    const inner = loopback<{ t: string; ask?: true; token?: number; port?: number }, { t: string; token?: number; port?: number }>();
    const atClient: { t: string; token?: number; port?: number }[] = [];
    inner.client.receive((m) => void atClient.push(m));

    const end = hub.wrap(inner.server, { peerAddress: "127.0.0.1", gated: true });
    end.receive(() => {});

    // Before admission: `{ t: "lane", ask: true }` MUST be ignored (no token issued).
    inner.client.send({ t: "lane", ask: true });
    expect(atClient).toEqual([]);

    // Even if an attacker guesses the token before admission, UDP probes are dropped as strangers.
    hub.datagram(writeDatagram(KIND.Probe, false, end.key, 1, null, null, PROBE_SIZE)!, { address: "127.0.0.1", port: 50000 });
    expect(sentUdp).toHaveLength(0);
    expect(hub.counts.strangers).toBe(1);

    // Sending a refusal (not hello) does NOT admit the client.
    end.send({ t: "refused" });
    inner.client.send({ t: "lane", ask: true });
    expect(atClient.filter((m) => m.t === "lane")).toEqual([]);

    // Once the server sends reliable `hello`, the client is admitted and receives its UDP token on ask.
    end.send({ t: "hello" });
    inner.client.send({ t: "lane", ask: true });
    expect(atClient.filter((m) => m.t === "lane")).toEqual([{ t: "lane", token: end.key, port: 4477 }]);

    // Explicit `allow()` also admits a gated end.
    const inner2 = loopback<{ t: string; ask?: true }, { t: string; token?: number; port?: number }>();
    const atClient2: { t: string; token?: number; port?: number }[] = [];
    inner2.client.receive((m) => void atClient2.push(m));
    const end2 = hub.wrap(inner2.server, { gated: true });
    inner2.client.send({ t: "lane", ask: true });
    expect(atClient2).toEqual([]);
    end2.allow();
    inner2.client.send({ t: "lane", ask: true });
    expect(atClient2).toEqual([{ t: "lane", token: end2.key, port: 4477 }]);
  });

  test("Issue 4: spoofing >4096 distinct IPs in one second drops new unknown IPs instead of flushing the rate-limit table", () => {
    let now = 1_000;
    const hub = new LaneHub({ port: 4477, now: () => now, token: () => 42, send: () => {} });
    const inner = loopback();
    hub.wrap(inner.server);
    const junk = new Uint8Array(24).fill(0xa3);
    const abuser = { address: "198.51.100.1", port: 9999 };

    // Exhaust abuser's 4096/s budget + 10 overflow packets.
    for (let i = 0; i < 4106; i++) hub.datagram(junk, abuser);
    expect(hub.counts.flood).toBe(10);

    // Now flood 4200 distinct spoofed source IPs within the SAME second.
    for (let i = 0; i < 4200; i++) {
      hub.datagram(junk, { address: `203.0.${(i >> 8) & 255}.${i & 255}`, port: 1234 });
    }
    // New unseen IPs beyond 4096 slots MUST be dropped as flood, NOT trigger a map clear.
    expect(hub.counts.flood).toBeGreaterThan(100);

    // And the original abuser MUST STILL be rate-limited within the same second!
    const floodBefore = hub.counts.flood;
    hub.datagram(junk, abuser);
    expect(hub.counts.flood).toBe(floodBefore + 1);

    // Once the 1-second window actually rolls over, the map clears normally.
    now += 1000;
    const floodAfterRoll = hub.counts.flood;
    hub.datagram(junk, abuser);
    expect(hub.counts.flood).toBe(floodAfterRoll);
  });
});
