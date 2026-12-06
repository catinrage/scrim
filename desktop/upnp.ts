/**
 * Pure Node/Bun zero-dependency UPnP IGD (Internet Gateway Device) auto port-forwarding client
 * for hosted desktop games (`desktop/host.ts`).
 *
 * Flow:
 * 1. UDP SSDP M-SEARCH (`239.255.255.250:1900`) for InternetGatewayDevice:1, WANIPConnection:1,
 *    and WANPPPConnection:1 with a strict timeout (~2.5s).
 * 2. Bounded HTTP GET of the router's device description XML (max 128 KB, private/loopback IPv4
 *    only to prevent SSRF) and linear-time XML tag extraction (no regex DoS) for the control URL.
 * 3. SOAP 1.1 calls: `AddPortMapping` (TCP + optional UDP), `GetExternalIPAddress`, and
 *    `DeletePortMapping` on stop / app exit.
 *
 * Fails gracefully with `{ ok: false }` whenever the router does not support UPnP or times out.
 */
import * as dgram from "node:dgram";
import * as http from "node:http";
import { networkInterfaces } from "node:os";
import type { Log } from "./log";

export const SSDP_ADDRESS = "239.255.255.250";
export const SSDP_PORT = 1900;
/** Strict default timeout for discovery and SOAP calls (ms). */
export const UPNP_TIMEOUT_MS = 2500;
/** Shorter timeout for DeletePortMapping during shutdown so app exit never hangs (ms). */
export const UPNP_CLEANUP_TIMEOUT_MS = 1500;
/** Upper bound on SSDP packet size accepted (bytes). */
export const SSDP_MAX_BYTES = 8 * 1024;
/** Upper bound on device description / SOAP XML response size (bytes). */
export const XML_MAX_BYTES = 128 * 1024;
/** Default lease duration requested on AddPortMapping (seconds; falls back to 0 if router requires permanent). */
export const DEFAULT_LEASE_S = 3600;

export const SEARCH_TARGETS = [
  "urn:schemas-upnp-org:device:InternetGatewayDevice:1",
  "urn:schemas-upnp-org:service:WANIPConnection:1",
  "urn:schemas-upnp-org:service:WANPPPConnection:1",
] as const;

export const WAN_SERVICE_TYPES = [
  "urn:schemas-upnp-org:service:WANIPConnection:1",
  "urn:schemas-upnp-org:service:WANIPConnection:2",
  "urn:schemas-upnp-org:service:WANPPPConnection:1",
] as const;

export interface UpnpGateway {
  readonly location: string;
  readonly controlUrl: string;
  readonly serviceType: string;
}

export interface PortMapping {
  readonly externalPort: number;
  readonly internalPort: number;
  readonly internalClient: string;
  readonly protocol: "TCP" | "UDP";
  readonly description?: string;
  readonly leaseSeconds?: number;
}

export interface HttpResult {
  readonly status: number;
  readonly body: string;
}

export type HttpRequester = (
  url: string,
  opts: {
    readonly method: "GET" | "POST";
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: string;
    readonly timeoutMs: number;
    readonly maxBytes: number;
  },
) => Promise<HttpResult>;

export interface DiscoverOptions {
  readonly timeoutMs?: number;
  readonly ssdpAddress?: string;
  readonly ssdpPort?: number;
  readonly searchTargets?: readonly string[];
  readonly http?: HttpRequester;
  readonly bindAddress?: string;
}

export interface SoapOptions {
  readonly timeoutMs?: number;
  readonly http?: HttpRequester;
}

export interface UpnpMappingResult {
  readonly ok: boolean;
  readonly externalAddress?: string;
  readonly release: () => Promise<void>;
}

/** What `GameHost` (`desktop/host.ts`) asks of UPnP when hosting starts. */
export interface HostUpnp {
  map(tcpPort: number, udpPort: number | undefined, addresses: readonly string[]): Promise<UpnpMappingResult>;
}

// ------------------------------------------------------------------ IPv4 & URL validation

/** Strict IPv4 validation (four 0..255 decimal octets, no leading whitespace or extras). */
export function isValidIpv4(ip: string): boolean {
  if (typeof ip !== "string" || ip.length < 7 || ip.length > 15) return false;
  const parts = ip.split(".");
  if (parts.length !== 4) return false;
  for (const part of parts) {
    if (part.length === 0 || part.length > 3) return false;
    if (part.length > 1 && part[0] === "0") return false;
    let n = 0;
    for (let i = 0; i < part.length; i++) {
      const code = part.charCodeAt(i);
      if (code < 0x30 || code > 0x39) return false;
      n = n * 10 + (code - 0x30);
    }
    if (n > 255) return false;
  }
  return true;
}

