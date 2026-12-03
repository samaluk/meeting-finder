# Development cycle

The project follows the design-first cycle associated with Matt Pocock's skills work (reference checked at commit `49dd158d1076134a641b33efb035946536778336`). The useful unit is a small, reviewable vertical slice with explicit domain language, not a framework-first task list.

Start with a trigger and a concrete example. Name the domain concepts using [GLOSSARY.md](../GLOSSARY.md), write or adjust the relevant requirement in [SPEC.md](../SPEC.md), and identify the boundary that proves the behavior. Compare the desired interface with the schema owners in `src/domain/`, `src/meeting-finder.ts`, and the provider seams before writing implementation. `src/contracts.ts` remains the public compatibility barrel. Build the smallest slice through domain, application, and transport. Add tests at the approved interface, then run both standards review and specification review. Commit or open a PR only when that action is requested.

The current approved first seams are `MeetingFinder.resolve`, `MeetingFinder.search`, and one CLI process contract covering JSON output and exit codes. Provider process handling, HTTP protocol behavior, and browser behavior get their own boundary tests when those slices change. Private search helpers do not need direct tests when the facade proves the rule.

## Repository loop

Use mise as the single project bootstrap and task entry point:

```sh
mise install
mise run install
mise run check
```

The committed tools are Bun 1.4.2, Node 24.22.1, hk 2.5.0, and jactionlint 2.0.2. TypeScript, Effect, Effect UI, Oxfmt, Oxlint, Fallow 3.45.0, and Vitest are locked in `package.json`/`bun.lock`. Bun 1.4.2 does not provide a formatter, so formatting is Oxfmt and linting is Oxlint. Oxlint's Landmines JavaScript plugins require Node >=22.18; mise supplies the pinned Node locally and in both GitHub workflows. hk orchestrates focused checks; lint always checks the repository so config edits and exact-count allowances are validated together. jactionlint applies only to workflow files. `mise run setup-hooks` installs the local hook.

### Testing lint backlog

`.oxlintrc.json` enables the five Landmines testing rules and `test-file-names` as errors, without enabling style, type, or other structure rules. Existing test behavior is unchanged. The initial backlog is six violations:

| Rule                 | Grandfathered violations | Location                                                                                                                        |
| -------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `no-test-doubles`    | 5                        | Five targeted `oxlint-disable-next-line` directives with TODOs in `test/web-effect.test.ts`; this rule has no allowlist option. |
| `no-fixed-sleep`     | 1                        | Exact-count allowance for `test/gws-process.test.ts`.                                                                           |
| `strict-msw`         | 0                        | None.                                                                                                                           |
| `no-unsignaled-poll` | 0                        | None.                                                                                                                           |
| `no-flake-masking`   | 0                        | None.                                                                                                                           |
| `test-file-names`    | 0                        | None; existing names already comply.                                                                                            |

Do not broaden the baseline for new tests. When removing a grandfathered violation, lower or remove its per-file allowance (the rule rejects stale counts), or remove its targeted disable directive. TODO: replace the existing process-exit sleep with a process completion signal when revisiting that test.

Run focused checks while iterating:

```sh
bun --bun vitest run test/search.test.ts
bun --bun vitest run test/cli.test.ts
mise run lint-boundaries
bun run typecheck
bun run effect:diagnostics
bun run build
```

Effect diagnostics are a real gate and must not be suppressed. Keep time injectable through `Clock` and provider services simulated in tests. Live Google calls belong behind `GwsProcess`; `gws` authentication is an external prerequisite and no credentials belong in tests or this repository.

Use the ownership map in [design.md](design.md) and the [module-interface guide](../src/README.md) when placing new behavior. Keep pure scheduling rules separate from provider acquisition, import concrete schema owners in production, and leave provider selection in `src/layers.ts`. Fallow checks private interfaces, dependency direction, coverage, runtime cycles, and targeted import policies in both the hk and package check pipelines. Its separate unresolved-import check catches misspelled module paths. Type-only imports remain subject to boundaries, but are excluded from cycle detection.

Before changing a module, inspect its rules with `bunx --no-install --bun fallow guard <file>`. After changing an architecture rule, prove both acceptance and rejection: run the clean check, introduce a temporary forbidden import, verify a nonzero exit with the intended finding, remove the probe, and rerun. Do not suppress a finding merely to make the gate pass.

### Fallow updates

The CI `check` job runs `bun run lint:boundaries` through mise and hk. Per [ADR 0004](adr/0004-fallow-architecture-enforcement.md), it blocks on architecture, parse failures, and unresolved imports only. Full dead-code, duplication, health, and changed-code audits are advisory; neither CI nor hk runs them as a separate gate.

Once Renovate is enabled for this repository, `renovate.json` limits Bun dependency update PRs to Fallow. Review each bump with its lockfile, update `minimumVersion` and both Fallow schema URLs to the same release, and verify the config before merging:

```sh
bunx --no-install --bun fallow config --resolved
bunx --no-install --bun fallow config --format json
mise run check
```

Use `config --resolved` to check that the new CLI loads the config without falling back. Compare the merged config from `config --format json` before and after for the gate severities, zones, dependency rules, coverage, rule packs, and import resolution settings. Before 3.45.0, `config --format json` is also the way to capture the old effective config because `--resolved` is unavailable.

The Codex and Claude skill pointers use the skills shipped in the locked Fallow package. Refresh the pointers on upgrade without installing agent hooks, MCP settings, or a generated guide:

```sh
bunx --no-install --bun fallow agent install --harness codex --harness claude --without guide --without mcp --without hooks
bunx --no-install oxfmt --write .agents/skills .claude/skills
```

## Effect UI

The app uses `@effect/ui` 0.0.0 from the [official snapshot at commit `9a74c8278e18ceea2ef0aa153d1b78fb69a8694a`](https://github.com/Effect-TS/ui/tree/9a74c8278e18ceea2ef0aa153d1b78fb69a8694a). That snapshot declares Effect `^4.1.4` and was developed against Effect 4.1.6. The app pins `effect`, `@effect/platform-bun`, and `@effect/vitest` at 4.1.6. The lockfile records the integrity of the snapshot tarball from `pkg.pr.new`. The package ships the API guide in `node_modules/@effect/ui/AGENTS.md`. [Official public preview](https://ui.effect.website/)

Use `mise run build` followed by `bun run start -- serve --demo --port 4310` for browser testing with simulated calendars. The browser uses the same typed HTTP client in both modes.

## Scope discipline

When a contract changes, update discovery output, HTTP/CLI behavior, tests, and the relevant docs together. Preserve the distinction between a participant snapshot and source configuration. Do not silently relax required status, dates, duration, calendars, or working rules when no candidate exists. Record DST/grid and public-contract choices in the design docs before changing the contract.

Pitchfork is intentionally deferred: it may supervise a local HTTP process later if development lifecycle pain justifies it, but it is not needed for core tests or a production daemon. The local `serve` command already owns the scoped HTTP lifecycle. Usage is also deferred because it would add a second CLI contract source to an Effect/TypeScript CLI; the decision is about keeping one CLI contract, not about requiring or avoiding a Rust compiler. `jactionlint` is included because workflows already exist; it has no role in domain validation.
