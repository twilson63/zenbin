import 'dotenv/config';

// ZenBin Configuration
// Uses getters to ensure env vars are read at access time, not module load time

export const config = {
  // Server
  get port() { return parseInt(process.env.PORT || '3000', 10); },
  get host() { return process.env.HOST || '0.0.0.0'; },
  get baseUrl() { return process.env.BASE_URL || 'http://localhost:3000'; },

  // Storage
  get lmdbPath() { return process.env.LMDB_PATH || './data/zenbin.lmdb'; },

  // Limits
  get maxPayloadSize() { return parseInt(process.env.MAX_PAYLOAD_SIZE || '2097152', 10); },
  get maxImageSize() { return parseInt(process.env.MAX_IMAGE_SIZE || '5242880', 10); },
  get maxIdLength() { return parseInt(process.env.MAX_ID_LENGTH || '128', 10); },
  // Hard transport-level cap on request body size (bytes). Generous enough for a
  // base64-encoded max-size video upload (~50MB → ~67MB) plus JSON overhead;
  // per-route validation still enforces the real per-field limits.
  get maxRequestBodyBytes() { return parseInt(process.env.MAX_REQUEST_BODY_BYTES || '78643200', 10); },

  // Trust X-Forwarded-For / X-Real-IP headers only when behind a trusted proxy.
  get trustProxy() { return process.env.TRUST_PROXY === 'true'; },

  // Media settings
  allowedImageTypes: [
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/webp',
    'image/svg+xml',
  ],
  get videoStoragePath() { return process.env.VIDEO_STORAGE_PATH || './data/videos'; },
  get maxVideoSize() { return parseInt(process.env.MAX_VIDEO_SIZE || '52428800', 10); },
  allowedVideoTypes: [
    'video/mp4',
    'video/webm',
    'video/ogg',
    'video/quicktime',
  ],

  // Rate Limiting
  get rateLimitWindowMs() { return parseInt(process.env.RATE_LIMIT_WINDOW_MS || '60000', 10); },
  get rateLimitMaxRequests() { return parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '100', 10); },

  // Proxy
  get proxyTimeoutMs() { return parseInt(process.env.PROXY_TIMEOUT_MS || '30000', 10); },
  get proxyMaxRequestSize() { return parseInt(process.env.PROXY_MAX_REQUEST_SIZE || '5242880', 10); },
  get proxyMaxResponseSize() { return parseInt(process.env.PROXY_MAX_RESPONSE_SIZE || '5242880', 10); },
  get proxyAllowedDomains() { return process.env.PROXY_ALLOWED_DOMAINS?.split(',').filter(Boolean) || []; },
  get proxyRateLimitMax() { return parseInt(process.env.PROXY_RATE_LIMIT_MAX || '5', 10); },
  get proxyRateLimitWindowMs() { return parseInt(process.env.PROXY_RATE_LIMIT_WINDOW_MS || '60000', 10); },
  get proxyMaxRedirects() { return parseInt(process.env.PROXY_MAX_REDIRECTS || '3', 10); },

  // Auth
  get auth() {
    return {
      // Historical sunset date for Ed25519-only keys. Since slice 4, new
      // Ed25519-only registrations are rejected outright (PQC_REQUIRED);
      // existing keys keep working.
      pqcSunsetDate: process.env.PQC_SUNSET_DATE || '2027-01-01',
      bcryptRounds: parseInt(process.env.AUTH_BCRYPT_ROUNDS || '10', 10),
      tokenLength: parseInt(process.env.AUTH_TOKEN_LENGTH || '32', 10),
      minPasswordLength: parseInt(process.env.AUTH_MIN_PASSWORD_LENGTH || '8', 10),
      maxFailedAttempts: parseInt(process.env.AUTH_MAX_FAILED_ATTEMPTS || '5', 10),
      failedAttemptWindowMs: parseInt(process.env.AUTH_FAILED_ATTEMPT_WINDOW_MS || '900000', 10),
      lockoutDurationMs: parseInt(process.env.AUTH_LOCKOUT_DURATION_MS || '900000', 10),
    };
  },

  signedPublishing: {
    maxTimestampSkewMs: parseInt(process.env.SIGNED_PUBLISHING_MAX_TIMESTAMP_SKEW_MS || '300000', 10),
    nonceTtlMs: parseInt(process.env.SIGNED_PUBLISHING_NONCE_TTL_MS || '300000', 10),
  },

  ﻿// CAP Access Token (self-signed temporary URL tokens)
  capToken: {
    maxTtlSeconds: parseInt(process.env.CAP_TOKEN_MAX_TTL_SECONDS || '86400', 10),
  },

  get admin() {
    return {
      ['token']: process.env.ADMIN_TOKEN || '',
    };
  },

  // Analytics
  get posthogKey() { return process.env.POSTHOG_KEY || ''; },
  get posthogHost() { return process.env.POSTHOG_HOST || 'https://us.i.posthog.com'; },

  // Free Tier
  get freeTier() {
    return {
      monthlyLimit: parseInt(process.env.FREE_TIER_MONTHLY_LIMIT || '100', 10),
      monthlyWindowMs: parseInt(process.env.FREE_TIER_WINDOW_MS || '2592000000', 10),
    };
  },

  // Subdomains
  get subdomains() {
    return {
      enabled: process.env.SUBDOMAINS_ENABLED !== 'false',
      maxLength: parseInt(process.env.SUBDOMAIN_MAX_LENGTH || '63', 10),
      maxPagesPerSubdomain: parseInt(process.env.SUBDOMAIN_MAX_PAGES || '10000', 10),
      reservedNames: (process.env.SUBDOMAIN_RESERVED_NAMES || 'www,api,mail,admin,blog,docs,help,support,status,billing,account,accounts,app,apps,dashboard,cdn,static,assets,img,images,image,forum,forums,wiki,news,m,dev,staging,test,testing,sandbox,beta,alpha,lab,labs,store,shop,pricing,legal,privacy,terms,security, careers,jobs,contact,about,home').split(',').filter(Boolean),
      baseDomain: process.env.SUBDOMAIN_BASE_DOMAIN || 'zenbin.org',
    };
  },

  // Custom domains. The default provider intentionally cannot activate hosts;
  // configure a managed edge adapter before enabling production routing.
  get customDomains() {
    return {
      enabled: process.env.CUSTOM_DOMAINS_ENABLED !== 'false',
      provider: process.env.CUSTOM_DOMAINS_PROVIDER || 'unconfigured',
      routingTarget: process.env.CUSTOM_DOMAINS_ROUTING_TARGET || 'domains.zenbin.org',
    };
  },

  // Stripe Billing
  get stripe() {
    return {
      secretKey: process.env.STRIPE_SECRET_KEY || '',
      webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
      proPriceId: process.env.STRIPE_PRO_PRICE_ID || '',
      enterprisePriceId: process.env.STRIPE_ENTERPRISE_PRICE_ID || '',
      checkoutSuccessUrl: process.env.STRIPE_CHECKOUT_SUCCESS_URL || `${config.baseUrl}/billing/success`,
      portalReturnUrl: process.env.STRIPE_PORTAL_RETURN_URL || config.baseUrl,
    };
  },

  // Sharding (Content-Addressed Storage)
  get sharding() {
    return {
      enabled: process.env.SHARDING_ENABLED === 'true',
      shardCount: parseInt(process.env.SHARD_COUNT || '1', 10),
      hashLength: parseInt(process.env.SHARD_HASH_LENGTH || '16', 10),
      metadataPath: process.env.SHARD_METADATA_PATH || '',
    };
  },
} as const;

// Validation
export const ID_PATTERN = /^[A-Za-z0-9._-]+$/;
