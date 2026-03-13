'use strict';

const config = require('../config');

const VALID_TIERS = new Set(config.tiers);

/**
 * Tenant Identifier Middleware.
 *
 * Reads the X-Tenant-Tier header, validates it, and attaches req.tier.
 * Returns 400 if the header is missing or contains an unknown tier value.
 */
function tenantIdentifier(req, res, next) {
  const tier = req.headers['x-tenant-tier'];

  if (!tier) {
    return res.status(400).json({
      error:   'Bad Request',
      message: 'Missing required header: X-Tenant-Tier',
      validValues: [...VALID_TIERS],
    });
  }

  const normalized = tier.toLowerCase().trim();

  if (!VALID_TIERS.has(normalized)) {
    return res.status(400).json({
      error:   'Bad Request',
      message: `Invalid X-Tenant-Tier value: '${tier}'. Must be one of: ${[...VALID_TIERS].join(', ')}`,
      validValues: [...VALID_TIERS],
    });
  }

  req.tier = normalized;
  next();
}

module.exports = { tenantIdentifier };
