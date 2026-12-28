# Development

Start with [the glossary](../GLOSSARY.md), [F01–F10](../SPEC.md), and [module interfaces](../src/README.md). Exercise the smallest public boundary that demonstrates the intended behavior.

## Build and try

The reference platform is Linux x64 with system tzdata, Python 3.11 or later, mise, Clang and LLD. Run these commands at the repository root after reviewing and trusting the mise configuration.

```sh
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
pnpm install --frozen-lockfile
hk check --all
```

The full gate checks formatting, types, browser imports, workflow syntax, secrets, native contracts, engine properties, a byte-for-byte WebAssembly rebuild and the static Vercel build. Install local hooks with `mise run setup-hooks`. Node and pnpm are developer and static-site tools. The standalone application does not run them.

| Change                             | Focused command                                          |
| ---------------------------------- | -------------------------------------------------------- |
| Ranking and attendance             | `scripts/engine.sh test`                                 |
| Blood browser logic                | `scripts/engine.sh site` then `scripts/engine.sh native` |
| CLI and DST                        | `python3 test/native/parity.py`                          |
| Loopback and discovery             | `python3 test/native/http_contract.py`                   |
| Provider and cancellation          | `python3 test/native/gws_contract.py`                    |
| Editor and public demo transitions | `node test/native/browser.mjs`                           |
| Static output                      | `pnpm exec vp run build:site`                            |
| All Blood and contract checks      | `scripts/engine.sh check`                                |

The process tests use an isolated PATH containing only a synthetic `gws`.

## Browser journeys

Use [Bloodwright 0.1.3](https://github.com/Thimorrow/bloodwright) on the developer PATH with the repository's Node 24.22.1. The runner supplies the `@playwright/test` import. It runs each [case](../test/native/meeting.test.mjs) in a new process with fresh Chromium state. The editor uses the real loopback executable with no provider on PATH. The demo uses the built files under the Vercel content policy.

```sh
scripts/engine.sh native
vp run build:site
bloodwright install chromium
bloodwright test --browser chromium --isolate-tests --workers 1 --last-failed-file dist/bloodwright.json test/native/meeting.test.mjs
```

The extended Playwright Core journeys cover IME, downloads, large audiences and failed script loading. Make `playwright-core` available to Node, set `CHROMIUM` to its browser executable, build both targets, then run `node test/native/journey.cjs` and `node test/native/static.cjs`.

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
