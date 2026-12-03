import { createHash, createPublicKey, verify } from 'crypto';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';

type StoredJwk = Record<string, string | boolean | undefined>;

export interface SignatureHeaders {
  keyId: string;
  timestamp: string;
  nonce: string;
  contentDigest: string;
  signature: string;
}

/**
 * Build the canonical string that gets signed.
 * `path` MUST be the full request target — pathname plus query string (e.g.
 * "/v1/pages?cursor=abc&limit=20") — so query parameters are covered by the
 * signature. For query-less requests this is just the pathname.
 */
export function buildCanonicalRequest(input: {
  method: string;
  path: string;
  timestamp: string;
  nonce: string;
  contentDigest: string;
}): string {
  return [
    input.method.toUpperCase(),
    input.path,
    input.timestamp,
    input.nonce,
    input.contentDigest,
  ].join('\n');
}

export function createContentDigest(body: string): string {
  const digest = createHash('sha256').update(body).digest('base64');
  return `sha-256=:${digest}:`;
}

export function parseContentDigest(contentDigest: string): string | null {
  const match = /^sha-256=:([A-Za-z0-9+/=]+):$/.exec(contentDigest.trim());
  return match ? match[1] : null;
}

export function normalizeSignatureHeader(signature: string): string {
  return signature.trim().replace(/^:/, '').replace(/:$/, '');
}

export function decodeBase64Url(value: string): Buffer {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(`${normalized}${padding}`, 'base64');
}

export function verifyBodyDigest(body: string, contentDigest: string): boolean {
  return createContentDigest(body) === contentDigest;
}

