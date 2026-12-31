# Development

Start with [the glossary](../GLOSSARY.md), [F01–F10](../SPEC.md), and [module interfaces](../src/README.md). Exercise the smallest public boundary that demonstrates the intended behavior.

## Build and try

The reference platform is Linux x64 with system tzdata, Python 3.11 or later, mise, Clang and LLD. Run these commands at the repository root after reviewing and trusting the mise configuration.

```sh
mise bootstrap --only packages,tools
scripts/engine.sh native
dist/meeting-finder resolve --demo test/native/requests/team.json
dist/meeting-finder search --demo test/native/requests/fold.json
dist/meeting-finder serve --demo --config test/native/requests/team.json --port 4310
```

Open [the editor](http://127.0.0.1:4310) on the same machine. Stop it with Ctrl-C. For a remote development host, use a private port forward to the same local port. To test installation without replacing an existing binary, set `PREFIX="$PWD/.blood/trial"` when running `scripts/engine.sh install`.

The first build uses the isolated [toolchain lock](../src/search/engine/toolchain/mise.lock) under `~/.cache/meeting-finder/engine-toolchain`. The compiler, time and HTTP packages use the Blood 0.0.25 revision. The [workspace lock](../package.lock) pins source packages. The compiler and WASI SDK are large downloads. Native installation bundles the committed editor and contracts. It needs no JavaScript runtime or package install.

## Verification

```sh
mise install
hk check --all
```

The gate runs Blood checks, workflow and shell lint, secret scanning, native contracts, engine properties, a byte-for-byte Wasm rebuild and Chromium journeys. Install local hooks with `mise run setup-hooks`. The installed application and site build need no Node or package manager for JavaScript. The checks use mise’s uv to run pinned Python packages in isolated environments.

| Change | Focused command |
| --- | --- |
| Ranking and attendance | `scripts/engine.sh test` |
| Blood browser logic | `scripts/engine.sh site` then `scripts/engine.sh native` |
| CLI and DST | `python3 test/native/parity.py` |
| Loopback and discovery | `python3 test/native/http_contract.py` |
| Provider and cancellation | `python3 test/native/gws_contract.py` |
| Wasm and browser journeys | `scripts/browser-check.sh dist/meeting-finder` |
| Static output from committed assets | `scripts/static.sh` |
| All Blood and contract checks | `scripts/engine.sh check` |

## Browser journeys

Build the site and native executable before running the focused browser check. The first run downloads Chromium unless `CHROMIUM` specifies an executable. On a minimal Linux host install its system libraries with `uv run --no-project --with playwright==1.66.1 playwright install-deps chromium`.

[Wasmtime](../test/native/browser.py) runs the shipped zero-import module against synthetic fixtures and the demo CLI. [Playwright for Python](../test/native/journeys.py) runs Chromium in fresh contexts at 1366 and 390 pixels. It starts a demo server on a random loopback port with an empty provider path. Static requests are fulfilled from the build under Vercel’s CSP. The clipboard check seeds unrelated text and reads back the manual copy by pasting into a separate tab.

Bloodwright 0.1.3 runs JavaScript test modules. Its four pre-migration cases passed against this island. The maintained tests use Python so the repository needs no authored JavaScript tests. Playwright bundles its own driver. The Blood VM runs the clipboard state tests, but refuses the full UI surface because it requires host effects.

The Blood builder and Vercel’s shell copy must produce identical directories. The gate compares all files and fails on unexpected output. [ADR 0008](adr/0008-native-application.md) records the remaining browser API gaps.

## Migration evidence

The pre-rewrite application is preserved in commit `74fcc09`. The [request fixtures](../test/native/requests/) and [expected output](../test/native/expected/) use synthetic data. Contract checks compare complete search documents, validating the changing UTC timestamp separately. Santiago fold and gap cases, a New York transition, timezone aliases, partial attendance and blocked options are included. An additional local differential run matched all 45 generated searches across nine zones.

The earlier Bun host also passed the synthetic listing, membership, primary identity, calendar evidence and batching examples. Its process exit and cleanup timing, timeout wording and handling of a dot-segment asset path differed from the native checks. The native listener requires an allowlisted asset path. The native process tests require a reaped child when cancellation completes.

The following median times include launching a process and reading its entire output on one Linux x64 host. Searches span five days with twelve requested results. The comparison alternated execution order over ten measured runs after warm-up and checked search JSON equality.

| Operation          | Bun 1.4.2 baseline | Blood 0.0.22 |
| ------------------ | -----------------: | -----------: |
| Help               |          209.02 ms |      0.68 ms |
| Search, 21 people  |          252.73 ms |      1.54 ms |
| Search, 100 people |          275.10 ms |      4.32 ms |

Use `python3 test/native/timings.py` to time the current binary. Append a reference command such as `bun /path/to/baseline/src/main.ts` with that checkout's dependencies already installed to repeat the comparison. These figures give no latency guarantee for live directory or calendar access.
