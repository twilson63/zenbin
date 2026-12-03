# Features map — ZenBin

One row per feature: behaviour, where it lives, how it is proven.

| Feature | Behaviour | Source paths | Proven by |
|---|---|---|---|
| Publish page | POST /v1/pages/:id creates/replaces page, signed-agent auth | `src/routes/pages.ts`, `src/middleware/signedAgent.ts` | `src/test/api.test.ts` |
| Render page | GET /p/:id serves sandboxed HTML + CSP; /raw /md /image /video variants | `src/routes/render.ts` | `src/test/api.test.ts` (CSP assertion) |
| Subdomains | Claim/list/delete, per-subdomain page render | `src/routes/subdomains.ts`, `src/routes/subdomainRender.ts` | `src/test/api.test.ts` |
| Agent key registration | POST /v1/keys/register stores Ed25519 JWK + fingerprint | `src/routes/keys.ts`, `src/utils/fingerprint.ts` | `src/test/api.test.ts` |
| Signed reads | signToRead pages require Ed25519 signed GET | `src/middleware/signToRead.ts` | `src/test/api.test.ts` |
| CAP tokens | Self-signed temporary URL tokens for private pages | `src/utils/auth.ts` (`verifyCapToken`) | `src/test/cap-token.test.ts` |
| Page passwords/tokens | bcrypt passwords, SHA-256 URL tokens | `src/utils/auth.ts` | `src/test/auth.test.ts` |
| API keys + free tier | JWT HS256 portal keys; IP+UA monthly bucket fallback | `src/middleware/verifyApiKey.ts` | `src/test/api.test.ts` |
| Admin | Token-gated key/subdomain management | `src/routes/adminKeys.ts`, `src/routes/adminSubdomains.ts`, `src/middleware/adminAuth.ts` | `src/test/api.test.ts` |
| Billing | Stripe checkout/portal/webhook, plan quotas | `src/routes/billing.ts` | `src/test/billing-*.test.ts` |
| Public logs | Append-only activity logs, managed writers, ownership transfer | `src/routes/logs.ts`, `src/storage/logs.ts` | `src/test/logs.test.ts`, `scripts/logs.e2e.mjs` |
| Proxy | SSRF-guarded external fetch with strict rate limit | `src/routes/proxy.ts`, `src/utils/ssrf.ts` | `src/test/proxy.test.ts` |
| Agent discovery | llms.txt, well-known docs, agent instructions | `src/routes/agent.ts`, `src/routes/wellKnown.ts`, `src/docs/*` | `src/test/well-known.test.ts` |
| Validation/rules | Input validation, provenance rules, error codes | `src/utils/validation.ts`, `src/rules.ts`, `src/errors.ts` | `src/test/rules.test.ts`, `src/test/errors.test.ts` |
| Fingerprints | 43-char base64url SHA-256 key fingerprints | `src/utils/fingerprint.ts`, `src/storage/db.ts` | `src/test/fingerprint.test.ts` |

Commands: `npm test` (Vitest), `npx tsc --noEmit` (typecheck),
`npm run build` (`tsc`, excludes `src/test`).
