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
