/**
 * A record made at run time, as an engine reads it quickly.
 *
 * V8 — the desktop app's engine — keeps an object whose keys were set one by one, by names it is handed at run time
 * (`o[k] = v`), as a dictionary once it has more than a dozen or so: every read of a field is then a look-up, 9 ns
 * where a field of an ordinary object takes half of one. A soldier has seventy-six, and everything a client draws,
 * hears and shows of one reads them. A copy made by a spread is an ordinary object again (all such copies of one
 * shape share it), and stays one: a patch only sets fields the record has.
 *
 * JavaScriptCore keeps such an object ordinary up to a hundred-odd keys, and a spread costs it one copy: nothing is
 * lost there.
 *
 * So whatever makes a record a client will keep — the copy a shadow hands out (net/delta.ts `plainOf`), the wire's
 * reader (net/wire/unpack-values.ts) — ends with `fast`. tests/net-wire-engines.test.ts asks V8 itself.
 */

/** With more keys than this, an object filled key by key is copied once (V8's own bound is a few more). */
const KEYS_MOST = 12;

/** `record`, which was filled key by key with `keys` keys, as an object that is quick to read. */
export const fast = <T extends object>(record: T, keys: number): T => (keys > KEYS_MOST ? { ...record } : record);