/** True for RFC1918 private, link-local, or loopback IPv4 addresses (safe router/test targets). */
export function isPrivateOrLoopbackIpv4(ip: string): boolean {
  if (!isValidIpv4(ip)) return false;
  const [a, b] = ip.split(".").map(Number) as [number, number, number, number];
  if (a === 10 || a === 127) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

/** True for routable non-unspecified IPv4 addresses (rejects 0.0.0.0). */
export function isUsableExternalIpv4(ip: string): boolean {
  return isValidIpv4(ip) && ip !== "0.0.0.0" && !ip.startsWith("127.");
}

/** Validate a UPnP router HTTP URL: plain http://, no credentials, private/loopback IPv4 host. */
export function parseSafeRouterUrl(raw: string): URL | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 512) return null;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "http:" || u.username !== "" || u.password !== "") return null;
  if (!isPrivateOrLoopbackIpv4(u.hostname)) return null;
  return u;
}

// ------------------------------------------------------------------ SSDP & XML (bounded, linear-time)

/** Build an SSDP M-SEARCH datagram for search target `st`. */
export function buildSsdpSearch(st: string, mx = 2): Buffer {
  const payload = [
    "M-SEARCH * HTTP/1.1",
    "HOST: " + SSDP_ADDRESS + ":" + String(SSDP_PORT),
    'MAN: "ssdp:discover"',
    "MX: " + String(Math.max(1, Math.min(5, Math.floor(mx)))),
    "ST: " + st,
    "",
    "",
  ].join("\r\n");
  return Buffer.from(payload, "utf8");
}

/** Parse LOCATION and ST headers from an SSDP response packet (bounded, rejects unsafe URLs). */
export function parseSsdpResponse(text: string): { readonly location: string; readonly st?: string } | null {
  if (typeof text !== "string" || text.length === 0 || text.length > SSDP_MAX_BYTES) return null;
  const lines = text.split(/\r?\n/);
  let location: string | undefined;
  let st: string | undefined;
  for (let i = 0; i < lines.length && i < 64; i++) {
    const line = lines[i]!;
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    if (key === "location" && location === undefined) location = val;
    else if (key === "st" && st === undefined) st = val;
  }
  if (!location) return null;
  const safe = parseSafeRouterUrl(location);
  if (!safe) return null;
  return { location: safe.toString(), ...(st ? { st } : {}) };
}

/**
 * Linear-time XML element inner-text extractor for `<tag>...</tag>` (case-insensitive tag name,
 * handles optional namespace prefix like `<u:NewExternalIPAddress>` or attributes).
 * Never uses backtracking regexes.
 */
export function extractXmlTag(xml: string, tagName: string, start = 0, end = xml.length): string | null {
  if (xml.length > XML_MAX_BYTES) return null;
  const lower = xml.slice(start, end).toLowerCase();
  const target = tagName.toLowerCase();
  let pos = 0;
  while (pos < lower.length) {
    const open = lower.indexOf("<", pos);
    if (open < 0) return null;
    const closeBracket = lower.indexOf(">", open + 1);
    if (closeBracket < 0) return null;
    const header = lower.slice(open + 1, closeBracket).trim();
    if (!header.startsWith("/") && !header.startsWith("!") && !header.startsWith("?") && !header.endsWith("/")) {
      const spaceIdx = header.search(/[\s/]/);
      const fullTag = spaceIdx < 0 ? header : header.slice(0, spaceIdx);
      const colonIdx = fullTag.indexOf(":");
      const localTag = colonIdx < 0 ? fullTag : fullTag.slice(colonIdx + 1);
      if (localTag === target) {
        const contentStart = closeBracket + 1;
        // Find matching closing tag `</fullTag>` or `</localTag>`.
        let scan = contentStart;
        while (scan < lower.length) {
          const closeStart = lower.indexOf("</", scan);
          if (closeStart < 0) return null;
          const closeEnd = lower.indexOf(">", closeStart + 2);
          if (closeEnd < 0) return null;
          const endTag = lower.slice(closeStart + 2, closeEnd).trim();
          const endColon = endTag.indexOf(":");
          const endLocal = endColon < 0 ? endTag : endTag.slice(endColon + 1);
          if (endTag === fullTag || endLocal === target) {
            return xml.slice(start + contentStart, start + closeStart).trim();
          }
          scan = closeEnd + 1;
        }
        return null;
      }
    }
    pos = closeBracket + 1;
  }
  return null;
}

