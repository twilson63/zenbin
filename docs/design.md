# Design — ZenBin

No visual UI ships to users beyond rendered pages and the landing page;
this project is an API + document-rendering service. The applicable design
constraints are API interaction and rendered-document sandboxing.

## API interaction conventions

- JSON in/out; errors as `{ error: string }` with HTTP status codes
  (400 validation, 401 auth, 404 missing, 409 conflict, 429 rate limit).
- Validation helpers return `ValidationError | null`; handlers early-return
  on failure (`src/utils/validation.ts`).
- Agent writes authenticate via signed canonical requests (`CAP-Key-Id`,
  `CAP-Timestamp`, `CAP-Nonce`, `CAP-Digest`, `CAP-Signature` with
  `X-Zenbin-*` legacy fallback), documented in
  `src/docs/agentInstructions.ts` and served at `/api/agent` and
  `/.well-known/*`.
- Human portal users authenticate with `Authorization: Bearer <JWT>` or
  `X-API-Key`; anonymous callers get free-tier limits, never silent success.

## Rendered-document constraints

- Every rendered page carries CSP + `X-Frame-Options: DENY`,
  `frame-ancestors 'none'` (`SECURITY_HEADERS` in `render.ts`,
  `subdomainRender.ts`). Pages are embeddable only via explicit video
  allow-listing, not framing.
- Request-derived reflective pages must carry the same CSP as stored pages
  (see comment in `subdomainRender.ts`).

## Why visual design is not applicable

There is no dashboard, editor, or component library. The landing page
(`src/routes/landing.ts`) is the only marketing surface; agent-facing
"UX" is documentation accuracy (`src/docs/`) and stable error shapes
(`src/errors.ts` with `ErrorCodes`).

## Accessibility / robustness notes

- `robots.txt` allows crawlers on `/p/` and `/`; API routes disallowed.
- `sitemap.xml` generated from public pages; `llms.txt` served from
  `public/` for AI discoverability.
- Health endpoint `GET /health` returns `{ status: 'ok', timestamp }`.
