'use strict';

const config = require('../config');

/**
 * Rate Limiter — sliding window counter keyed by tier.
 *
 * free:       100  req/min
 * pro:       1000  req/min
 * enterprise:  unlimited
 *
 * Window resets every 60 seconds for each tier independently.
 */

const windows = {}; // { tier: { count, windowStart } }

for (const tier of config.tiers) {
  windows[tier] = { count: 0, windowStart: Date.now() };
}

/**
 * Express middleware. Must be used AFTER tenantIdentifier so req.tier is set.
 */
function rateLimiter(req, res, next) {
  const tier  = req.tier;
  const limit = config.rateLimits[tier];

  // Enterprise has no rate limit
  if (limit === null) return next();

  const now    = Date.now();
  const window = windows[tier];

  // Reset window every 60 s
  if (now - window.windowStart >= 60_000) {
    window.count       = 0;
    window.windowStart = now;
  }

  window.count++;

  if (window.count > limit) {
    const retryAfter = Math.ceil((window.windowStart + 60_000 - now) / 1000);
    res.setHeader('Retry-After', retryAfter);
    return res.status(429).json({
      error:   'Too Many Requests',
      message: `Rate limit exceeded for '${tier}' tier (${limit} req/min). Retry after ${retryAfter}s.`,
      tier,
      limit,
    });
  }

  next();
}

/**
 * Returns snapshot of rate limit windows (for metrics / debug).
 */
function getRateLimitStats() {
  const now = Date.now();
  const result = {};
  for (const tier of config.tiers) {
    const w     = windows[tier];
    const limit = config.rateLimits[tier];
    result[tier] = {
      limit,
      current:     w.count,
      windowStart: new Date(w.windowStart).toISOString(),
      resetsIn:    Math.max(0, Math.ceil((w.windowStart + 60_000 - now) / 1000)),
    };
  }
  return result;
}

module.exports = { rateLimiter, getRateLimitStats };
