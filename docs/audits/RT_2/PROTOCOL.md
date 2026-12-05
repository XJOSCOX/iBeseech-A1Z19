# RT.2 Wire Contract for RT.3

Endpoint GET /auth/realtime, exact subprotocol ibeseech.rt.v1, native Authorization Bearer, WSS on approved hosted origins. Loopback development fixtures use WS. Browser-origin upgrades are denied. Credentials are never sent in paths, query parameters, frames or logs. REST remains authoritative after reconnect and for every business read and mutation.

| Direction and type | Additional envelope fields and behavior |
|---|---|
| Server control welcome | at is UTC. Client subscribes within five seconds. |
| Client control subscribe | v=1, kind=control, type=subscribe, scope=sync or account, and optional opaque cursor obtained from a previous server ack. Scope has no user-selected recipient. |
| Server control subscribed | scope, stream and epoch. Handles are connection-local and epoch changes on subscription. |
| Client control unsubscribe | stream. |
| Client control ack | stream, epoch and decimal-string revision. Must be monotonic and no greater than the contiguous revision sent on that subscription. |
| Server control ack | stream, epoch, revision and opaque cursor, bounded to acknowledged progress, same session and same scope. Maximum 15-minute process-local checkpoint lifetime. Missed or moved cursors fall back to protected REST. |
| Server control resync.required | stream and epoch. Re-read authoritative REST. A signal without revision is an ordinary invalidation. A signal with revision is a durable snapshot boundary. The server keeps the handle and pauses durable frames until the client completes the snapshot. |
| Client control sync.complete | stream, epoch and the exact decimal-string boundary revision from resync.required. Send this only after the authoritative REST load requested by that signal succeeds. The server acknowledges completion with a cursor and resumes ordered delivery after that boundary. |
| Server control error / retry | Generic code invalid-command, or bounded afterSeconds. These frames may be omitted by the network. Apply close or HTTP recovery when absent. |
| Server event account.changed | id, at, stream, epoch, revision, payload {}. Durable receipt metadata only, with stable event IDs and per-scope order. |
| Server event scope.temporary | id, at, expiresAt, stream, epoch, payload {}. Best effort and no ACK. |

For a new account subscription, an unknown or expired process cursor, or a missing retained revision, the server obtains the published high-water mark from the authorized database scan. Treat the returned boundary as the position **before** the REST snapshot and apply the REST result before sending sync.complete. The server does not issue a cursor for the paused state. In-flight ACKs for earlier frames do not advance the pending boundary. After sync.complete, replay can repeat changes already represented in the REST snapshot, so keep receipt handling idempotent by stable event ID or stream revision. If the retained tail gaps again, apply the newest boundary. The durable watermark survives gateway restart and removal of every expired receipt. The sync scope continues to issue coalesced ordinary invalidations without this handshake.

Upgrades queue behind scheduled work only within the existing five-second handshake budget and a 16-upgrade cap. An expired queue entry is refused with HTTP 503 and Retry-After. A genuinely live competing session owner is still refused by protected fencing. Honor Retry-After and reconnect with jitter. The active socket scan is one batched query each second, independent of peer count. Empty worker claims back off to 30 seconds even with connected peers. Lease scanning stops with no open peers. Shutdown gives peers up to 750 ms for close acknowledgement, then forcibly terminates those still open.

Default message is JSON UTF-8 text. Existing transport rejects malformed, unknown, unauthorized or extra fields. HTTP 401 means credentials must be checked through REST. HTTP 403 means invalid ingress, browser origin or protocol; 404 means unavailable endpoint; 429 or 503 can carry a bounded Retry-After. Application close 4401 indicates socket session unavailable, 4409 indicates resync (including slow consumer), 4429 indicates throttle, 1001 indicates drain, 1002 indicates invalid command and 1009 indicates oversized input. 1011 indicates a dependency failure. Transport failure alone does not revoke credentials. Preserve D269 presence, Android foreground custody and D342 media leases. No socket subscription currently names another member or carries stored content.

Use session-bound Android connection ownership, replacement after current credential rotation, close in background, bounded exponential reconnect and REST recovery on gap/unknown version/device changes. Never infer location, eligibility, privacy or visibility from an event. RT.4 will attach committed effective Dating location changes and Discovery-specific routing after D348 acceptance. [Accepted protocol and threat model](../../RT_1_PROTOCOL.md)
