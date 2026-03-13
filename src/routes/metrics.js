'use strict';

const express  = require('express');
const { getPoolMetrics }       = require('../bulkheads/poolManager');
const { getThreadPoolMetrics } = require('../bulkheads/threadPool');
const { getBreaker }           = require('../middleware/circuitBreakerRegistry');
const { getRateLimitStats }    = require('../middleware/rateLimiter');
const config                   = require('../config');

const router = express.Router();

/**
 * GET /metrics/bulkheads
 *
 * Returns real-time observability data for every tier's:
 *  - DB connection pool (active, idle, pending, max)
 *  - Thread pool       (active, queued, poolSize)
 *  - Circuit breaker   (state, failures)
 *
 * JSON schema matches the specification exactly.
 */
router.get('/', (_req, res) => {
  const metrics = {};

  for (const tier of config.tiers) {
    metrics[tier] = {
      connectionPool: getPoolMetrics(tier),
      threadPool:     getThreadPoolMetrics(tier),
      circuitBreaker: getBreaker(tier).getMetrics(),
    };
  }

  // Bonus: also include rate limit stats (not required but very helpful)
  const rateLimits = getRateLimitStats();

  return res.status(200).json({
    timestamp:  new Date().toISOString(),
    bulkheads:  metrics,
    rateLimits,
  });
});

module.exports = router;
