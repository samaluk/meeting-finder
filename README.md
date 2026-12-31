# meeting-finder

Meeting Finder is a local, read-only tool for finding explainable meeting intervals across a large audience. It resolves people from explicit identities, Google Chat spaces, Google Groups, and Contacts labels, then evaluates working rules and Google Calendar availability. It returns ranked candidates and, when necessary, blocked alternatives.

Meeting Finder runs as one native Blood executable. It contains the CLI, loopback HTTP server, discovery documents, and a Blood WebAssembly editor. The [public demo](site/) is a separate static build. The product baseline is [F01–F10](SPEC.md).

## Start locally

On Debian or Ubuntu, install mise and review [the native dependencies](mise.toml). The build script uses the pinned Blood toolchain. Building and running the application requires neither Node nor Bun.

```sh
mise trust
mise bootstrap --only packages,tools
scripts/engine.sh install
export PATH="$HOME/.local/bin:$PATH"
meeting-finder resolve --demo test/native/requests/team.json
meeting-finder search --demo test/native/requests/team.json --text
meeting-finder serve --demo --config test/native/requests/team.json
```

Open [the local editor](http://127.0.0.1:4310). Review the 21 simulated participants, change a rule, and choose **Search**. Expand a time to see each person's availability. Copying a proposal changes only the clipboard. Stop the server with Ctrl-C.

To build without installing, run `scripts/engine.sh native` and use `./dist/meeting-finder`. Set `PREFIX` when installing to change the default installation directory of `$HOME/.local/bin` to `$PREFIX/bin`. See [development and verification](docs/development.md) for toolchain details.

## Use a calendar

Demo requests use simulated services and make no Google calls. Live mode is the CLI default. It reuses the existing Google Workspace CLI (`gws`) login. Confirm the intended account with `gws auth status` in the same shell. The application reads primary calendar metadata, free/busy, Chat memberships, Groups and Contacts according to the resources you select and the permissions already granted. It has no sign-in flow.

Use `meeting-finder init` for a starting request, `meeting-finder sources spaces` or `meeting-finder sources contacts` to find sources, and `meeting-finder resolve request.json` to inspect members and overrides. Search a reviewed file with `meeting-finder search request.json`. Use `meeting-finder serve` for the live editor. An explicit HTTP mode or the editor's mode control can override the server default.

## Agents and HTTP

Use `meeting-finder capabilities` and `meeting-finder schema` to discover the CLI contract. Read the [agent skill](skills/meeting-finder/SKILL.md) before applying overrides. With the local server running, try a simulated request.

```sh
curl --json @test/native/requests/team.json 'http://127.0.0.1:4310/api/v1/resolve?mode=demo'
curl --json @test/native/requests/team.json 'http://127.0.0.1:4310/api/v1/search?mode=demo'
```

Both routes accept a raw request or `{"mode":"demo","request":{...}}`. Discover the wire formats at `/schema.json` and `/openapi.json`, and the agent workflow at `/docs`, `/llms.txt`, `/.well-known/api-catalog` and `/.well-known/agent-skills/index.json`. The CLI reads a file, `--config file`, or `-` for stdin and emits one JSON document by default. On error, inspect `code`, `detail`, `resolution` and `issues` on stdout. The process exits with status 1.

## Access over Tailscale

To access the app from another device on your tailnet, use a dedicated Tailscale Serve HTTPS port and declare its exact origin:

```sh
meeting-finder serve --demo --port 14310 --proxy-origin https://YOUR-MACHINE.YOUR-TAILNET.ts.net:8443
tailscale serve --bg --https=8443 http://127.0.0.1:14310
```

Open that HTTPS URL while connected to Tailscale. The app still binds to loopback; Tailscale Serve supplies private network access. Stop the forwarding with `tailscale serve --https=8443 off`.

## Product boundary

Resolution produces a normalized audience and provenance. Search evaluates intervals using each participant's timezone, working rules, blocking calendars, required status, and weight. Required participants must satisfy their attendance rules (whole meeting by default); optional participants contribute to attendance and weighted coverage. Unknown availability is conservative and remains explainable.

The application never creates events, sends invitations or messages, negotiates automatically, or assumes an existing meeting can move. Configuration and availability are not stored in browser storage. Copying a proposal is a local coordination aid. The CLI, HTTP API, web application, and agent skill use the same domain rules; demo mode uses the same rules with simulated services.

## Architecture and operational settings

The CLI and HTTP server share typed request decoding, validation, resolution, search and explanations. The editor uses the same request types and calls those HTTP operations. Its Blood state machine cancels superseded requests and invalidates results when rules change. Live and simulated services implement the same directory and calendar interfaces.

The live provider reads these optional environment settings at composition time:

- `MEETING_FINDER_GWS_TIMEOUT_MS`: 100–300000, default 60000.
- `MEETING_FINDER_PROVIDER_CONCURRENCY`: 1–20, default 2, the most `gws` processes one request runs at a time.
- `MEETING_FINDER_PROVIDER_RETRIES`: 0–5, default 2.
- `MEETING_FINDER_PROVIDER_RETRY_BASE_MS`: 1–30000, default 100.

Retries use bounded exponential backoff with jitter and apply only to transient provider failures. The native adapter runs one provider process at a time, even when the configured ceiling is higher. Free/busy batches contain at most 50 calendars. A slow provider can delay another local request. Child `gws` processes are scoped and terminated when an operation is interrupted or times out.

Set `MEETING_FINDER_TRACE=true` to emit compact, redacted span records to stderr. Records contain only a static operation name, trace and span identifiers, duration, and outcome; request data, URLs, arguments, results, and failure details are never emitted. Tracing is disabled by default and does not change the JSON result on stdout.

Read [docs/design.md](docs/design.md) for the architecture and [docs/development.md](docs/development.md) for the development cycle. The canonical terms are in [GLOSSARY.md](GLOSSARY.md).

## Partial attendance

Each person has an **Attendance** control: whole meeting, at the start, at the end, or a percentage in one continuous block. For a 60-minute meeting, 50% requires 30 uninterrupted minutes; two separate 15-minute portions do not qualify. Start/end rules take a minimum number of minutes anchored to that edge of the meeting.

The same rules work in CLI JSON and HTTP requests:

```json
{
  "overrides": [
    { "id": "person@example.test", "attendanceRule": { "type": "start", "minutes": 15 } },
    { "id": "other@example.test", "attendanceRule": { "type": "percentage", "percent": 50 } }
  ]
}
```

Add these overrides to a source request, or put `attendanceRule` directly on a participant. The default is `{"type":"full"}`; use `{"type":"end","minutes":15}` for the final 15 minutes. Overrides must match resolved identities. `meeting-finder search request.json` uses the shared rules; `schema` documents their bounds.

Results show rule satisfaction and actual available portions, including when the rest of a meeting is busy. A satisfied partial rule counts as one attendee and contributes full weight to rule coverage. Minimum attendance is a count of satisfied commitments, not simultaneous headcount. Unknown calendar data never satisfies a partial rule. Downloaded snapshots and copied proposals preserve and explain attendance commitments.

## Public landing page

The `site/` directory is a static introduction and interactive simulated demo. Its Blood WebAssembly module runs the native demo’s resolution and search logic with fictional calendars and a fixed clock. Blood also handles edits, selection and rendering. The browser binding loads the module, dispatches events, updates the DOM and handles the clipboard. It has no Google adapter, calendar server, credential flow, browser storage, or analytics. The local editor and demo use [one Blood UI module](docs/adr/0008-native-application.md) with separate initial states. Only the local page can send HTTP requests.

```sh
scripts/engine.sh site
```

Import this repository into Vercel and use the committed `vercel.json` to build `dist/site` from the committed static inputs. The production Content Security Policy prohibits network connections from the page. Keep the Vercel project limited to the static output, and do not add Google credentials or calendar configuration as deployment environment variables.

Read [SECURITY.md](SECURITY.md) before using live mode or reporting a vulnerability. `mise run scan-secrets` scans source files for known secret formats. This complements review; personal scheduling exports should stay outside the checkout.
