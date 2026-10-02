/**
 * A line of a server's log (docs/plan track S). The log is read line by line
 * — by a person, and by whoever started the server (the desktop app follows a
 * hosted game's output: desktop/host.ts, server/announce.ts) — and it holds
 * what clients said: the words a link closed with, the page that opened a
 * socket, what an error named. Nothing a client says may end a line, begin
 * another, or make one as long as it likes.
 */

/** Characters that end a line or draw nothing: the C0 and C1 controls, and the two separators a text reader breaks at. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g;

/** `text` as part of one log line: each run of control characters (a line's end among them) is a space, and it is cut at `most` characters. */
export function oneLine(text: string, most = 160): string {
  const flat = text.replace(CONTROL, " ");
  return flat.length > most ? `${flat.slice(0, most)}…` : flat;
}