/** Extract WANIPConnection / WANPPPConnection control URL from a router description XML document. */
export function parseControlUrl(xml: string, baseUrl: string): { readonly controlUrl: string; readonly serviceType: string } | null {
  if (typeof xml !== "string" || xml.length === 0 || xml.length > XML_MAX_BYTES) return null;
  const base = parseSafeRouterUrl(baseUrl);
  if (!base) return null;
  const lower = xml.toLowerCase();
  let pos = 0;
  let servicesSeen = 0;
  while (pos < lower.length && servicesSeen < 128) {
    const svcStart = lower.indexOf("<service", pos);
    if (svcStart < 0) break;
    const nextChar = lower[svcStart + 8];
    if (nextChar !== ">" && nextChar !== " " && nextChar !== "\t" && nextChar !== "\r" && nextChar !== "\n") {
      pos = svcStart + 8;
      continue;
    }
    const svcEnd = lower.indexOf("</service>", svcStart);
    if (svcEnd < 0) break;
    servicesSeen++;
    const sliceStart = svcStart;
    const sliceEnd = svcEnd + 10;
    const serviceType = extractXmlTag(xml, "serviceType", sliceStart, sliceEnd);
    if (serviceType && (WAN_SERVICE_TYPES as readonly string[]).includes(serviceType)) {
      const controlRaw = extractXmlTag(xml, "controlURL", sliceStart, sliceEnd);
      if (controlRaw && controlRaw.length <= 256) {
        try {
          const resolved = new URL(controlRaw, base);
          // Enforce same host and HTTP protocol so malformed XML cannot redirect elsewhere.
          if (resolved.protocol === "http:" && resolved.hostname === base.hostname && resolved.username === "" && resolved.password === "") {
            return { controlUrl: resolved.toString(), serviceType };
          }
        } catch {
          // Ignore malformed controlURL.
        }
      }
    }
    pos = sliceEnd;
  }
  return null;
}

/** Extract external IPv4 address from a `GetExternalIPAddressResponse` SOAP XML body. */
export function parseExternalIpResponse(xml: string): string | null {
  if (typeof xml !== "string" || xml.length === 0 || xml.length > XML_MAX_BYTES) return null;
  const raw = extractXmlTag(xml, "NewExternalIPAddress");
  if (!raw) return null;
  return isValidIpv4(raw) && raw !== "0.0.0.0" ? raw : null;
}

function escapeXml(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]!;
    if (ch === "&") out += "&amp;";
    else if (ch === "<") out += "&lt;";
    else if (ch === ">") out += "&gt;";
    else if (ch === '"') out += "&quot;";
    else if (ch === "'") out += "&apos;";
    else out += ch;
  }
  return out;
}

/** Build a SOAP 1.1 XML envelope for a UPnP IGD action. */
export function buildSoapEnvelope(serviceType: string, action: string, args: Readonly<Record<string, string | number>>): string {
  const fields = Object.entries(args)
    .map(([k, v]) => `<${k}>${escapeXml(String(v))}</${k}>`)
    .join("");
  return (
    `<?xml version="1.0"?>` +
    `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">` +
    `<s:Body><u:${action} xmlns:u="${escapeXml(serviceType)}">${fields}</u:${action}></s:Body>` +
    `</s:Envelope>`
  );
}

// ------------------------------------------------------------------ Bounded HTTP transport

/** Bounded HTTP GET/POST using `node:http`, with strict timeout and response byte cap. */
export function nodeHttpRequest(
  url: string,
  opts: {
    readonly method: "GET" | "POST";
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: string;
    readonly timeoutMs: number;
    readonly maxBytes: number;
  },
): Promise<HttpResult> {
  return new Promise<HttpResult>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const req = http.request(url, { method: opts.method, headers: opts.headers }, (res) => {
      const chunks: Buffer[] = [];
      let total = 0;
      res.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total > opts.maxBytes) {
          req.destroy();
          finish(() => reject(new Error("UPnP response exceeded size cap")));
          return;
        }
        chunks.push(chunk);
      });
      res.on("end", () => {
        finish(() => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
      });
      res.on("error", (err) => finish(() => reject(err)));
    });
    const timer = setTimeout(() => {
      req.destroy();
      finish(() => reject(new Error("UPnP HTTP timeout")));
    }, opts.timeoutMs);
    req.on("error", (err) => finish(() => reject(err)));
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

// ------------------------------------------------------------------ Discovery & SOAP actions

