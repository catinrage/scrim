/**
 * Zero-VPS Networking — Desktop UPnP IGD auto port-forwarding tests (`desktop/upnp.ts`,
 * `desktop/host.ts`, `src/client/desktop-api.ts`, `src/ui/shell/host.ts`, `src/ui/pause/hosting.ts`).
 */
import { afterEach, describe, expect, test } from "bun:test";
import * as dgram from "node:dgram";
import * as http from "node:http";
import { GameHost, type HostChild } from "../desktop/host";
import {
  addPortMapping,
  buildSoapEnvelope,
  buildSsdpSearch,
  createUpnpForwarder,
  deletePortMapping,
  discoverGateway,
  extractXmlTag,
  getExternalIp,
  isPrivateOrLoopbackIpv4,
  isValidIpv4,
  parseControlUrl,
  parseExternalIpResponse,
  parseSsdpResponse,
  type HostUpnp,
} from "../desktop/upnp";
import { listeningLine } from "../server/announce";
import { cleanHostAnswer, cleanHostSetup, type HostSetup } from "../src/client/desktop-api";
import { publicAddress } from "../src/client/join/host";
import { HostingBlock, internetNote } from "../src/ui/pause/hosting";
import { adjustHost, defaultHost, hostRows, hostSetup } from "../src/ui/shell/host";
import { menuGames } from "../src/ui/shell/games";
import { installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";

const SETUP: HostSetup = {
  mode: "tdm",
  map: "dust-yard",
  bots: [3, 3],
  difficulty: "normal",
  hour: 18,
  weather: "clear",
  maxPlayers: 8,
  port: 4477,
  name: "Ada's game",
  upnp: true,
};

class FakeChild implements HostChild {
  readonly said: string[] = [];
  killed = 0;
  private out: ((chunk: string, from: "out" | "err") => void) | null = null;
  private exit: ((code: number | null, error?: { readonly code?: string; readonly message: string }) => void) | null = null;
  onOutput(listener: (chunk: string, from: "out" | "err") => void): void {
    this.out = listener;
  }
  onExit(listener: (code: number | null, error?: { readonly code?: string; readonly message: string }) => void): void {
    this.exit = listener;
  }
  say(text: string): void {
    this.said.push(text);
  }
  kill(): void {
    this.killed++;
  }
  write(text: string): void {
    this.out?.(text, "out");
  }
  end(code: number | null = 0): void {
    this.exit?.(code);
  }
}

const settled = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

const SAMPLE_IGD_XML = `<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0">
  <device>
    <deviceType>urn:schemas-upnp-org:device:InternetGatewayDevice:1</deviceType>
    <deviceList>
      <device>
        <deviceType>urn:schemas-upnp-org:device:WANDevice:1</deviceType>
        <deviceList>
          <device>
            <deviceType>urn:schemas-upnp-org:device:WANConnectionDevice:1</deviceType>
            <serviceList>
              <service>
                <serviceType>urn:schemas-upnp-org:service:WANCommonInterfaceConfig:1</serviceType>
                <controlURL>/ctl/CmnIfCfg</controlURL>
              </service>
              <service>
                <serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType>
                <controlURL>/ctl/IPConn</controlURL>
              </service>
            </serviceList>
          </device>
        </deviceList>
      </device>
    </deviceList>
  </device>
</root>`;

const SAMPLE_PPP_XML = `<root><service><serviceType>urn:schemas-upnp-org:service:WANPPPConnection:1</serviceType><controlURL>ctl/ppp</controlURL></service></root>`;

describe("UPnP SSDP & XML parsers (bounded, zero-dependency, SSRF-safe)", () => {
  test("validates IPv4 and private/loopback ranges strictly", () => {
    expect([isValidIpv4("192.168.1.1"), isValidIpv4("203.0.113.42"), isValidIpv4("0.0.0.0")]).toEqual([true, true, true]);
    expect([isValidIpv4("256.0.0.1"), isValidIpv4("192.168.01.1"), isValidIpv4("1.2.3"), isValidIpv4("1.2.3.4:80")]).toEqual([false, false, false, false]);
    expect([isPrivateOrLoopbackIpv4("192.168.1.1"), isPrivateOrLoopbackIpv4("10.0.0.1"), isPrivateOrLoopbackIpv4("172.16.0.5"), isPrivateOrLoopbackIpv4("127.0.0.1")]).toEqual([true, true, true, true]);
    expect([isPrivateOrLoopbackIpv4("203.0.113.1"), isPrivateOrLoopbackIpv4("8.8.8.8"), isPrivateOrLoopbackIpv4("172.32.0.1")]).toEqual([false, false, false]);
  });

  test("builds SSDP M-SEARCH and parses valid private/loopback LOCATION responses while rejecting SSRF targets", () => {
    const pkt = buildSsdpSearch("urn:schemas-upnp-org:device:InternetGatewayDevice:1").toString("utf8");
    expect(pkt).toContain("M-SEARCH * HTTP/1.1\r\n");
    expect(pkt).toContain("HOST: 239.255.255.250:1900\r\n");
    expect(pkt).toContain('MAN: "ssdp:discover"\r\n');
    expect(pkt).toContain("ST: urn:schemas-upnp-org:device:InternetGatewayDevice:1\r\n");

    const ok = parseSsdpResponse("HTTP/1.1 200 OK\r\nLOCATION: http://192.168.1.1:5000/rootDesc.xml\r\nST: urn:schemas-upnp-org:device:InternetGatewayDevice:1\r\n\r\n");
    expect(ok).toEqual({ location: "http://192.168.1.1:5000/rootDesc.xml", st: "urn:schemas-upnp-org:device:InternetGatewayDevice:1" });

    // Reject public internet SSRF, non-http schemes, embedded credentials, and oversized packets.
    expect(parseSsdpResponse("HTTP/1.1 200 OK\r\nLOCATION: http://203.0.113.99:5000/desc.xml\r\n")).toBeNull();
    expect(parseSsdpResponse("HTTP/1.1 200 OK\r\nLOCATION: https://192.168.1.1/desc.xml\r\n")).toBeNull();
    expect(parseSsdpResponse("HTTP/1.1 200 OK\r\nLOCATION: file:///etc/passwd\r\n")).toBeNull();
    expect(parseSsdpResponse("HTTP/1.1 200 OK\r\nLOCATION: http://user:pass@192.168.1.1/desc.xml\r\n")).toBeNull();
    expect(parseSsdpResponse("LOCATION: http://192.168.1.1/x\r\n" + "A".repeat(9000))).toBeNull();
  });

  test("parses WANIPConnection & WANPPPConnection control URLs linearly and blocks cross-host redirects", () => {
    expect(parseControlUrl(SAMPLE_IGD_XML, "http://192.168.1.1:5000/rootDesc.xml")).toEqual({
      controlUrl: "http://192.168.1.1:5000/ctl/IPConn",
      serviceType: "urn:schemas-upnp-org:service:WANIPConnection:1",
    });
    expect(parseControlUrl(SAMPLE_PPP_XML, "http://10.0.0.1:49152/igd/desc.xml")).toEqual({
      controlUrl: "http://10.0.0.1:49152/igd/ctl/ppp",
      serviceType: "urn:schemas-upnp-org:service:WANPPPConnection:1",
    });
    // Cross-host controlURL is refused.
    const crossHost = `<root><service><serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType><controlURL>http://10.0.0.99:80/evil</controlURL></service></root>`;
    expect(parseControlUrl(crossHost, "http://192.168.1.1:5000/desc.xml")).toBeNull();
    // Oversized XML is refused cleanly.
    expect(parseControlUrl(SAMPLE_IGD_XML + " ".repeat(140_000), "http://192.168.1.1:5000/desc.xml")).toBeNull();
  });

  test("extracts external IP and XML-escapes SOAP arguments", () => {
    const ipXml = `<s:Envelope><s:Body><u:GetExternalIPAddressResponse><NewExternalIPAddress>198.51.100.77</NewExternalIPAddress></u:GetExternalIPAddressResponse></s:Body></s:Envelope>`;
    expect(parseExternalIpResponse(ipXml)).toBe("198.51.100.77");
    expect(parseExternalIpResponse("<NewExternalIPAddress>0.0.0.0</NewExternalIPAddress>")).toBeNull();
    expect(parseExternalIpResponse("<NewExternalIPAddress>not-an-ip</NewExternalIPAddress>")).toBeNull();

    const env = buildSoapEnvelope("urn:schemas-upnp-org:service:WANIPConnection:1", "AddPortMapping", {
      NewPortMappingDescription: 'Scrim <"test"> & Co',
      NewExternalPort: 4477,
    });
    expect(env).toContain("&lt;&quot;test&quot;&gt; &amp; Co");
    expect(extractXmlTag(env, "NewExternalPort")).toBe("4477");
  });
});

describe("UPnP mock router integration (SSDP + HTTP description + SOAP lifecycle)", () => {
  const cleanups: (() => Promise<void> | void)[] = [];
  afterEach(async () => {
    for (const fn of cleanups.splice(0)) await fn();
  });

  async function startMockRouter(opts: { requirePermanentLease?: boolean; refuseAdd?: boolean; externalIp?: string } = {}) {
    const soapCalls: { action: string; body: string }[] = [];
    let addCalls = 0;

    const httpServer = http.createServer((req, res) => {
      if (req.method === "GET" && req.url === "/rootDesc.xml") {
        res.writeHead(200, { "Content-Type": "text/xml" });
        res.end(SAMPLE_IGD_XML);
        return;
      }
      if (req.method === "POST" && req.url === "/ctl/IPConn") {
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf8");
          const actionHeader = String(req.headers.soapaction ?? "");
          const action = actionHeader.split("#")[1]?.replace(/"/g, "") ?? "";
          soapCalls.push({ action, body });
          if (action === "AddPortMapping") {
            addCalls++;
            if (opts.refuseAdd) {
              res.writeHead(500, { "Content-Type": "text/xml" });
              res.end("<errorCode>718</errorCode>");
              return;
            }
            const lease = extractXmlTag(body, "NewLeaseDuration");
            if (opts.requirePermanentLease && lease !== "0") {
              res.writeHead(500, { "Content-Type": "text/xml" });
              res.end("<UPnPError><errorCode>725</errorCode></UPnPError>");
              return;
            }
            res.writeHead(200, { "Content-Type": "text/xml" });
            res.end("<u:AddPortMappingResponse/>");
            return;
          }
          if (action === "DeletePortMapping") {
            res.writeHead(200, { "Content-Type": "text/xml" });
            res.end("<u:DeletePortMappingResponse/>");
            return;
          }
          if (action === "GetExternalIPAddress") {
            const ip = opts.externalIp ?? "198.51.100.42";
            res.writeHead(200, { "Content-Type": "text/xml" });
            res.end(`<u:GetExternalIPAddressResponse><NewExternalIPAddress>${ip}</NewExternalIPAddress></u:GetExternalIPAddressResponse>`);
            return;
          }
          res.writeHead(404);
          res.end();
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", () => resolve()));
    const httpPort = (httpServer.address() as { port: number }).port;
    cleanups.push(() => new Promise<void>((r) => httpServer.close(() => r())));

    const ssdpServer = dgram.createSocket("udp4");
    await new Promise<void>((resolve) => ssdpServer.bind(0, "127.0.0.1", () => resolve()));
    const ssdpPort = ssdpServer.address().port;
    ssdpServer.on("message", (msg, rinfo) => {
      if (!msg.toString("utf8").startsWith("M-SEARCH")) return;
      const reply = Buffer.from(
        `HTTP/1.1 200 OK\r\nLOCATION: http://127.0.0.1:${httpPort}/rootDesc.xml\r\nST: urn:schemas-upnp-org:device:InternetGatewayDevice:1\r\n\r\n`,
        "utf8",
      );
      ssdpServer.send(reply, rinfo.port, rinfo.address);
    });
    cleanups.push(() => {
      try {
        ssdpServer.close();
      } catch {
        // Ignore already closed.
      }
    });

    return { ssdpPort, httpPort, soapCalls, getAddCalls: () => addCalls };
  }

  test("discovers gateway, maps TCP + UDP, retries permanent lease on error 725, reads external IP, and deletes on release", async () => {
    const router = await startMockRouter({ requirePermanentLease: true, externalIp: "203.0.113.88" });
    const logs: string[] = [];
    const gw = await discoverGateway({ ssdpAddress: "127.0.0.1", ssdpPort: router.ssdpPort, bindAddress: "127.0.0.1", timeoutMs: 1200 });
    expect(gw).toEqual({
      location: `http://127.0.0.1:${router.httpPort}/rootDesc.xml`,
      controlUrl: `http://127.0.0.1:${router.httpPort}/ctl/IPConn`,
      serviceType: "urn:schemas-upnp-org:service:WANIPConnection:1",
    });

    const forwarder = createUpnpForwarder((l) => logs.push(l), {
      ssdpAddress: "127.0.0.1",
      ssdpPort: router.ssdpPort,
      bindAddress: "127.0.0.1",
      timeoutMs: 1500,
    });
    const res = await forwarder.map(4477, 4477, ["192.168.1.25"]);
    expect(res.ok).toBe(true);
    expect(res.externalAddress).toBe("203.0.113.88");
    expect(router.soapCalls.filter((c) => c.action === "AddPortMapping").length).toBe(4); // 2 protocols × (initial 3600 -> 725 -> retry 0)
    expect(router.soapCalls.some((c) => c.action === "GetExternalIPAddress")).toBe(true);

    // Release deletes both TCP and UDP once (idempotent on second call).
    await res.release();
    await res.release();
    const deletes = router.soapCalls.filter((c) => c.action === "DeletePortMapping");
    expect(deletes).toHaveLength(2);
    expect(deletes.map((d) => extractXmlTag(d.body, "NewProtocol")).sort()).toEqual(["TCP", "UDP"]);
    expect(deletes.every((d) => extractXmlTag(d.body, "NewExternalPort") === "4477")).toBe(true);
  });

  test("fails gracefully when no UPnP gateway responds or router refuses mapping", async () => {
    // Ephemeral closed/silent UDP port -> times out cleanly within budget.
    const silent = dgram.createSocket("udp4");
    await new Promise<void>((resolve) => silent.bind(0, "127.0.0.1", () => resolve()));
    const silentPort = silent.address().port;
    cleanups.push(() => {
      try {
        silent.close();
      } catch {
        // Ignore.
      }
    });
    const gw = await discoverGateway({ ssdpAddress: "127.0.0.1", ssdpPort: silentPort, bindAddress: "127.0.0.1", timeoutMs: 250 });
    expect(gw).toBeNull();

    const refused = await startMockRouter({ refuseAdd: true });
    const forwarder = createUpnpForwarder(() => {}, {
      ssdpAddress: "127.0.0.1",
      ssdpPort: refused.ssdpPort,
      bindAddress: "127.0.0.1",
      timeoutMs: 1000,
    });
    const res = await forwarder.map(4477, 4477, ["192.168.1.25"]);
    expect(res.ok).toBe(false);
    expect(res.externalAddress).toBeUndefined();

    // Direct SOAP helper calls also return false/null on refusal.
    const found = await discoverGateway({ ssdpAddress: "127.0.0.1", ssdpPort: refused.ssdpPort, bindAddress: "127.0.0.1", timeoutMs: 1000 });
    expect(found).not.toBeNull();
    expect(await addPortMapping(found!, { externalPort: 4477, internalPort: 4477, internalClient: "192.168.1.25", protocol: "TCP" })).toBe(false);
    expect(await deletePortMapping(found!, 4477, "TCP")).toBe(true);
    expect(await getExternalIp(found!)).toBe("198.51.100.42");
  });
});

describe("GameHost, Desktop API, and Host/Pause UI UPnP wiring", () => {
  let dom: FakeDom | null = null;
  afterEach(() => {
    dom?.restore();
    dom = null;
  });

  test("cleanHostSetup and cleanHostAnswer sanitize optional upnp and externalAddress fields", () => {
    expect(cleanHostSetup({ ...SETUP, upnp: true })?.upnp).toBe(true);
    expect(cleanHostSetup({ ...SETUP, upnp: false })?.upnp).toBe(false);
    expect(cleanHostSetup({ ...SETUP, upnp: "yes" as unknown as boolean })).toBeNull();

    expect(cleanHostAnswer({ ok: true, port: 4477, addresses: ["192.168.1.5"], token: "abc", externalAddress: "203.0.113.5", upnp: "mapped" })).toEqual({
      ok: true,
      port: 4477,
      addresses: ["192.168.1.5"],
      token: "abc",
      externalAddress: "203.0.113.5",
      upnp: "mapped",
    });
    expect(cleanHostAnswer({ ok: true, port: 4477, addresses: ["192.168.1.5"], token: "abc", upnp: "unavailable" })).toEqual({
      ok: true,
      port: 4477,
      addresses: ["192.168.1.5"],
      token: "abc",
      upnp: "unavailable",
    });
    expect(cleanHostAnswer({ ok: true, port: 4477, addresses: ["192.168.1.5"], token: "abc", externalAddress: "bad host!" })).toBeNull();
    expect(cleanHostAnswer({ ok: true, port: 4477, addresses: ["192.168.1.5"], token: "abc", upnp: "bogus" })).toBeNull();
  });

  test("GameHost maps ports when upnp=true, reports externalAddress, and deletes mappings on stop or crash", async () => {
    let releases = 0;
    const calls: { tcp: number; udp?: number }[] = [];
    const upnp: HostUpnp = {
      async map(tcpPort, udpPort) {
        calls.push({ tcp: tcpPort, udp: udpPort });
        return {
          ok: true,
          externalAddress: "198.51.100.7",
          release: async () => {
            releases++;
          },
        };
      },
    };
    const children: FakeChild[] = [];
    const host = new GameHost({
      program: "scrim-server",
      exists: () => true,
      spawn: () => {
        const c = new FakeChild();
        children.push(c);
        return c;
      },
      token: () => "tok-1",
      later: () => () => {},
      log: () => {},
      upnp,
    });

    const p1 = host.start(SETUP);
    await settled();
    children[0]!.write(`${listeningLine({ port: 4477, addresses: ["192.168.1.10"], udp: 4477 })}\n`);
    const ans1 = await p1;
    expect(ans1).toEqual({
      ok: true,
      port: 4477,
      addresses: ["192.168.1.10"],
      token: "tok-1",
      externalAddress: "198.51.100.7",
      upnp: "mapped",
    });
    expect(calls).toEqual([{ tcp: 4477, udp: 4477 }]);

    // Stopping host releases UPnP mappings.
    const stopping = host.stop();
    children[0]!.end(0);
    await stopping;
    expect(releases).toBe(1);

    // Hosting with upnp: false skips UPnP and returns upnp: "off".
    const p2 = host.start({ ...SETUP, upnp: false });
    await settled();
    children[1]!.write(`${listeningLine({ port: 4477, addresses: ["192.168.1.10"], udp: 4477 })}\n`);
    const ans2 = await p2;
    expect(ans2).toEqual({ ok: true, port: 4477, addresses: ["192.168.1.10"], token: "tok-1", upnp: "off" });
    expect(calls).toHaveLength(1);
    children[1]!.end(0);
    await settled();

    // Unexpected child exit also cleans up UPnP mappings.
    const p3 = host.start({ ...SETUP, upnp: true });
    await settled();
    children[2]!.write(`${listeningLine({ port: 4477, addresses: ["192.168.1.10"], udp: 4477 })}\n`);
    await p3;
    children[2]!.end(1);
    await settled();
    expect(releases).toBe(2);
  });

  test("Host UI offers Auto port-forward (UPnP) toggle (default on) and Pause HostingBlock renders/copies public ws://<ip>:<port>", () => {
    const tdm = menuGames().find((g) => g.id === "tdm")!;
    const draft = defaultHost(tdm);
    expect(draft.upnp).toBe(true);
    expect(hostRows(draft, tdm).find((r) => r.field === "upnp")).toMatchObject({ label: "Port forward", note: "auto UPnP", value: "On" });
    expect(hostSetup(draft, "Ada", tdm).setup?.upnp).toBe(true);

    const toggled = adjustHost(draft, "upnp", 1);
    expect(toggled.upnp).toBe(false);
    expect(hostRows(toggled, tdm).find((r) => r.field === "upnp")?.value).toBe("Off");
    expect(hostSetup(toggled, "Ada", tdm).setup?.upnp).toBe(false);

    const pub = publicAddress({ port: 4477, addresses: ["192.168.1.10"], externalAddress: "203.0.113.9", upnp: "mapped" });
    expect(pub).toBe("ws://203.0.113.9:4477");

    dom = installFakeDom();
    const pressed: number[] = [];
    const block = new HostingBlock(
      { addresses: ["192.168.1.10:4477"], port: 4477, publicAddress: pub!, upnp: "mapped" },
      { point: () => {}, press: (i) => pressed.push(i) },
    );
    const root = block.root as unknown as FakeElement;
    const rows = root.querySelectorAll(".pause-host-row") as unknown as FakeElement[];
    expect(rows.map((r) => r.dataset.address)).toEqual(["ws://203.0.113.9:4477", "192.168.1.10:4477"]);
    expect(rows[0]!.dataset.kind).toBe("public");
    expect(root.querySelector(".pause-host-note")!.textContent).toBe(internetNote(4477, "mapped"));
  });
});
