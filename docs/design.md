# Meeting Finder design

## Request to result

CLI and HTTP adapters decode JSON into the same Blood request records. Field validation returns typed problems with paths into the supplied object. Resolution expands each source in declaration order, normalizes identities and applies the precedence in [F02](../SPEC.md). The provider layer caches the active identity only for the current operation. An incomplete source fails the whole resolution.

Search validates the resolved audience and window before querying calendars. Calendar IDs are deduplicated across participants. The query includes the requested buffer on both sides. Missing or malformed individual evidence marks the calendar unknown and retains known busy blocks. A failed query or incomplete coverage window aborts the operation.

The application reads the clock after gathering calendar evidence. [Civil time](../native/civil.blood) converts dates, shifts and breaks to instants using the operating system's zone rules. A fold selects the earlier instant. A gap uses the pre-transition offset, advancing through the gap. Candidate spacing and duration stay in elapsed time.

The [engine](../src/search/engine/rules/) works in nanoseconds relative to the search start. It ranks valid intervals and keeps blocked alternatives separate. [Presentation](../native/explanations.blood) maps selected choices back to participants, UTC intervals, local times and explanations. The browser and CLI receive the same evidence.

## Provider lifetime

The live adapter constructs arguments from a closed set of read operations. Credentials, Google transport and access checks remain in `gws`. The process belongs to the active request. Its stdin is closed, both output pipes are drained with independent byte caps, and an abort guard terminates the child on all exit paths. The retry loop checks cancellation during backoff. Only classified transient failures retry. Raw stderr stays local to the classifier.

[The listener](../native/listener.blood) uses Blood's HTTP connection parser and router. It polls loopback sockets, bounds open connections and deadlines, and serves one request per connection. While provider work is running, the cancellation layer checks the peer and shutdown signals. This design favors predictable cleanup and limits the server to one active provider operation. A private HTTPS proxy must terminate TLS and match the configured origin.

## Browser boundaries

The editor loads configuration and resolves an audience without searching. A source change marks the list stale. Re-resolving replaces manual list edits. Searches and downloads use a resolved snapshot containing meeting rules and participants. The editor ignores completions that no longer match the pending revision. Blood requests cancellation through `Cmds.fetch_abort`. No browser storage is used.

Blood renders HTML and escapes user and provider text. The browser formats marked instants through its locale and timezone database. Copy buttons exist only on valid candidates. The public demonstration mounts the same island with a fixed clock, UTC and synthetic services. Both surfaces share [one module](adr/0008-native-application.md) with zero host imports. The server embeds it alongside assets and discovery files at build time. Vercel builds only the static demonstration under a policy that forbids connections.

## Wire compatibility

The checked-in [contracts](../contracts/) preserve the previous application's JSON Schema, OpenAPI description and discovery material. They are published descriptions. Executable validation lives in Blood. A wire change must cover the affected contract files, request or response types and black-box examples together. See [ADR 0008](adr/0008-native-application.md).
