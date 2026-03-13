'use strict';

require('dotenv').config();

/**
 * Central configuration for bulkhead pools, rate limits, and circuit breakers.
 * All values are driven by environment variables with safe defaults.
 */
const TIERS = ['free', 'pro', 'enterprise'];

const config = {
  port: parseInt(process.env.API_PORT || '8080', 10),
  databaseUrl: process.env.DATABASE_URL || 'postgresql://user:password@db:5432/tenantdb',

  tiers: TIERS,

  pools: {
    free: {
      max: parseInt(process.env.FREE_POOL_MAX || '5', 10),
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    },
    pro: {
      max: parseInt(process.env.PRO_POOL_MAX || '20', 10),
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    },
    enterprise: {
      max: parseInt(process.env.ENTERPRISE_POOL_MAX || '50', 10),
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    },
  },

  threadPools: {
    free:       parseInt(process.env.FREE_THREAD_POOL_SIZE       || '10', 10),
    pro:        parseInt(process.env.PRO_THREAD_POOL_SIZE        || '30', 10),
    enterprise: parseInt(process.env.ENTERPRISE_THREAD_POOL_SIZE || '60', 10),
  },

  rateLimits: {
    free:       parseInt(process.env.FREE_RATE_LIMIT || '100',  10),
    pro:        parseInt(process.env.PRO_RATE_LIMIT  || '1000', 10),
    enterprise: null, // unlimited
  },

  circuitBreaker: {
    failureThreshold: parseInt(process.env.CIRCUIT_BREAKER_FAILURE_THRESHOLD || '5',     10),
    timeoutMs:        parseInt(process.env.CIRCUIT_BREAKER_TIMEOUT_MS        || '30000', 10),
  },
};

module.exports = config;
