# Development cycle

The project follows the design-first cycle associated with Matt Pocock's skills work (reference checked at commit `49dd158d1076134a641b33efb035946536778336`). The useful unit is a small, reviewable vertical slice with explicit domain language, not a framework-first task list.

Start with a trigger and a concrete example. Name the domain concepts using [GLOSSARY.md](../GLOSSARY.md), write or adjust the relevant requirement in [SPEC.md](../SPEC.md), and identify the boundary that proves the behavior. Compare the desired interface with the schema owners in `src/domain/`, `src/meeting-finder.ts`, and the provider seams before writing implementation. `src/contracts.ts` remains the public compatibility barrel. Build the smallest slice through domain, application, and transport. Add tests at the approved interface, then run both standards review and specification review. Commit or open a PR only when that action is requested.

The current approved first seams are `MeetingFinder.resolve`, `MeetingFinder.search`, and one CLI process contract covering JSON output and exit codes. Provider process handling, HTTP protocol behavior, and browser behavior get their own boundary tests when those slices change. Private search helpers do not need direct tests when the facade proves the rule.

## Repository loop

Install the pinned tools and dependencies, then run the same gate as CI.

```sh
mise install
pnpm install --frozen-lockfile
hk check --all
```

`package.json` pins Node and pnpm for mise. Bun remains the runtime and is pinned in `mise.toml` with hk and the other standalone tools. Vite+ runs the builds and checks formatting, lint, and types. `vp run test:all` builds both web targets and launches the Vite+ test runner with Bun so the CLI, HTTP, and provider tests use the application runtime. Use `pnpm exec vp` if a global `vp` is unavailable.

Install hk with `mise run setup-hooks`. Pre-commit checks staged files, pre-push runs the CI gate, and commit-msg checks Conventional Commits. The full lint pass validates config edits and exact-count allowances across the repo.

### Testing lint backlog

The lint block in `vite.config.ts` enables the five Landmines testing rules and `test-file-names` as errors. The existing backlog has six violations.

| Rule                 | Grandfathered violations | Location                                                                                                                        |
| -------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `no-test-doubles`    | 5                        | Five targeted `oxlint-disable-next-line` directives with TODOs in `test/web-effect.test.ts`; this rule has no allowlist option. |
| `no-fixed-sleep`     | 1                        | Exact-count allowance for `test/gws-process.test.ts`.                                                                           |
| `strict-msw`         | 0                        | None.                                                                                                                           |
| `no-unsignaled-poll` | 0                        | None.                                                                                                                           |
| `no-flake-masking`   | 0                        | None.                                                                                                                           |
| `test-file-names`    | 0                        | None; existing names already comply.                                                                                            |

Do not broaden the baseline for new tests. When removing a grandfathered violation, lower or remove its per-file allowance (the rule rejects stale counts), or remove its targeted disable directive. TODO: replace the existing process-exit sleep with a process completion signal when revisiting that test.

The pnpm patch for Landmines 0.1.0 extends its test-double rule to recognize Vite+ test imports and `vite.config.ts`. Remove the patch when Landmines adds this support.

Run focused checks while iterating:

```sh
vp run test:bun test/search.test.ts
vp run test:bun test/cli.test.ts
vp run lint:boundaries
vp check --no-fmt --no-lint
vp run effect:diagnostics
vp run build
```

### Native Blood demo

