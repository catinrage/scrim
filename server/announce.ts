/**
 * What a server says to whoever started it (docs/plan M9: the desktop app
 * hosts a game by starting the server as a child — desktop/host.ts reads
 * this; a script that starts one may too): one line on its standard output
 * once it listens, and one when it could not — each a fixed word and a small
 * JSON object, so it is found among the log's own lines and read without
 * guessing at their wording.
 *
 *   scrim-server listening {"port":4477,"addresses":["192.168.1.20"],"udp":4477}
 *   scrim-server failed {"reason":"port","message":"Port 4477 is in use: …"}
 *
 * And the addresses a server can be given by (`reachAddresses`): this
 * machine's own on its networks, the ones a friend on the same network
 * types — never the loopback, which is only this machine's name for itself.
 *
 * Pure: no socket, no process. The desktop app's main process imports it, so
 * it imports nothing of the game.
 */

/** What a line of either kind starts with. */
export const LISTENING = "scrim-server listening ";
export const FAILED = "scrim-server failed ";

/** The server listens. */
export interface Listening {
  /** The port it listens on (the one asked for, or the one the system gave for 0). */
  readonly port: number;
  /** The addresses it can be given by, the likeliest first (`reachAddresses`): without the port. */
  readonly addresses: readonly string[];
  /** The UDP port of its datagram lane (server/udp-host.ts); 0 or absent: it has none. */
  readonly udp?: number;
}

/** Why a server did not start. */
export type FailedReason =
  /** The port is taken: another server, or another program, listens on it. */
  | "port"
  /** It could not listen for another reason (the address is not this machine's, the system would not let it). */
  | "listen"
  /** Its options were wrong. */
  | "config";

/** The server did not start: why, and in words whoever started it can show. */
export interface Failed {
  readonly reason: FailedReason;
  readonly message: string;
}

export const listeningLine = (said: Listening): string => `${LISTENING}${JSON.stringify({ port: said.port, addresses: said.addresses, ...(said.udp ? { udp: said.udp } : {}) })}`;
export const failedLine = (said: Failed): string => `${FAILED}${JSON.stringify({ reason: said.reason, message: said.message })}`;

/** The longest address and the most of them taken from a line, and the longest message: what is read is a child's word, held to a size. */
const ADDRESS_MAX = 64;
const ADDRESSES_MOST = 16;
const MESSAGE_MAX = 400;

const REASONS: readonly string[] = ["port", "listen", "config"];

/** What a line of a server's output says to whoever started it; null: a line of its log, or nothing that reads. */
export function readAnnounce(line: string): { readonly listening: Listening; readonly failed?: undefined } | { readonly failed: Failed; readonly listening?: undefined } | null {
  const text = line.trim();
  const kind = text.startsWith(LISTENING) ? LISTENING : text.startsWith(FAILED) ? FAILED : null;
  if (!kind) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(kind.length));
  } catch {
    return null;
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const said = raw as Record<string, unknown>;
  if (kind === LISTENING) {
    const { port, addresses } = said;
    if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535 || !Array.isArray(addresses)) return null;
    const list = addresses.filter((a): a is string => typeof a === "string" && a !== "" && a.length <= ADDRESS_MAX && !/\s/.test(a)).slice(0, ADDRESSES_MOST);
    const udp = said.udp;
    return { listening: { port, addresses: list, ...(typeof udp === "number" && Number.isInteger(udp) && udp >= 1 && udp <= 65535 ? { udp } : {}) } };
  }
  const { reason, message } = said;
  if (typeof reason !== "string" || !REASONS.includes(reason) || typeof message !== "string") return null;
  return { failed: { reason: reason as FailedReason, message: message.slice(0, MESSAGE_MAX) } };
}

/** A network interface's address, as the system lists it (node:os `networkInterfaces`, as far as this reads it). */
export interface InterfaceAddress {
  readonly address: string;
  readonly family: string | number;
  readonly internal: boolean;
}

/** An adapter that is a machine's own invention — a virtual switch, a tunnel to itself —: a friend on the network reaches nobody by it. */
const VIRTUAL = /^(?:vEthernet|VirtualBox|VMware|Hyper-V|docker|br-|veth|virbr|vboxnet|vmnet|WSL|Loopback|Bluetooth|utun)/i;
/** True when an OS network adapter name is a local virtual switch / container bridge / tunnel. */
export const isVirtualAdapter = (adapter: string): boolean => VIRTUAL.test(adapter);
/** A network its players made over the internet with a program of theirs: friends who are on it reach the machine by its address there. */
const OVERLAY = /^(?:tailscale|ZeroTier|Hamachi|Radmin)/i;
/** The rank from which an address is a virtual adapter's: one nobody else reaches. */
const UNREACHED = 100;

/**
 * How likely an address is the one to give, the lower the likelier: a home or office network's, then any other of the
 * machine's own, then a network its players made (`OVERLAY`), then the address a machine gives itself when nobody
 * gave it one — and, from `UNREACHED` on, the ones nobody else reaches.
 */
function rank(address: string, adapter: string): number {
  const where = VIRTUAL.test(adapter) ? UNREACHED : OVERLAY.test(adapter) ? 4 : 0;
  if (address.startsWith("192.168.")) return where;
  if (address.startsWith("10.")) return where + 1;
  if (/^172\.(?:1[6-9]|2\d|3[01])\./.test(address)) return where + 2;
  // (Link-local: two machines on one cable, with nobody to give them addresses.)
  if (address.startsWith("169.254.")) return where + 9;
  return where + 3;
}

const isV4 = (a: InterfaceAddress): boolean => a.family === "IPv4" || a.family === 4;

/**
 * The addresses a server that listens on `host` can be given by: `host` itself when it names one; for every
 * interface (`0.0.0.0`, the default), this machine's IPv4 addresses on its networks, the likeliest first, and never
 * the loopback. A virtual adapter's (a switch WSL or a virtual machine made: nobody else reaches it) is given only
 * when the machine has no other — its network may be behind one. None found (a machine on no network): the loopback,
 * which at least a second game on this machine can join.
 */
export function reachAddresses(host: string, interfaces: Readonly<Record<string, readonly InterfaceAddress[] | undefined>>): string[] {
  if (host !== "0.0.0.0" && host !== "::" && host !== "") return [host === "localhost" ? "127.0.0.1" : host];
  const found: { readonly address: string; readonly rank: number }[] = [];
  for (const [adapter, list] of Object.entries(interfaces)) {
    for (const a of list ?? []) if (isV4(a) && !a.internal && !found.some((f) => f.address === a.address)) found.push({ address: a.address, rank: rank(a.address, adapter) });
  }
  if (found.length === 0) return ["127.0.0.1"];
  const reached = found.filter((f) => f.rank < UNREACHED);
  // (A stable sort: adapters of one rank stay in the system's order.)
  return (reached.length > 0 ? reached : found).sort((a, b) => a.rank - b.rank).map((f) => f.address);
}

/** An address with its port, as a player types it: `192.168.1.20:4477` (an IPv6 one in brackets). */
export const withPort = (address: string, port: number): string => (address.includes(":") ? `[${address}]:${port}` : `${address}:${port}`);
