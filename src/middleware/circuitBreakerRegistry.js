'use strict';

const { CircuitBreaker } = require('./circuitBreaker');
const config = require('../config');

/**
 * Circuit Breaker Registry — one CB instance per tenant tier.
 * Kept separate from the class file so the registry is a singleton.
 */
const breakers = {};

for (const tier of config.tiers) {
  breakers[tier] = new CircuitBreaker({
    failureThreshold: config.circuitBreaker.failureThreshold,
    timeoutMs:        config.circuitBreaker.timeoutMs,
  });
}

/**
 * Returns the CircuitBreaker for a given tier.
 * @param {string} tier
 * @returns {CircuitBreaker}
 */
function getBreaker(tier) {
  const cb = breakers[tier];
  if (!cb) throw new Error(`Unknown tier: ${tier}`);
  return cb;
}

/**
 * Express middleware — fast-fails with 503 when the tier's circuit is OPEN.
 * Must run AFTER tenantIdentifier.
 */
function circuitBreakerMiddleware(req, res, next) {
  const cb = getBreaker(req.tier);

  if (cb.isOpen()) {
    return res.status(503).json({
      error:   'Service Unavailable',
      message: `Circuit breaker OPEN for '${req.tier}' tier. Service temporarily unavailable.`,
      tier:    req.tier,
      circuitBreaker: cb.getMetrics(),
    });
  }

  next();
}

module.exports = { getBreaker, circuitBreakerMiddleware };
