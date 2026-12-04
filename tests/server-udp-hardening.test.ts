/**
 * End-to-end hardening regressions for the dedicated server's UDP lane and `/status` endpoint:
 * - Issue 3: Banned / unauthenticated WebSocket clients cannot obtain a UDP token before `door.ts` admission.
 * - Issue 1: Real `listenUdp` + `peerAddress` pinning rejects datagrams from mismatched IPs while allowing NAT port rebind.
 * - Issue 5: `SCRIM_SERVER_GC` on `/status` is restricted to direct loopback requests (`127.0.0.1` / `::1` / `::ffff:127.0.0.1`).
 */
import { afterEach, describe, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { listenUdp, type UdpHost } from "../server/udp-host";
import { isLoopbackRequest } from "../server/ws-host";
import { KIND, PROBE_SIZE, writeDatagram } from "../src/net/datagram";
import { PROTOCOL } from "../src/net/protocol";
import { wsClient } from "../src/net/ws-link";
import type { DoorEnd } from "../src/server/door";
import { contentHash } from "../src/sim/content";
import { stopHosts, testHost, until } from "./net-fixtures";

const udps: UdpHost[] = [];
afterEach(() => {
  for (const u of udps.splice(0)) u.stop();
  stopHosts();
});

describe("server UDP pre-auth & peer-pinning integration (Issues 1 & 3)", () => {
  test("a banned or unauthenticated WebSocket client asking { t: 'lane', ask: true } receives NO UDP token; an admitted client does", async () => {
    const made = configOf({ port: 0, host: "127.0.0.1", logEvery: 0, seed: 7, password: "secret" });
    const dedicated = new Dedicated(made.config, { log: () => {} });
    const udp = await listenUdp({ port: 0, hostname: "127.0.0.1" });
    udps.push(udp);
    const h = testHost({
      origins: made.config.origins,
      onLink: (end, peer) => dedicated.open(udp.wrap(end, { peerAddress: peer.address, gated: true }) as unknown as DoorEnd, peer.address, peer.address),
    });

    // Unauthenticated client asks for a UDP lane BEFORE hello, then sends wrong password.
    const bad = wsClient<{ t: string; [k: string]: unknown }, { t: string; [k: string]: unknown }>(h.url);
    const badGot: { t: string; [k: string]: unknown }[] = [];
    bad.receive((m) => void badGot.push(m));
    bad.send({ t: "lane", ask: true });
    bad.send({ t: "hello", protocol: PROTOCOL, content: contentHash(), name: "Mallory", password: "wrong" });
    await until(() => !bad.open, "refused client closes");
    expect(badGot.some((m) => m.t === "lane")).toBe(false);
    expect(badGot.some((m) => m.t === "refused")).toBe(true);

    // Admitted client receives hello, then asks for a UDP lane and gets its token + port.
    const good = wsClient<{ t: string; [k: string]: unknown }, { t: string; [k: string]: unknown }>(h.url);
    const goodGot: { t: string; [k: string]: unknown }[] = [];
    good.receive((m) => void goodGot.push(m));
    good.send({ t: "hello", protocol: PROTOCOL, content: contentHash(), name: "Ada", password: "secret" });
    await until(() => goodGot.some((m) => m.t === "hello"), "admitted hello");
    good.send({ t: "lane", ask: true });
    await until(() => goodGot.some((m) => m.t === "lane"), "lane token");
    const offer = goodGot.find((m) => m.t === "lane")!;
    expect(offer.port).toBe(udp.port);
    expect(typeof offer.token === "number" && offer.token > 0).toBe(true);
    good.close();
  });

  test("real UDP socket with peerAddress pinned to another IP drops probes from 127.0.0.1 with 0 replies", async () => {
    const made = configOf({ port: 0, host: "127.0.0.1", logEvery: 0, seed: 7 });
    const dedicated = new Dedicated(made.config, { log: () => {} });
    const udp = await listenUdp({ port: 0, hostname: "127.0.0.1" });
    udps.push(udp);
    const h = testHost({
      origins: made.config.origins,
      // Simulate a client whose WebSocket peer IP is 198.51.100.7 (not 127.0.0.1).
      onLink: (end) => dedicated.open(udp.wrap(end, { peerAddress: "198.51.100.7", gated: true }) as unknown as DoorEnd, "198.51.100.7", "198.51.100.7"),
    });
    const client = wsClient<{ t: string; [k: string]: unknown }, { t: string; [k: string]: unknown }>(h.url);
    const got: { t: string; [k: string]: unknown }[] = [];
    client.receive((m) => void got.push(m));
    client.send({ t: "hello", protocol: PROTOCOL, content: contentHash(), name: "Ada" });
    await until(() => got.some((m) => m.t === "hello"), "hello");
    client.send({ t: "lane", ask: true });
    await until(() => got.some((m) => m.t === "lane"), "token");
    const token = got.find((m) => m.t === "lane")!.token as number;

    let replies = 0;
    const sock = await Bun.udpSocket({ connect: { hostname: "127.0.0.1", port: udp.port }, socket: { data: () => void replies++ } });
    try {
      const receivedBefore = udp.traffic.received;
      sock.send(writeDatagram(KIND.Probe, false, token, 1, null, null, PROBE_SIZE)!);
      await until(() => udp.traffic.received > receivedBefore, "probe received");
      await Bun.sleep(20);
      expect(replies).toBe(0);
      expect(udp.traffic.sent).toBe(0);
    } finally {
      sock.close();
      client.close();
    }
  });
});

describe("/status SCRIM_SERVER_GC loopback restriction (Issue 5)", () => {
  test("isLoopbackRequest allows only direct loopback addresses and rejects external or forwarded requests", () => {
    const plain = new Request("http://127.0.0.1:4477/status");
    const xff = new Request("http://127.0.0.1:4477/status", { headers: { "x-forwarded-for": "127.0.0.1" } });
    const fwd = new Request("http://127.0.0.1:4477/status", { headers: { forwarded: "for=127.0.0.1" } });

    expect(isLoopbackRequest("127.0.0.1", plain)).toBe(true);
    expect(isLoopbackRequest("::1", plain)).toBe(true);
    expect(isLoopbackRequest("::ffff:127.0.0.1", plain)).toBe(true);
    expect(isLoopbackRequest("::FFFF:127.0.0.1", plain)).toBe(true);

    for (const addr of ["203.0.113.9", "10.0.0.1", "192.168.1.5", "?", "", undefined]) {
      expect(isLoopbackRequest(addr, plain)).toBe(false);
    }
    // Proxy-forwarded requests are never treated as direct loopback.
    expect(isLoopbackRequest("127.0.0.1", xff)).toBe(false);
    expect(isLoopbackRequest("127.0.0.1", fwd)).toBe(false);
  });

  test("listenWs passes the client address to fetch(req, address) so direct loopback and proxied remote callers are distinguished", async () => {
    const seen: { address: string | undefined; loopback: boolean }[] = [];
    const h = testHost({
      trustedProxy: "127.0.0.1",
      fetch: (req, address) => {
        if (new URL(req.url).pathname !== "/status") return undefined;
        seen.push({ address, loopback: isLoopbackRequest(address, req) });
        return Response.json({ ok: true });
      },
    });
    const base = h.url.replace(/^ws:/, "http:");

    // Direct loopback call.
    await fetch(`${base}/status`);
    // Proxied remote client through trusted loopback proxy (spoofed Host cannot bypass).
    await fetch(`${base}/status`, { headers: { "x-forwarded-for": "203.0.113.9", host: "127.0.0.1" } });
    // Proxied claim of 127.0.0.1 via X-Forwarded-For is also rejected.
    await fetch(`${base}/status`, { headers: { "x-forwarded-for": "127.0.0.1" } });

    expect(seen).toHaveLength(3);
    expect(seen[0]!.loopback).toBe(true);
    expect(seen[1]).toEqual({ address: "203.0.113.9", loopback: false });
    expect(seen[2]!.loopback).toBe(false);
  });
});
