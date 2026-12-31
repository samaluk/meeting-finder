# ADR 0008 · Native application and separate browser modules

Accepted for the local rewrite in [issue 20](https://github.com/samaluk/meeting-finder/issues/20). This supersedes the Effect, Bun and standalone engine transport choices in ADRs 0002–0007 while retaining their domain rules, boundaries and hosting constraints.

## Decision

Build the CLI and loopback server as one executable using Blood 0.0.22. Call the existing scheduling library directly. Compose directory, availability, timezone and clock services at the edges. Keep account access in the installed Google Workspace CLI and TLS in the trusted proxy.

Use separate Blood WebAssembly entry points for the local editor and public demo. Commit the generated modules so native installation can bundle the editor without Node, and static hosting can build the site without a Blood compiler. The repository check rebuilds both modules and compares their bytes. Browser code outside Blood handles browser APIs.

## Consequences

Distribution is a platform-specific executable plus system tzdata. Live reads additionally need `gws`. The local server serializes provider work and cancels the child on disconnect or shutdown. The generated public contract files need deliberate updates alongside changes to the Blood records. The previous implementation remains available in Git for comparisons. No hosting service or production credential is required to run the synthetic test suite.

## Amendment for [issue 30](https://github.com/samaluk/meeting-finder/issues/30)

Blood 0.0.25 ships a browser surface for Blood UI. Both entry points now use the same editor, participant controls and clipboard state machine. Building them separately duplicated the UI runtime, so the server and Vercel bundle the same checked, zero-import module. Only the loopback page supplies HTTP and download effects.

Keep `ui` and `ui.web` in the browser package. A direct dependency from `finder` would link desktop windowing code into the CLI. The browser layer routes presses through `ui.web.Surface` and reads the resulting accessible labels and checked or selected states. Blood renders those controls as semantic HTML so the browser can manage focus, input methods, text selection and responsive layout. The installation textarea ships in the static HTML and remains available even if scripts fail to load.

## Amendment for [issue 32](https://github.com/samaluk/meeting-finder/issues/32)

Pin [blood-web at 49f7dca](https://github.com/anomalyco/blood-web/tree/49f7dca595840836a4edbdd2894113de9f5e3cd0). Both pages mount a `web.IslandHost`. Blood turns the existing escaped, single-quoted control markup into `web.View` nodes, binds actions and updates live form properties. The reconciler preserves native focus, selection, scroll and disclosure state. A numeric input can temporarily be empty while its parsed value is zero. The view uses the current edit string for that input. The editor passes its revision as the request ID to `Cmds.fetch`, aborts superseded requests and rejects stale replies.

The [builder](../../site/build.blood) uses `web_build.Site` with raw files to keep relative module imports and the CSP-safe boot path intact. Vercel copies only the corresponding committed inputs. CI compares the two outputs. The bundled module contains no host imports. Its generated JavaScript export carries base64 bytes.

## Amendment for [issue 40](https://github.com/samaluk/meeting-finder/issues/40)

Both pages use [Blood Web v4 at 6c5bf35](https://github.com/anomalyco/blood-web/tree/6c5bf35a295272aa863b7b6f11ff21ebdbd56eaa) on Blood 0.0.28. The shared module exports `bw_call` through `dispatch_all_prod`. The editor subscribes only to its current fetch ID and aborts it when the revision changes. The runtime commits IME input, updates live checkbox and option properties, and downloads the current participant snapshot. Each clipboard attempt gets its own reply key so a late denial cannot replace newer feedback.

The [adapter](../../web/assets/bridge.js) imports embedded bytes and calls `createRuntime` and `mountIsland`. The upstream URL loader fetches Wasm, which the static site's `connect-src 'none'` blocks. Preload the host chunk before enabling copy and load the network chunk only for the editor. The static installation textarea stays available when boot fails. Both static builds omit the network chunk and keep the original relative imports. The build starts with an empty directory, so the builder skips its incremental pruning manifest.

`Cmds.format_intl` formats distinct instants in batches of at most 1,024, scoped to the current render. V4 date styles cannot express a short weekday, abbreviated month and numeric day without a year. The adapter formats those headings, passes the rendered proposal or installation text into the island and displays Blood's feedback beside the manual fallback.
