# Architecture — ZenBin

Headless HTML sandbox: publish and serve HTML documents via API.
Runtime: Hono on `@hono/node-server`, TypeScript ESM (local imports use
`.js` extensions), LMDB key-value storage (`lmdb` package), config in
`src/config.ts` via `process.env` fallbacks.

## Components

- `src/index.ts` — app entry: middleware order (logger, CORS, bodyLimit,
  rateLimit, subdomain detection), route mounting, graceful shutdown.
- `src/routes/` — `pages` (POST /v1/pages/:id), `render` + `subdomainRender`
  (GET /p/:id), `keys` (Ed25519 key self-registration), `logs`, `billing`
  (Stripe), `subdomains`, `proxy` (SSRF-guarded), `verify`, `agent`,
  `wellKnown`, `landing`, `stats`, `adminKeys`, `adminSubdomains`.
- `src/middleware/` — `verifyApiKey` (JWT HS256 portal keys + free-tier
  bucket + paid-plan Ed25519 bypass), `signedAgent` (Ed25519 request
  verification, nonce replay protection), `signToRead`, `adminAuth`
  (constant-time token compare), `rateLimit`, `proxyRateLimit`,
  `authRateLimit`, `telemetry`.
- `src/utils/` — `httpSignature` (canonical request, SHA-256 Content-Digest,
  Ed25519 verify — the single signature choke point), `auth` (bcrypt
  passwords, SHA-256 URL-token hashes, CAP tokens), `fingerprint` (SHA-256
  of raw Ed25519 key bytes, base64url), `etag`, `ssrf`, `validation`,
  `logSignature`, `provenance`.
- `src/storage/` — `db.ts` (pages, agent keys, nonces, owner/recipient
  indexes), `logs.ts`, `video.ts`. `src/services/container.ts` wires
  services; `src/sharding/` holds content-addressed storage (gated by
  `SHARDING_ENABLED`).
- `src/test/` — Vitest suites per area (`api`, `auth`, `proxy`,
  `cap-token`, `fingerprint`, `billing-*`, `logs`, `rules`, `well-known`).

## Trust boundaries

1. Edge/TLS terminates outside the app (no TLS code in repo).
2. Signed-agent boundary: `CAP-*`/`X-Zenbin-*` headers verified in
   `signedAgent` middleware before any write.
3. Page-auth boundary: per-page `passwordHash` (bcrypt), `urlTokenHash`
   (SHA-256), or `signToRead` + CAP token.
4. Admin boundary: `X-Admin-Token` compared in constant time; fails closed.
5. Proxy boundary: `ssrf.ts` blocks private IPs; separate rate limiter.
6. Rendered pages are sandboxed via CSP headers (`render.ts`,
   `subdomainRender.ts`); `frame-ancestors 'none'`.

## Key decisions and why

- Ed25519 self-registered keys (not passwords) for agents: machine clients
  sign canonical requests; server never holds private keys.
- JWT HS256 only for portal-issued human API keys; free tier keyed by
  IP+UA when no key is presented.
- Nonces with TTL + timestamp skew window against replay; cleanup sweep
  every 10 min in `index.ts`.
- ESM `.js` import extensions required by the TypeScript setup.

## Non-goals

Native TLS termination, Redis-backed rate limiting (in-memory now),
multi-region replication, firmware/hardware roots of trust (no devices).
