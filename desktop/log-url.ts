/**
 * A page's address as the app's log holds it (docs/plan track S). The log
 * keeps addresses whole — the query says which match a run was asked for —
 * but for what is a secret in one: the admin token a player gives to run a
 * server elsewhere (`?join=…&admin=…`: src/client/url-options.ts) is that
 * server's word, and no log's. (A game hosted from the app has its token by
 * another way, never in an address: desktop/host.ts.)
 */

/** The admin token's option, with its value: in the query, at its start or after another option. */
const SECRET = /([?&]admin=)[^&#]*/gi;

/** `url` for the log: as it is, the admin token's value left out. */
export const urlForLog = (url: string): string => url.replace(SECRET, "$1…");
