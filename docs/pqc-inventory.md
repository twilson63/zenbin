# PQC inventory — ZenBin

NSA Dec-2026 advisory ("Immediate Actions to Push Toward Post-Quantum"):
inventory public-key algorithms, digital signatures, and firmware validation;
prioritize CNSA 2.0. This file is that inventory. Direct NSA page fetch was
blocked (HTTP 403); advisory details corroborated via secondary reporting.

## Quantum-vulnerable (Shor) — migrate

| Use | Algorithm | Source |
|---|---|---|
| Agent request signing + verification | Ed25519 | `src/utils/httpSignature.ts` (`verifySignature` choke point), callers `src/middleware/signedAgent.ts`, `src/middleware/verifyApiKey.ts`, `src/utils/logSignature.ts`, `src/utils/auth.ts` (`verifyCapToken`), `src/routes/verify.ts` |
| Agent key registration / storage | Ed25519 JWK (`kty OKP`, `crv Ed25519`) | `src/routes/keys.ts`, `src/storage/db.ts` (`saveAgentKey`, `getAgentKey`) |
| Key fingerprints | SHA-256 over Ed25519 bytes (binds identity to a vulnerable key) | `src/utils/fingerprint.ts`, `src/storage/db.ts` backfill |
| CAP access tokens | Ed25519 self-signed tokens | `src/utils/auth.ts` (`parseCapToken`, `verifyCapToken`), `src/test/cap-token.test.ts` |

Primary risk is **signature forgery** (fake pages, fake logs, token minting),
not decryption of stored data.

## Quantum-safe (symmetric / hash) — keep

| Use | Algorithm | Source |
|---|---|---|
| Page passwords | bcrypt (`config.auth.bcryptRounds`) | `src/utils/auth.ts` |
| URL tokens, Content-Digest, ETags, sharding hash | SHA-256 (~128-bit post-Grover, acceptable) | `src/utils/auth.ts`, `src/utils/httpSignature.ts`, `src/utils/etag.ts`, `src/sharding/router.ts` |
| Portal API keys | JWT HS256 (HMAC + server secret) | `src/middleware/verifyApiKey.ts` (`ZENBIN_JWT_SECRET`) |
| Stripe webhook verify | HMAC-SHA256 via Stripe SDK | `src/routes/billing.ts` |
| Admin token compare | constant-time SHA-256 compare | `src/middleware/adminAuth.ts` |

## Edge / vendor — operator checklist (outside repo)

- [ ] TLS 1.3 with hybrid KEM (X25519+ML-KEM) at the edge — no TLS code in repo
- [ ] Stripe SDK / platform PQC readiness tracking
- [ ] `ZENBIN_JWT_SECRET` rotation procedure

## Migration path

1. Slice 1 (done): `verifySignature()` choke point + this inventory.
2. Slice 2 (done): hybrid Ed25519 + ML-DSA-65 (FIPS 204 via
   `@noble/post-quantum`) dispatch in `verifySignature`; optional
   `pqcPublicJwk/pqcScheme/pqcFingerprint` on agent keys; `CAP-PQC-Signature` /
   `X-Zenbin-PQC-Signature` second-signature headers; registration accepts and
   strictly validates `pqcPublicJwk`. CAP tokens and `/v1/verify` stay
   Ed25519-only (deferred: token format version bump).
3. Slice 3 (done, superseded by slice 4): soft sunset notice as 2027-01-01.
4. Slice 4 (done): PQC_REQUIRED enforcement on both registration routes —
   new keys must carry `pqcPublicJwk` (ML-DSA-65 alone or hybrid with
   Ed25519); Ed25519 JWK optional. Request auth verifies per stored scheme
   via `verifyForKey()`; CAP tokens stay Ed25519-only (PQC-only keys cannot
   mint them); `/v1/verify` follows the stored scheme. All agent docs and
   the zenbin skill are PQC-first.