export function validateEd25519PublicJwk(publicJwk: StoredJwk): boolean {
  if (publicJwk.kty !== 'OKP' || publicJwk.crv !== 'Ed25519' || typeof publicJwk.x !== 'string') {
    return false;
  }

  try {
    createPublicKey({
      key: publicJwk,
      format: 'jwk',
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Optional post-quantum algorithm. 'ml-dsa-65' is NIST FIPS 204.
 * ZenBin JWK convention (not a standard): { kty: 'OKP', crv: 'ML-DSA-65',
 * x: base64url of the 1952-byte public key }.
 */
export type PqcScheme = 'ml-dsa-65';

/**
 * Signature scheme selector.
 * - ed25519: legacy keys (classical signature only).
 * - hybrid-ed25519-ml-dsa-65: keys with both materials; BOTH required.
 * - ml-dsa-65: PQC-only keys; the primary signature headers carry ML-DSA-65.
 */
export type SignatureScheme = 'ed25519' | 'hybrid-ed25519-ml-dsa-65' | 'ml-dsa-65';

export const ML_DSA_65_PUBLIC_KEY_BYTES = 1952;
export const ML_DSA_65_SIGNATURE_BYTES = 3309;

/** Validate an ML-DSA-65 public JWK in ZenBin's {kty, crv, x} convention. */
export function validateMlDsa65PublicJwk(publicJwk: StoredJwk): boolean {
  if (publicJwk.kty !== 'OKP' || publicJwk.crv !== 'ML-DSA-65' || typeof publicJwk.x !== 'string') {
    return false;
  }
  try {
    return Buffer.from(publicJwk.x, 'base64url').length === ML_DSA_65_PUBLIC_KEY_BYTES;
  } catch {
    return false;
  }
}

/** Verify an ML-DSA-65 signature over the canonical request bytes. */
export function verifyMlDsa65Signature(input: {
  publicJwk: StoredJwk;
  canonical: string;
  signature: string;
}): boolean {
  if (!validateMlDsa65PublicJwk(input.publicJwk)) return false;
  try {
    const publicKey = new Uint8Array(Buffer.from(input.publicJwk.x as string, 'base64url'));
    const signature = new Uint8Array(decodeBase64Url(normalizeSignatureHeader(input.signature)));
    if (signature.length !== ML_DSA_65_SIGNATURE_BYTES) return false;
    return ml_dsa65.verify(signature, new Uint8Array(Buffer.from(input.canonical, 'utf-8')), publicKey);
  } catch {
    return false;
  }
}

export interface VerifySignatureInput {
  publicJwk?: StoredJwk;
  canonical: string;
  signature?: string;
  /**
   * Defaults to 'ed25519'. Callers resolve it from the stored key: a key
   * carrying PQC material must use the hybrid scheme, which fails closed
   * when the PQC signature is absent.
   */
  scheme?: SignatureScheme;
  pqcPublicJwk?: StoredJwk;
  pqcSignature?: string;
}

/**
 * Algorithm-agnostic signature verification — the single choke point for all
 * request/token authentication. PQC migration lands here, not in callers.
 */
export function verifySignature(input: VerifySignatureInput): boolean {
  const scheme = input.scheme
    ?? (input.publicJwk && input.pqcPublicJwk
      ? 'hybrid-ed25519-ml-dsa-65'
      : input.pqcPublicJwk ? 'ml-dsa-65' : 'ed25519');
  if (scheme === 'ed25519') {
    if (!input.publicJwk || !input.signature) return false;
    return verifyEd25519Signature({ publicJwk: input.publicJwk, canonical: input.canonical, signature: input.signature });
  }
  if (scheme === 'ml-dsa-65') {
    if (!input.pqcPublicJwk || !input.signature) return false;
    return verifyMlDsa65Signature({ publicJwk: input.pqcPublicJwk, canonical: input.canonical, signature: input.signature });
  }
  if (!input.publicJwk || !input.signature || !input.pqcPublicJwk || !input.pqcSignature) return false;
  return verifyEd25519Signature({ publicJwk: input.publicJwk, canonical: input.canonical, signature: input.signature })
    && verifyMlDsa65Signature({ publicJwk: input.pqcPublicJwk, canonical: input.canonical, signature: input.pqcSignature });
}

/** Resolve the scheme from a stored key's available materials. */
export function resolveSchemeForKey(key: { publicJwk?: StoredJwk; pqcPublicJwk?: StoredJwk }): SignatureScheme {
  if (key.publicJwk && key.pqcPublicJwk) return 'hybrid-ed25519-ml-dsa-65';
  if (key.pqcPublicJwk) return 'ml-dsa-65';
  return 'ed25519';
}

/**
 * Verify a request for a stored key. The primary signature headers always
 * carry the key's primary signature (Ed25519 for legacy keys, ML-DSA-65 for
 * PQC-only keys); the PQC headers carry the second signature for hybrid keys.
 */
export function verifyForKey(input: {
  key: { publicJwk?: StoredJwk; pqcPublicJwk?: StoredJwk };
  canonical: string;
  signature?: string;
  pqcSignature?: string;
}): boolean {
  const scheme = resolveSchemeForKey(input.key);
  const { publicJwk, pqcPublicJwk } = input.key;
  if (scheme === 'hybrid-ed25519-ml-dsa-65') {
    if (!publicJwk || !pqcPublicJwk) return false;
    return verifySignature({
      scheme,
      publicJwk,
      canonical: input.canonical,
      signature: input.signature,
      pqcPublicJwk,
      pqcSignature: input.pqcSignature,
    });
  }
  if (scheme === 'ml-dsa-65') {
    if (!pqcPublicJwk) return false;
    return verifySignature({ scheme, canonical: input.canonical, pqcPublicJwk, signature: input.signature });
  }
  if (!publicJwk) return false;
  return verifySignature({ scheme, publicJwk, canonical: input.canonical, signature: input.signature });
}

export function verifyEd25519Signature(input: {
  publicJwk: StoredJwk;
  canonical: string;
  signature: string;
}): boolean {
  const publicKey = createPublicKey({
    key: input.publicJwk,
    format: 'jwk',
  });

  return verify(
    null,
    Buffer.from(input.canonical, 'utf-8'),
    publicKey,
    decodeBase64Url(normalizeSignatureHeader(input.signature)),
  );
}