/** Discover a UPnP IGD gateway via SSDP M-SEARCH and XML description lookup. Returns null on timeout/unavailability. */
export async function discoverGateway(opts: DiscoverOptions = {}): Promise<UpnpGateway | null> {
  const timeoutMs = Math.max(200, Math.min(10_000, opts.timeoutMs ?? UPNP_TIMEOUT_MS));
  const ssdpAddress = opts.ssdpAddress ?? SSDP_ADDRESS;
  const ssdpPort = opts.ssdpPort ?? SSDP_PORT;
  const targets = opts.searchTargets ?? SEARCH_TARGETS;
  const requester = opts.http ?? nodeHttpRequest;
  const deadline = Date.now() + timeoutMs;

  return new Promise<UpnpGateway | null>((resolve) => {
    let done = false;
    const seen = new Set<string>();
    const socket = dgram.createSocket({ type: "udp4", reuseAddr: true });

    const finish = (gateway: UpnpGateway | null): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // Already closed.
      }
      resolve(gateway);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);

    socket.on("error", () => finish(null));
    socket.on("message", (msg) => {
      if (done || msg.length > SSDP_MAX_BYTES) return;
      const parsed = parseSsdpResponse(msg.toString("utf8"));
      if (!parsed || seen.has(parsed.location) || seen.size >= 8) return;
      seen.add(parsed.location);
      const remaining = Math.max(150, deadline - Date.now());
      void requester(parsed.location, { method: "GET", timeoutMs: remaining, maxBytes: XML_MAX_BYTES })
        .then((res) => {
          if (done || res.status < 200 || res.status >= 300) return;
          const ctrl = parseControlUrl(res.body, parsed.location);
          if (ctrl) finish({ location: parsed.location, controlUrl: ctrl.controlUrl, serviceType: ctrl.serviceType });
        })
        .catch(() => {
          // Try any other responding gateway until timeout.
        });
    });

    socket.bind(0, opts.bindAddress ?? "0.0.0.0", () => {
      if (done) return;
      for (const st of targets) {
        const packet = buildSsdpSearch(st);
        socket.send(packet, ssdpPort, ssdpAddress, () => {
          // Ignore individual send errors; timeout resolves null.
        });
      }
    });
  });
}

async function soapCall(
  gateway: UpnpGateway,
  action: string,
  args: Readonly<Record<string, string | number>>,
  opts: SoapOptions = {},
): Promise<HttpResult | null> {
  const requester = opts.http ?? nodeHttpRequest;
  const timeoutMs = Math.max(200, Math.min(10_000, opts.timeoutMs ?? UPNP_TIMEOUT_MS));
  const body = buildSoapEnvelope(gateway.serviceType, action, args);
  try {
    return await requester(gateway.controlUrl, {
      method: "POST",
      headers: {
        "Content-Type": 'text/xml; charset="utf-8"',
        "Content-Length": String(Buffer.byteLength(body, "utf8")),
        SOAPAction: `"${gateway.serviceType}#${action}"`,
        Connection: "close",
      },
      body,
      timeoutMs,
      maxBytes: XML_MAX_BYTES,
    });
  } catch {
    return null;
  }
}

/** Query the gateway's external IPv4 address via `GetExternalIPAddress`. */
export async function getExternalIp(gateway: UpnpGateway, opts: SoapOptions = {}): Promise<string | null> {
  const res = await soapCall(gateway, "GetExternalIPAddress", {}, opts);
  if (!res || res.status < 200 || res.status >= 300) return null;
  return parseExternalIpResponse(res.body);
}

/** Request a port mapping via `AddPortMapping`. Retries once with lease 0 if router requires permanent leases (code 725). */
export async function addPortMapping(gateway: UpnpGateway, mapping: PortMapping, opts: SoapOptions = {}): Promise<boolean> {
  const baseArgs = {
    NewRemoteHost: "",
    NewExternalPort: mapping.externalPort,
    NewProtocol: mapping.protocol,
    NewInternalPort: mapping.internalPort,
    NewInternalClient: mapping.internalClient,
    NewEnabled: 1,
    NewPortMappingDescription: mapping.description ?? "Scrim",
    NewLeaseDuration: mapping.leaseSeconds ?? DEFAULT_LEASE_S,
  };
  const first = await soapCall(gateway, "AddPortMapping", baseArgs, opts);
  if (first && first.status >= 200 && first.status < 300) return true;
  if (first && first.status === 500 && baseArgs.NewLeaseDuration !== 0 && extractXmlTag(first.body, "errorCode") === "725") {
    const retry = await soapCall(gateway, "AddPortMapping", { ...baseArgs, NewLeaseDuration: 0 }, opts);
    return retry !== null && retry.status >= 200 && retry.status < 300;
  }
  return false;
}

