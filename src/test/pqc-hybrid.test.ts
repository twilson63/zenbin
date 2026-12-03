import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Hono } from 'hono';
import { rmSync } from 'fs';
import { sign } from 'crypto';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { requireSignedAgent } from '../middleware/signedAgent.js';
import { keys } from '../routes/keys.js';
import { initDatabase, closeDatabase, getAgentKey } from '../storage/db.js';
import { createServices, type Services } from '../services/container.js';
import {
  validateMlDsa65PublicJwk,
  verifySignature,
  buildCanonicalRequest,
} from '../utils/httpSignature.js';
import {
  generateHybridTestSigner,
  generatePqcOnlyTestSigner,
  generateTestSigner,
  createHybridTestSigner,
  createPqcOnlyTestSigner,
  createTestSigner,
  jsonHybridCapSignedRequest,
  jsonPqcOnlyCapSignedRequest,
  jsonCapSignedRequest,
  type HybridTestSigner,
  type PqcOnlyTestSigner,
  type TestSigner,
} from './helpers/signing.js';

const TEST_DB_PATH = './data/test-pqc-hybrid.lmdb';
const TEST_DB_SUFFIXES = ['', '-subdomains', '-custom-domains', '-agent-keys', '-nonces', '-audit', '-owner-index', '-recipient-index'];

const services = createServices();
const app = new Hono<{ Variables: { services: Services } }>();
app.use('*', async (c, next) => {
  c.set('services', services);
  await next();
});
app.route('/v1/keys', keys);
app.post('/v1/echo', requireSignedAgent, (c) => c.json({ ok: true, keyId: c.get('signedAgent').key.keyId }));

let hybrid: HybridTestSigner;
let classic: TestSigner;

beforeAll(async () => {
  for (const suffix of TEST_DB_SUFFIXES) {
    try { rmSync(`${TEST_DB_PATH}${suffix}`, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  process.env.LMDB_PATH = TEST_DB_PATH;
  initDatabase();
  hybrid = await createHybridTestSigner(`pqc-hybrid-${Date.now()}`);
  classic = await createTestSigner(`pqc-classic-${Date.now()}`);
});

afterAll(async () => {
  await closeDatabase();
  for (const suffix of TEST_DB_SUFFIXES) {
    try { rmSync(`${TEST_DB_PATH}${suffix}`, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

const CANONICAL = buildCanonicalRequest({
  method: 'POST',
  path: '/v1/echo',
  timestamp: '2026-12-03T00:00:00.000Z',
  nonce: 'test-nonce-12345678',
  contentDigest: 'sha-256=:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=:',
});

function pqcSign(canonical: string, secretKey: Uint8Array): string {
  const sig = ml_dsa65.sign(new Uint8Array(Buffer.from(canonical, 'utf-8')), secretKey);
  return `:${Buffer.from(sig).toString('base64url')}:`;
}

describe('validateMlDsa65PublicJwk', () => {
  it('accepts a well-formed ML-DSA-65 JWK', () => {
    expect(validateMlDsa65PublicJwk(hybrid.pqcPublicJwk)).toBe(true);
  });

  it('rejects wrong crv, wrong key length, and missing x', () => {
    expect(validateMlDsa65PublicJwk({ kty: 'OKP', crv: 'Ed25519', x: hybrid.pqcPublicJwk.x })).toBe(false);
    expect(validateMlDsa65PublicJwk({ kty: 'OKP', crv: 'ML-DSA-65', x: 'aGVsbG8' })).toBe(false);
    expect(validateMlDsa65PublicJwk({ kty: 'OKP', crv: 'ML-DSA-65' })).toBe(false);
    expect(validateMlDsa65PublicJwk({ kty: 'OKP', crv: 'ML-DSA-44', x: hybrid.pqcPublicJwk.x })).toBe(false);
  });
});

describe('verifySignature hybrid dispatch', () => {
  const classicalSigFor = (privateJwk: Record<string, string | boolean | undefined>) =>
    `:${sign(null, Buffer.from(CANONICAL, 'utf-8'), { key: privateJwk, format: 'jwk' }).toString('base64url')}:`;

  it('accepts a valid hybrid pair', () => {
    expect(verifySignature({
      publicJwk: hybrid.publicJwk,
      canonical: CANONICAL,
      signature: classicalSigFor(hybrid.privateJwk),
      scheme: 'hybrid-ed25519-ml-dsa-65',
      pqcPublicJwk: hybrid.pqcPublicJwk,
      pqcSignature: pqcSign(CANONICAL, hybrid.pqcSecretKey),
    })).toBe(true);
  });

  it('rejects a tampered PQC signature on a hybrid key', () => {
    const other = ml_dsa65.keygen();
    expect(verifySignature({
      publicJwk: hybrid.publicJwk,
      canonical: CANONICAL,
      signature: classicalSigFor(hybrid.privateJwk),
      scheme: 'hybrid-ed25519-ml-dsa-65',
      pqcPublicJwk: hybrid.pqcPublicJwk,
      pqcSignature: pqcSign(CANONICAL, other.secretKey),
    })).toBe(false);
  });

  it('rejects a tampered classical signature on a hybrid key', () => {
    expect(verifySignature({
      publicJwk: hybrid.publicJwk,
      canonical: CANONICAL,
      signature: classicalSigFor(classic.privateJwk),
      scheme: 'hybrid-ed25519-ml-dsa-65',
      pqcPublicJwk: hybrid.pqcPublicJwk,
      pqcSignature: pqcSign(CANONICAL, hybrid.pqcSecretKey),
    })).toBe(false);
  });

  it('rejects a missing PQC signature when hybrid is required', () => {
    expect(verifySignature({
      publicJwk: hybrid.publicJwk,
      canonical: CANONICAL,
      signature: classicalSigFor(hybrid.privateJwk),
      scheme: 'hybrid-ed25519-ml-dsa-65',
    })).toBe(false);
  });

  it('keeps Ed25519-only verification working', () => {
    expect(verifySignature({
      publicJwk: classic.publicJwk,
      canonical: CANONICAL,
      signature: classicalSigFor(classic.privateJwk),
    })).toBe(true);
  });
});

describe('hybrid key registration and request auth', () => {
  it('registers a hybrid key and persists PQC material', async () => {
    const fresh = generateHybridTestSigner(`pqc-reg-${Date.now()}`);
    const res = await app.request('/v1/keys/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        keyId: fresh.keyId,
        publicJwk: fresh.publicJwk,
        pqcPublicJwk: fresh.pqcPublicJwk,
      }),
    });
    expect(res.status).toBe(201);
    const stored = getAgentKey(fresh.keyId);
    expect(stored?.pqcScheme).toBe('ml-dsa-65');
    expect(stored?.pqcFingerprint).toBe(fresh.pqcFingerprint);
  });

  it('rejects Ed25519-only registration with PQC_REQUIRED', async () => {
    const fresh = generateTestSigner(`pqc-reg-classic-${Date.now()}`);
    const res = await app.request('/v1/keys/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyId: fresh.keyId, publicJwk: fresh.publicJwk }),
    });
    expect(res.status).toBe(400);
    const body = await res.json() as Record<string, unknown>;
    expect(body.error_code).toBe('PQC_REQUIRED');
  });

  it('registers a PQC-only key with ML-DSA-65 alone', async () => {
    const fresh = generatePqcOnlyTestSigner(`pqc-reg-pqconly-${Date.now()}`);
    const res = await app.request('/v1/keys/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyId: fresh.keyId, pqcPublicJwk: fresh.pqcPublicJwk }),
    });
    expect(res.status).toBe(201);
    const stored = getAgentKey(fresh.keyId);
    expect(stored?.pqcScheme).toBe('ml-dsa-65');
    expect(stored?.publicJwk).toBeUndefined();
    expect(stored?.publicKeyFingerprint).toBe(fresh.pqcFingerprint);
    const payload = await res.json() as Record<string, unknown>;
    expect(payload.pqcScheme).toBe('ml-dsa-65');
    expect(payload.pqcFingerprint).toBe(fresh.pqcFingerprint);
  });

  it('rejects an invalid PQC JWK with 400', async () => {
    const fresh = generateHybridTestSigner(`pqc-reg-bad-${Date.now()}`);
    const res = await app.request('/v1/keys/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        keyId: fresh.keyId,
        publicJwk: fresh.publicJwk,
        pqcPublicJwk: { kty: 'OKP', crv: 'ML-DSA-65', x: 'aGVsbG8' },
      }),
    });
    expect(res.status).toBe(400);
  });

  it('authorizes a fully hybrid-signed request', async () => {
    const res = await app.request(
      '/v1/echo',
      jsonHybridCapSignedRequest({ signer: hybrid, method: 'POST', path: '/v1/echo', body: {} }),
    );
    expect(res.status).toBe(200);
  });

  it('rejects a hybrid-key request missing the PQC signature', async () => {
    const res = await app.request(
      '/v1/echo',
      jsonCapSignedRequest({ signer: hybrid, method: 'POST', path: '/v1/echo', body: {} }),
    );
    expect(res.status).toBe(401);
  });

  it('still authorizes Ed25519-only keys without PQC headers', async () => {
    const res = await app.request(
      '/v1/echo',
      jsonCapSignedRequest({ signer: classic, method: 'POST', path: '/v1/echo', body: {} }),
    );
    expect(res.status).toBe(200);
  });
});

