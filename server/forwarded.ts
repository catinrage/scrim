/**
 * Where a client really comes from, behind a proxy its operator trusts (docs/plan M9, track S): a server behind a
 * reverse proxy (a TLS front, a tunnel) sees every socket come from the proxy, so a ban or an rcon lock-out keyed on
 * that address would hit everyone at once. With `--trusted-proxy=ADDRESS` a socket from that address alone is taken to
 * be from the address the proxy says (`X-Forwarded-For`: the last entry, the one that proxy added); a header from
 * anyone else is a client's own word, and ignored. Pure.
 */

/** What an address of the internet looks like (v4, or v6's hex and colons): nothing else a header says is taken. */
const ADDRESS = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}(?::\d{1,3}(?:\.\d{1,3}){3})?)$/i;

/** An address as it is compared: v4 written in v6 (`::ffff:1.2.3.4`) is the v4 it holds; lower case. */
export const plainAddress = (address: string): string => {
  const a = address.trim().toLowerCase();
  return a.startsWith("::ffff:") && a.slice(7).includes(".") ? a.slice(7) : a;
};

/**
 * The address a socket from `socket` is taken to be from: the last address of `forwardedFor` (the header's value; null:
 * none) when `socket` is `trusted` (the proxy's address; "": none) and that entry is an address — else the socket's own.
 */
export function clientAddress(socket: string, forwardedFor: string | null, trusted: string): string {
  if (trusted === "" || forwardedFor === null || plainAddress(socket) !== plainAddress(trusted)) return socket;
  const last = forwardedFor.split(",").at(-1)?.trim() ?? "";
  return last.length <= 45 && ADDRESS.test(last) ? plainAddress(last) : socket;
}
