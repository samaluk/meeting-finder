# Meeting Finder

Local, read-only meeting availability search. No events, invitations or messages are created.

1. POST /api/v1/resolve to inspect an audience before searching.
2. Review required participants, optional participants and weights.
3. POST /api/v1/search to find explainable candidates.

Both POST routes accept { "mode": "demo", "request": { ... } } with Content-Type: application/json.
Per-person attendanceRule supports {type:"full"}, {type:"start",minutes:15}, {type:"end",minutes:15}, or {type:"percentage",percent:50}. Percentage requires one continuous block. Set it on participants, participantDefaults, or overrides. Results include ruleSatisfied and availableIntervals. Satisfied rules count toward minimum attendance and full weighted coverage; these are not simultaneous headcounts.
Search requires startDate, endDate, timeZone, durationMinutes, and participants or sources.
GET /api/v1/sources?kind=chat_space&mode=demo lists example sources; contact_group lists Contacts labels.
Use live mode with a separately authenticated gws account. Demo is simulated and makes no Google calls.

Required participants must satisfy their attendance rules (whole meeting by default). Unknown calendars are never free. Scores measure priority coverage, not acceptance probability.
An empty candidates array is a successful result; blocked alternatives are not valid proposals.
See /schema.json for audience input and /openapi.json for operation-specific input and output schemas.
Errors use application/problem+json with detail and resolution.
CLI: meeting-finder init --demo; meeting-finder resolve --demo; meeting-finder search --demo.
Use --config file.json or - for stdin, and search --text for human-readable output.