describe('PQC-only keys (ML-DSA-65 alone)', () => {
  let pqcOnly: PqcOnlyTestSigner;

  beforeAll(async () => {
    pqcOnly = await createPqcOnlyTestSigner(`pqc-only-${Date.now()}`);
  });

  it('verifies ML-DSA-65 alone through verifySignature', () => {
    expect(verifySignature({
      scheme: 'ml-dsa-65',
      canonical: CANONICAL,
      pqcPublicJwk: pqcOnly.pqcPublicJwk,
      signature: pqcSign(CANONICAL, pqcOnly.pqcSecretKey),
    })).toBe(true);
  });

  it('rejects a tampered ML-DSA-65 signature', () => {
    const other = ml_dsa65.keygen();
    expect(verifySignature({
      scheme: 'ml-dsa-65',
      canonical: CANONICAL,
      pqcPublicJwk: pqcOnly.pqcPublicJwk,
      signature: pqcSign(CANONICAL, other.secretKey),
    })).toBe(false);
  });

  it('authorizes a PQC-only signed request via primary headers', async () => {
    const res = await app.request(
      '/v1/echo',
      jsonPqcOnlyCapSignedRequest({ signer: pqcOnly, method: 'POST', path: '/v1/echo', body: {} }),
    );
    expect(res.status).toBe(200);
  });

  it('rejects a PQC-only request with a forged signature', async () => {
    const req = jsonPqcOnlyCapSignedRequest({ signer: pqcOnly, method: 'POST', path: '/v1/echo', body: {} });
    const headers = req.headers as Record<string, string>;
    const other = ml_dsa65.keygen();
    const tampered = ml_dsa65.sign(
      new Uint8Array(Buffer.from('tampered-canonical', 'utf-8')),
      other.secretKey,
    );
    headers['CAP-Signature'] = `:${Buffer.from(tampered).toString('base64url')}:`;
    const res = await app.request('/v1/echo', { ...req, headers } as RequestInit);
    expect(res.status).toBe(401);
  });
});
