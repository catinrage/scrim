# Server maps

Joining first checks the protocol and gameplay content. A matching bundled map opens immediately. For a missing or
different version, `serverMap` checks the profile cache, then fetches `/maps/<mapHash in hex>.json` from the same
server and port over HTTP(S). The server advertises this endpoint in its hello (`ServerInfo.mapDownload`).

Map files are JSON `MapDef` data. Identity, hash, schema, materials, placements and geometry are validated before
the replica opens. A downloaded definition belongs to that match; it never changes the built-in registry. Map
downloads do not install scripts or introduce new item definitions. Protocol/gameplay content must still match.

Files are limited to 8 MiB and 1,048,576 tiles (2,048 on either side). Marker/placement counts are bounded before
parsing. Downloads time out after 60 seconds, can be cancelled, and never follow redirects. The game's page policy
permits HTTP(S) connections for these data downloads; executable content stays restricted to the game's own bundle.

`StoredMapCache` keeps validated bytes in the profile's `scrim-maps-v1` IndexedDB database, under their content hashes,
up to 32 files / 64 MiB. Old entries are evicted. Cache hits are revalidated; a corrupt entry is removed and fetched
again. A new hash fetches a new version. Unavailable storage falls back to memory and does not prevent joining.

The dedicated server serves only its current map. After `changelevel`, clients rejoin using its new hello/hash.
Behind a reverse proxy, forward `/maps/` on the same origin and port as the WebSocket.
