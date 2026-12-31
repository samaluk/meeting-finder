# Working agreement

Meeting Finder is designed from the domain language in [GLOSSARY.md](GLOSSARY.md) and the requirements in [SPEC.md](SPEC.md). Read those before changing a contract or behavior. Treat F01–F10 as the current baseline and P01–P04 as deferred work.

Keep domain and application rules independent of CLI, HTTP, browser, and `gws`. Add provider behavior through the `Directory` and `CalendarAvailability` services. Keep live and demo provider selection at the composition boundary in [native/main.blood](native/main.blood) and [native/http.blood](native/http.blood). Runtime resources belong at entry points and must be interruptible and scoped.

Use the public interfaces in [src/README.md](src/README.md) before adding or importing implementation code. `python3 scripts/web-boundaries.py` checks browser sources and the shipped runtime. Blood packages declare their capabilities and services.

Use the locked Blood toolchain and blood-web for both browser surfaces. Keep browser API exceptions in the adapter described by [ADR 0008](docs/adr/0008-native-application.md). Use schemas and typed `FinderError` values at boundaries. Use `Clock` for application time. Do not add a second source of truth for request, audience, or search rules.

Use the [bundled Blood skill](.agents/skills/blood/) for Blood work. After changing the compiler pin, run `python3 scripts/blood-skill.py --sync`.

The first test seams are `resolve`, `search`, and one CLI process contract. Test provider process handling, HTTP, and browser behavior at their own boundaries. Prefer behavior and contract tests over tests that freeze private helpers.

Before handing off a change, run the checks relevant to it; for a baseline change use `hk check --all`. Keep changes focused, document material design decisions, and do not claim a public release, deployment, or remote issue exists unless it does.

For Blood pin changes, commit the proposed pins and generate a fresh review with `python3 scripts/blood-review.py origin/main --template` under `docs/blood-upgrades/` as JSON. Pullfrog should check every linked range and migration against upstream, challenge unsupported claims about local features, removable workarounds and proof, and verify deferred work has an open local issue. On bot PRs missing a review, request changes with the exact missing evidence and regeneration command. When asked to fix one, investigate and test before filling the review.
