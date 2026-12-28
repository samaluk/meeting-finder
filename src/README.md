# Module interfaces

The [Blood workspace](../workspace.blood) contains the scheduling library, application and one browser package.

- [meetings](search/engine/rules/) exposes `meetings.search`. It accepts an elapsed-time grid, participant policies, local working periods and confirmed calendar evidence. It has no runtime capabilities.
- [finder](../native/) owns the application. Start with [request validation](../native/request.blood), [audience resolution](../native/audience.blood), and [search](../native/search.blood). Both transports call these functions.
- [Directory](../native/audience.blood) resolves primary and expands external sources. [CalendarAvailability](../native/search.blood) returns coverage and per-calendar evidence. [Zones](../native/zones.blood) supplies local time rules. Providers implement the services and the CLI and HTTP entry points select layers.
- [Editor](../native/editor.blood) owns the shared model. The [static demo](../native/site.blood) supplies synthetic scenarios and searches in memory. [MeetingControls](../native/controls.blood) connects both views to [Blood UI](../browser/controls.blood). The [Wasm entries](../browser/entry.blood) share one JSON event contract and [browser binding](../web/assets/host.js). Only the [local entry](../web/assets/editor.js) supplies HTTP and downloads.

The engine remains independent of the host. Browser import boundaries are checked by Fallow. The native package enforces service requirements through Blood's effect rows. See [design](../docs/design.md) and [development](../docs/development.md) for contracts and commands.