The [issue #20](https://github.com/samaluk/meeting-finder/issues/20) work runs alongside the Bun application. On Linux with mise, Clang, LLD and system tzdata installed, build and try the native executable from the repository root.

```sh
scripts/engine.sh native
dist/meeting-finder init --demo
dist/meeting-finder resolve --demo test/native/requests/team.json
dist/meeting-finder search --demo test/native/requests/fold.json
dist/meeting-finder search --demo test/native/requests/weighted.json --text
dist/meeting-finder serve --demo --port 4310
```

The demo API binds to loopback. From another terminal, run `curl --json @test/native/requests/weighted.json http://127.0.0.1:4310/api/search`. Stop it with Ctrl-C. The native binary needs no Bun, Node or Google credentials. Keep using the existing Bun entry point for live providers, the local editor, schema and agent discovery.

The workspace locks Blood and its time and HTTP packages to 0.0.22. The native process reads TZif files from the operating system. It uses the earlier offset for repeated local times and the pre-transition offset for skipped local times. The engine receives elapsed nanoseconds relative to the start of the search window. TLS termination stays with the private proxy.

The static demo compiles the same application with a fixed UTC clock and fictional calendars. Its WebAssembly entry point takes a model and one action and returns the next model, result and rendered HTML. Names and calendar evidence come from the built-in scenario. The browser supplies DOM events, focus, clipboard and WebAssembly bindings. Regenerate the committed module with `scripts/engine.sh site` when its reachable Blood code changes.

`python3 test/native/parity.py` and `python3 test/native/http_contract.py` exercise the current app. Append `dist/meeting-finder` to either command to exercise the native build. The CLI comparison checks the exit code and complete search JSON, checking the changing UTC timestamp separately. The HTTP tests bind ephemeral loopback ports and use synthetic inputs.

To repeat the timing comparison, run `python3 test/native/timings.py` after building the binary and installing the existing app’s dependencies. Each measurement includes process startup, input and output. After one warm-up, the script alternates launch order for ten runs, compares the JSON and reports median elapsed milliseconds. Searches cover five days with twelve requested options. These measurements on one Linux x64 development host are examples, with no latency guarantee.

| Operation              | Bun 1.4.2 | Native Blood 0.0.22 |
| ---------------------- | --------: | ------------------: |
| Start and print help   | 205.92 ms |             0.67 ms |
| Search with 21 people  | 274.27 ms |             1.60 ms |
| Search with 100 people | 297.31 ms |             4.51 ms |

### Search engine

The scheduling rules are Blood sources under `src/search/engine/rules/`, compiled into a committed WebAssembly module. The script installs the pinned toolchain into `~/.cache/meeting-finder` on first use: about 330 MB to download and 1 GB on disk. The lockfile covers Linux on x64 and arm64, and macOS on arm64. Linux x64 is the reference platform for byte-identical rebuilds. Among the repository checks, only `hk check --all` and the pre-push hook need the toolchain.

```sh
scripts/engine.sh test                                 # rules and generated schedules
scripts/engine.sh test -k tick-by-tick --seeds 100:50  # more generated schedules
scripts/engine.sh build                                # regenerate the module after a change
scripts/engine.sh check                                # what hk and CI run
```

Effect diagnostics are a real gate and must not be suppressed. Keep time injectable through `Clock` and provider services simulated in tests. Live Google calls belong behind `GwsProcess`; `gws` authentication is an external prerequisite and no credentials belong in tests or this repository.

Use the ownership map in [design.md](design.md) and the [module-interface guide](../src/README.md) when placing new behavior. Keep pure scheduling rules separate from provider acquisition, import concrete schema owners in production, and leave provider selection in `src/layers.ts`. The Fallow gate in hk checks private interfaces, dependency direction, coverage, runtime cycles, and targeted import policies. Its separate unresolved-import check catches misspelled module paths. Type-only imports remain subject to boundaries, but are excluded from cycle detection.

Before changing a module, inspect its rules with `pnpm exec fallow guard <file>`. After changing an architecture rule, prove both acceptance and rejection: run the clean check, introduce a temporary forbidden import, verify a nonzero exit with the intended finding, remove the probe, and rerun. Do not suppress a finding merely to make the gate pass.

### Fallow updates

The CI `check` job runs `vp run lint:boundaries` through hk. Per [ADR 0004](adr/0004-fallow-architecture-enforcement.md), it blocks on architecture, parse failures, and unresolved imports only. Full dead-code, duplication, health, and changed-code audits are advisory; neither CI nor hk runs them as a separate gate.

Once Renovate is enabled for this repository, `renovate.json` limits dependency update PRs to Fallow. Review each bump with its lockfile, update `minimumVersion` and both Fallow schema URLs to the same release, and verify the config before merging:

```sh
pnpm exec fallow config --resolved
pnpm exec fallow config --format json
hk check --all
```

Use `config --resolved` to check that the new CLI loads the config without falling back. Compare the merged config from `config --format json` before and after for the gate severities, zones, dependency rules, coverage, rule packs, and import resolution settings. Before 3.45.0, `config --format json` is also the way to capture the old effective config because `--resolved` is unavailable.

The Codex and Claude skill pointers use the skills shipped in the locked Fallow package. Refresh the pointers on upgrade without installing agent hooks, MCP settings, or a generated guide:

```sh
pnpm exec fallow agent install --harness codex --harness claude --without guide --without mcp --without hooks
vp fmt .agents/skills .claude/skills
```

## Effect UI

The app uses `@effect/ui` 0.0.0 from the [official snapshot at commit `9a74c8278e18ceea2ef0aa153d1b78fb69a8694a`](https://github.com/Effect-TS/ui/tree/9a74c8278e18ceea2ef0aa153d1b78fb69a8694a). That snapshot declares Effect `^4.1.4` and was developed against Effect 4.1.6. The app pins `effect`, `@effect/platform-bun`, and `@effect/vitest` at 4.1.6. The lockfile records the integrity of the snapshot tarball from `pkg.pr.new`. The package ships the API guide in `node_modules/@effect/ui/AGENTS.md`. [Official public preview](https://ui.effect.website/)

Use `vp run build` followed by `vp run start -- serve --demo --port 4310` to test the built app with simulated calendars. For hot reload, use `pitchfork start meeting-finder-web` and open `http://127.0.0.1:5173`. The Vite+ daemon proxies API requests to the Bun demo daemon on port 4310. Stop both with `pitchfork stop meeting-finder-web meeting-finder-api`.

## Scope discipline

When a contract changes, update discovery output, HTTP/CLI behavior, tests, and the relevant docs together. Preserve the distinction between a participant snapshot and source configuration. Do not silently relax required status, dates, duration, calendars, or working rules when no candidate exists. Record DST/grid and public-contract choices in the design docs before changing the contract.

Usage is deferred because it would add a second CLI contract source to an Effect/TypeScript CLI; the decision is about keeping one CLI contract, not about requiring or avoiding a Rust compiler. `jactionlint` is included because workflows already exist; it has no role in domain validation.
