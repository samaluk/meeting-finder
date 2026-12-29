# Contributing

Contributions start with the product language and constraints. Read [SPEC.md](SPEC.md), [GLOSSARY.md](GLOSSARY.md), and [docs/development.md](docs/development.md), then describe the user-visible rule or contract being changed. A source change should identify which F requirement it serves and whether it affects an open design decision.

The normal loop is:

1. Define the domain behavior and examples.
2. Update the specification or interface when the public contract changes.
3. Compare the intended interface with existing contracts and adapters.
4. Build one vertical slice through the domain, application, and relevant transport.
5. Test an approved boundary, usually resolution, search or a process/HTTP contract.
6. Run standards and specification review, then commit or open a PR only when requested.

Run `mise install` for setup. Run `hk check --all` before a handoff. It checks the Blood packages, native CLI, HTTP, fake provider processes, browser modules, static build, browser binding boundaries, workflows and secrets. `mise run setup-hooks` installs only this repository's local hk hook.

[Pullfrog](docs/pullfrog.md) reviews and approves PRs but never merges them. Agents merge their own PRs after reading the review body and threads. Check each finding against the code and fix it or explain why no change is needed. Zero unresolved threads does not mean zero findings. A separate bot merges Renovate PRs after Pullfrog approves them.

Use demo mode for examples and tests that need no Google account. Live provider tests use an isolated fake `gws` executable; they must not invoke a user's real calendars. Keep credentials and personal configuration out of the repository.

Commit messages should state the change in the domain or contract. Pull requests should explain the trigger, resulting behavior, affected F requirements, validation, and any remaining limitation. Do not include generated credentials, local paths from another checkout, or unsupported release and deployment claims.
