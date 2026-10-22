# HTTP from custom game servers (SDK 1.8.0)

Custom game code can send HTTP requests to your backend, load JSON profiles, or POST match results. Requests run
asynchronously on the dedicated or desktop-hosted **Bun server**, without blocking simulation ticks. Clients do not
make these requests. No dependency is required in a custom game.

```ts
import { fetch, onFetch, command, player } from "scrim";
onFetch("profile", (response, playerId) => {
  if (!response.ok) return; // error: network/policy/timeout, or inspect status for HTTP errors
  const profile = response.json<{ coins: number }>();
  player(Number(playerId))?.data.set("coins", profile.coins);
});
command("!profile", (who) => {
  if (who) fetch("https://api.example.com/profile?name=" + encodeURIComponent(who.name), "profile", {
    headers: { Authorization: "Bearer YOUR_SERVICE_TOKEN" }, timeoutMs: 5000,
  }, who.id);
});
```

`fetch(url, callbackName, options?, data?)` returns a numeric request id. Register `onFetch(name, fn)` at module top
level, like a named `timer`: callbacks must be present when the script is recreated for replay/seek. Options include
`method` (GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS), string headers, a string body, and `timeoutMs`. GET/HEAD cannot
carry a body. `cancelFetch(id)` aborts a pending request and suppresses its callback; it returns whether it was pending.
This API uses named callbacks instead of browser Promises/Request/Response objects so outstanding requests survive
snapshots. Top-level await on a network request is not supported.

Callbacks receive `{ ok, status, statusText, url, headers, body, error, json() }` and the copied `data`. `body` is buffered
UTF-8 text; `json<T>()` parses it synchronously and throws for invalid JSON. Status 0 plus an error string means a policy,
network, timeout or response-limit failure. Ordinary HTTP errors (404/500 etc.) keep their status/body, with `ok: false`
and `error: null`. Response Set-Cookie headers are omitted; there is no ambient cookie jar. TLS checks stay enabled.
Redirects are returned as 3xx responses and are **never followed**, including redirects to another allowed origin.
The server's HTTP proxy environment, if any, is operator configuration; scripts cannot supply proxy/TLS/socket options.

## Operator permissions

Create `script-http.json` in the server's **working directory** (the desktop-hosted server's profile folder). It maps
script ids to exact allowed origins, including scheme and port. Missing/malformed configuration denies all outbound
HTTP. Malformed configuration is logged; edit permissions and restart your server to reload them.

```json
{
  "fetch-profile": ["http://127.0.0.1:8080"],
  "your-game": ["https://api.example.com"]
}
```

Origins grant the whole service, not individual paths. There are no wildcard permissions or automatic permissions
for another script id. Only HTTP(S) URLs are accepted; embedded URL credentials, fragments and script-supplied Host,
Content-Length, connection/proxy/transfer headers are refused. An allowlisted local/private origin is intentionally
reachable (for your own backend); choose origins you trust. Scripts cannot follow a redirect around the grant.
Permission files are server-owned, never downloaded from clients. The script id is the loader's normalized filename
without extension, as for SQLite. Names/ids in the demo are not account authentication.

## Replay, lifetime and limits

Requests are normalized and recorded in bounded external script input (`ScriptRef.input.http`). Responses, including
errors, are recorded there too; their arrival becomes a tick-stamped `fetch:done` script action containing only the
request id. The action invokes the named callback in a writable simulation turn. Pending callback names, context and
request cursor live in the script's **server-only** host state, which is hashed and snapshotted. Replay/seek recreates
callbacks, consumes the same requests and replays response actions. Its resolver forcibly removes live HTTP clients:
playback never sends HTTP, including POSTs. Replays exported before a request finishes remain immutable.

Cancel/unload/disable, failed script initialization, host close and match replacement abort outstanding work and suppress
late callbacks. A cancelled request never invokes its response callback. A script throw follows the normal error policy;
a callback that throws counts as a script failure. Neither cancellation nor script failure can undo work already done
by the remote backend. There are no application retries: use server-validated authentication and idempotency keys for
important writes. Keep callback context in `data` or stores; closures created after initialization are not snapshotted.

Limits per script attachment/match: four pending requests, 256 requests, and a 900,000-character replay input budget,
with space reserved for every pending response before a request starts. Request JSON: 32,768 characters; URL: 2,048
characters; body: 16 KiB UTF-8; context: 2,048 JSON characters; headers: 32 / 4,096 JSON characters. Response body:
16 KiB after decompression, headers: 4,096 JSON characters, complete result: 24,000 JSON characters. Default timeout:
5 seconds; configurable from 1 to 10,000 ms, including reading the body. Size/transport failures produce a bounded error
response instead of silently truncating data. Invalid requests and exhausted quotas throw synchronously.

Available on dedicated servers and the Bun server used by desktop Host a game (including compiled Windows/Linux
servers). Browser and desktop renderer single-player return an asynchronous unavailable response; join/host a Bun
server for network-enabled custom games. Browser/desktop replay playback needs no network service.

## Working demo

1. Run `bun examples/http-demo-backend.ts` (loopback port 8080).
2. Grant `fetch-profile` the origin `http://127.0.0.1:8080` in `script-http.json` as above.
3. Run `bun run server --mode=dm --map=dust-yard --script=examples/scripts/fetch-profile.ts`.
4. Join and type `!profile` for GET/JSON, or `!submit` to POST your result.

Server request headers, URLs, bodies and responses are embedded in its replay inputs, as with SQLite results and saved
stores. Treat these replays as private if requests contain credentials or player data; do not put a privileged token
in an openly distributed script.
