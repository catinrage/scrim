/**
 * A server's address, as a player types it and as a socket takes it
 * (docs/plan D21: players connect by address). What is typed may leave out
 * what can be guessed: `192.168.1.20`, `my-host:4500`, `ws://my-host` and
 * `http://my-host:4477/` all name a server; `serverUrl` makes the socket's
 * URL of each (`ws://192.168.1.20:4477`), or null for what names none.
 */

/** The port a server listens on, and a client knocks at, when nobody says another. */
export const DEFAULT_PORT = 4477;

/** The longest address taken (characters). */
export const ADDRESS_MAX = 200;

/**
 * The socket's URL for what a player typed (see the header): `ws://` unless it says `wss://` (or `https://`), the
 * default port unless it names one (a `wss` address keeps its scheme's own). Null: not an address.
 */
export function serverUrl(typed: string): string | null {
  const text = typed.trim();
  if (text === "" || text.length > ADDRESS_MAX || /\s/.test(text)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `ws://${text}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol === "http:") url.protocol = "ws:";
  else if (url.protocol === "https:") url.protocol = "wss:";
  if ((url.protocol !== "ws:" && url.protocol !== "wss:") || url.hostname === "" || url.username !== "" || url.password !== "") return null;
  if (url.port === "" && url.protocol === "ws:") url.port = String(DEFAULT_PORT);
  url.hash = "";
  const out = url.toString();
  return url.pathname === "/" && url.search === "" ? out.replace(/\/$/, "") : out;
}

/** An address as it is shown: its host and port, without the scheme a plain one has (`my-host:4477`; a `wss` one keeps its scheme). */
export function shownAddress(url: string): string {
  return url.replace(/^ws:\/\//, "");
}
