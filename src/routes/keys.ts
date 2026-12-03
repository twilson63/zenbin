import { Hono } from 'hono';
import { validateEd25519PublicJwk, validateMlDsa65PublicJwk } from '../utils/httpSignature.js';
import { computeFingerprint } from '../utils/fingerprint.js';
import { ErrorCodes, errorResponse } from '../errors.js';
import type { Services } from '../services/container.js';

const keys = new Hono();

function getServices(c: any): Services {
  return c.get('services')!;
}

keys.post('/register', async (c) => {
  let body: {
    keyId?: string;
    publicJwk?: Record<string, string | boolean | undefined>;
    pqcPublicJwk?: Record<string, string | boolean | undefined>;
  };

  try {
    body = await c.req.json();
  } catch {
    return errorResponse(ErrorCodes.INVALID_JSON, 'Invalid JSON body', 400);
  }

  if (!body.keyId || typeof body.keyId !== 'string') {
    return errorResponse(ErrorCodes.INVALID_REQUEST, 'keyId is required', 400);
  }

  // Since slice 4, new keys are ML-DSA-65 (PQC-only or hybrid). The classical
  // Ed25519 JWK is optional legacy material; existing keys are unaffected.
  const hasClassical = body.publicJwk !== undefined;

  const trimmedKeyId = body.keyId.trim();
  if (!trimmedKeyId) {
    return errorResponse(ErrorCodes.INVALID_REQUEST, 'keyId is required', 400);
  }

  if (trimmedKeyId.length > 128) {
    return errorResponse(ErrorCodes.PAGE_INVALID_ID, 'keyId must be 128 characters or less', 400);
  }

  if (!/^[A-Za-z0-9._:-]+$/.test(trimmedKeyId)) {
    return errorResponse(ErrorCodes.INVALID_REQUEST, 'keyId may only contain letters, numbers, dots, underscores, colons, and hyphens', 400);
  }

  if (hasClassical && (typeof body.publicJwk !== 'object' || !validateEd25519PublicJwk(body.publicJwk))) {
    return errorResponse(ErrorCodes.INVALID_REQUEST, 'publicJwk must be a valid Ed25519 public JWK', 400);
  }

  // PQC is mandatory for new keys — no silent downgrade to classical-only.
  if (typeof body.pqcPublicJwk !== 'object' || !validateMlDsa65PublicJwk(body.pqcPublicJwk)) {
    return errorResponse(ErrorCodes.PQC_REQUIRED, 'pqcPublicJwk (ML-DSA-65) is required for new keys', 400);
  }

  const services = getServices(c);
  const existing = services.keys.get(trimmedKeyId);
  if (existing) {
    return errorResponse(ErrorCodes.KEY_ALREADY_EXISTS, `Signing key '${trimmedKeyId}' already exists`, 409);
  }

  // Identity fingerprint follows the primary auth key: classical when present,
  // otherwise the PQC key.
  const primaryForFingerprint = (hasClassical ? body.publicJwk : body.pqcPublicJwk) as { x: string };
  const key = await services.keys.save({
    keyId: trimmedKeyId,
    publicKeyFingerprint: computeFingerprint(primaryForFingerprint),
    ...(hasClassical ? { publicJwk: body.publicJwk } : {}),
    pqcPublicJwk: body.pqcPublicJwk,
    pqcScheme: 'ml-dsa-65' as const,
    pqcFingerprint: computeFingerprint(body.pqcPublicJwk as { x: string }),
    scopes: [],
    status: 'active',
  });

  await services.audit.save({
    action: 'self_register_key',
    targetType: 'agent_key',
    keyId: key.keyId,
    status: 'accepted',
    metadata: {
      self_service: true,
    },
  });

  return c.json({
    keyId: key.keyId,
    publicKeyFingerprint: key.publicKeyFingerprint,
    pqcScheme: key.pqcScheme,
    pqcFingerprint: key.pqcFingerprint,
    status: key.status,
    scopes: key.scopes,
    created_at: key.created_at,
    updated_at: key.updated_at,
  }, 201);
});

// GET /:keyId/jwk — Get the public JWK for a signing key (provenance verification)
keys.get('/:keyId/jwk', (c) => {
  const keyId = decodeURIComponent(c.req.param('keyId'));
  const services = getServices(c);
  const agentKey = services.keys.get(keyId);

  if (!agentKey) {
    return errorResponse(ErrorCodes.KEY_NOT_FOUND, 'Key not found', 404);
  }

  if (agentKey.status === 'revoked') {
    return errorResponse(ErrorCodes.KEY_REVOKED, 'Key has been revoked', 410);
  }

  return c.json({
    keyId: agentKey.keyId,
    ...(agentKey.publicJwk ? { publicJwk: agentKey.publicJwk } : {}),
    ...(agentKey.pqcPublicJwk ? {
      pqcScheme: agentKey.pqcScheme,
      pqcPublicJwk: agentKey.pqcPublicJwk,
      pqcFingerprint: agentKey.pqcFingerprint,
    } : {}),
    publicKeyFingerprint: agentKey.publicKeyFingerprint,
    status: agentKey.status,
    created_at: agentKey.created_at,
  });
});

export { keys };