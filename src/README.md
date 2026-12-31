# Module interfaces

The [Blood workspace](../workspace.blood) contains the scheduling library, shared application, CLI, browser package and static builder.

- [meetings](search/engine/rules/) exposes `meetings.search`. It accepts an elapsed-time grid, participant policies, local working periods and confirmed calendar evidence. It has no runtime capabilities.
- [finder](../native/) owns the application. Start with [request validation](../native/request.blood), [audience resolution](../native/audience.blood), and [search](../native/search.blood). Both transports call these functions.
- The [CLI entry point](../cli/main.blood) provides host services to [finder.run_cli](../native/main.blood). Blood requires a program root to grant host access. The browser imports the shared finder package, so the executable has its own package.
- [Directory](../native/audience.blood) resolves primary and expands external sources. [CalendarAvailability](../native/search.blood) returns coverage and per-calendar evidence. [Zones](../native/zones.blood) supplies local time rules. Providers implement the services and the CLI and HTTP entry points select layers.
- [Editor](../native/editor.blood) owns the shared model. The [static demo](../native/site.blood) supplies synthetic scenarios and searches in memory. [MeetingControls](../native/controls.blood) connects both views to [Blood UI](../browser/controls.blood). The [Wasm entry](../browser/entry.blood) runs the [blood-web island](../native/island.blood). Only the editor issues requests and downloads. The [site builder](../site/build.blood) assembles the public demo.

The engine remains independent of the host. The [browser check](../scripts/web-boundaries.py) verifies the runtime and source inventory. The native package enforces service requirements through Blood's effect rows. See [design](../docs/design.md) and [development](../docs/development.md) for contracts and commands.
