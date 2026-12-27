---
name: meeting-finder
description: Resolve an audience and search explainable meeting times with a read-only local CLI or HTTP API.
---

# Meeting Finder

Resolve names to unambiguous identities before applying overrides. List sources with sources spaces or sources contacts. Use resolve to review the full audience and provenance before search. A display name is not an identity.

Sources form an ordered union. The last containing source fixes source required status and weight; explicit participant fields override source fields; ordered overrides apply last. Participant defaults supply omitted timezone and working rules. Overrides must match existing participants. CLI optional sources follow required sources; individual --required follows --optional. Declare primary explicitly to include the organizer.

Required participants must satisfy their attendance rules (whole meeting by default) regardless of weight. Never relax restrictions without explicit authorization. Unknown calendars remain unavailable. Zero candidates is a valid outcome; explain blocked alternatives separately and never call one a valid proposal.

Use --demo or HTTP mode demo without credentials and identify all results and copied proposals as simulated. Live mode reuses gws authentication. Never request credentials through the web or create events, invitations or messages.

CLI accepts --config, a file argument, or - for stdin. JSON errors contain code, detail and resolution and exit with code 1. Recover by correcting the request or provider access, not by silently dropping an inaccessible source. HTTP errors use application/problem+json.

Discover /schema.json, /openapi.json, /docs and /llms.txt. HTTP: POST /api/v1/resolve and POST /api/v1/search with {mode, request}; GET /api/v1/sources?kind=chat_space|contact_group&mode=live|demo.