/** Remove an active port mapping via `DeletePortMapping`. */
export async function deletePortMapping(
  gateway: UpnpGateway,
  externalPort: number,
  protocol: "TCP" | "UDP",
  opts: SoapOptions = {},
): Promise<boolean> {
  const res = await soapCall(
    gateway,
    "DeletePortMapping",
    {
      NewRemoteHost: "",
      NewExternalPort: externalPort,
      NewProtocol: protocol,
    },
    { timeoutMs: opts.timeoutMs ?? UPNP_CLEANUP_TIMEOUT_MS, http: opts.http },
  );
  return res !== null && res.status >= 200 && res.status < 300;
}

/** Pick the best LAN IPv4 address for the internal client field of `AddPortMapping`. */
export function pickLanAddress(addresses: readonly string[]): string | null {
  for (const addr of addresses) {
    if (isPrivateOrLoopbackIpv4(addr) && !addr.startsWith("127.")) return addr;
  }
  const ifaces = networkInterfaces();
  for (const list of Object.values(ifaces)) {
    for (const a of list ?? []) {
      if ((a.family === "IPv4" || (a.family as unknown) === 4) && !a.internal && isPrivateOrLoopbackIpv4(a.address)) {
        return a.address;
      }
    }
  }
  for (const addr of addresses) {
    if (isValidIpv4(addr)) return addr;
  }
  return null;
}

/**
 * Create a `HostUpnp` adapter for `desktop/host.ts` that discovers the local router,
 * forwards TCP (WebSocket) and optional UDP (datagram lane) ports, queries the public IP,
 * and returns an idempotent `release()` callback that removes all created mappings.
 */
export function createUpnpForwarder(log: Log, opts: DiscoverOptions = {}): HostUpnp {
  const soapOpts: SoapOptions = { timeoutMs: opts.timeoutMs ?? UPNP_TIMEOUT_MS, ...(opts.http ? { http: opts.http } : {}) };
  const cleanupOpts: SoapOptions = { timeoutMs: Math.min(UPNP_CLEANUP_TIMEOUT_MS, opts.timeoutMs ?? UPNP_CLEANUP_TIMEOUT_MS), ...(opts.http ? { http: opts.http } : {}) };
  return {
    async map(tcpPort: number, udpPort: number | undefined, addresses: readonly string[]): Promise<UpnpMappingResult> {
      const noop = async (): Promise<void> => {};
      const localIp = pickLanAddress(addresses);
      if (!localIp) {
        log("upnp: no local IPv4 address found; skipping");
        return { ok: false, release: noop };
      }
      const gateway = await discoverGateway(opts);
      if (!gateway) {
        log("upnp: no UPnP gateway found on network");
        return { ok: false, release: noop };
      }
      const mapped: { readonly port: number; readonly protocol: "TCP" | "UDP" }[] = [];
      const tcpOk = await addPortMapping(gateway, { externalPort: tcpPort, internalPort: tcpPort, internalClient: localIp, protocol: "TCP", description: "Scrim (TCP)" }, soapOpts);
      if (!tcpOk) {
        log(`upnp: router refused TCP port mapping for ${tcpPort}`);
        return { ok: false, release: noop };
      }
      mapped.push({ port: tcpPort, protocol: "TCP" });
      if (udpPort !== undefined && udpPort >= 1024 && udpPort <= 65535) {
        const udpOk = await addPortMapping(gateway, { externalPort: udpPort, internalPort: udpPort, internalClient: localIp, protocol: "UDP", description: "Scrim (UDP)" }, soapOpts);
        if (udpOk) mapped.push({ port: udpPort, protocol: "UDP" });
        else log(`upnp: UDP port ${udpPort} mapping unavailable (TCP still mapped)`);
      }
      const externalIp = await getExternalIp(gateway, soapOpts);
      let released = false;
      const release = async (): Promise<void> => {
        if (released) return;
        released = true;
        await Promise.all(mapped.map((m) => deletePortMapping(gateway, m.port, m.protocol, cleanupOpts).catch(() => false)));
        log(`upnp: released ${mapped.map((m) => `${m.protocol}/${m.port}`).join(", ")}`);
      };
      if (!externalIp) {
        log("upnp: mapped port but could not read external IP address");
        await release();
        return { ok: false, release: noop };
      }
      log(`upnp: mapped ${mapped.map((m) => `${m.protocol}/${m.port}`).join(", ")} -> ${externalIp}:${tcpPort}`);
      return { ok: true, externalAddress: externalIp, release };
    },
  };
}
