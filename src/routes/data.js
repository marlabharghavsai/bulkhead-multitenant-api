'use strict';

const express  = require('express');
const { tenantIdentifier }        = require('../middleware/tenantIdentifier');
const { rateLimiter }             = require('../middleware/rateLimiter');
const { circuitBreakerMiddleware, getBreaker } = require('../middleware/circuitBreakerRegistry');
const { runOnPool }               = require('../bulkheads/threadPool');
const logger                      = require('../utils/logger');

const router = express.Router();

/**
 * GET /api/data
 *
 * Pipeline:
 *   1. tenantIdentifier  — parse & validate X-Tenant-Tier header
 *   2. rateLimiter       — enforce per-tier request quota
 *   3. circuitBreaker    — fast-fail if the tier's CB is OPEN
 *   4. dispatch to the tier's thread pool → worker queries DB
 *
 * Query param: ?force_error=true  → simulates a DB failure (trips CB)
 */
router.get(
  '/',
  tenantIdentifier,
  rateLimiter,
  circuitBreakerMiddleware,
  async (req, res) => {
    const { tier } = req;
    const forceError = req.query.force_error === 'true';
    const cb = getBreaker(tier);

    try {
      const rows = await runOnPool(tier, { tier, forceError });
      cb.recordSuccess();

      logger.info('Data request succeeded', { tier, rowCount: rows.length });
      return res.status(200).json(rows);
    } catch (err) {
      cb.recordFailure();
      logger.error('Data request failed', { tier, error: err.message, forceError });

      // If the CB just opened, surface 503
      if (cb.isOpen() || cb.getMetrics().state === 'OPEN') {
        return res.status(503).json({
          error:   'Service Unavailable',
          message: `Backend failure for '${tier}' tier. Circuit breaker may be open.`,
          tier,
          details: err.message,
        });
      }

      return res.status(500).json({
        error:   'Internal Server Error',
        message: `Failed to retrieve data for '${tier}' tier.`,
        tier,
        details: err.message,
      });
    }
  }
);

module.exports = router;
