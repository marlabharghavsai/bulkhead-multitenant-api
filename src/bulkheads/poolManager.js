'use strict';

const { Pool } = require('pg');
const config   = require('../config');
const logger   = require('../utils/logger');

/**
 * Pool Manager — creates and exposes one independent pg.Pool per tenant tier.
 *
 * This is the "connection bulkhead": each tier has its own bounded pool so
 * that a flood of free-tier DB requests can never exhaust connections that
 * pro/enterprise tenants rely on.
 */

const pools = {};

for (const tier of config.tiers) {
  const poolCfg = config.pools[tier];

  pools[tier] = new Pool({
    connectionString: config.databaseUrl,
    max:                      poolCfg.max,
    idleTimeoutMillis:        poolCfg.idleTimeoutMillis,
    connectionTimeoutMillis:  poolCfg.connectionTimeoutMillis,
  });

  pools[tier].on('error', (err) => {
    logger.error(`Unexpected error on idle client [${tier} pool]`, { error: err.message });
  });

  logger.info(`DB connection pool created [tier=${tier}, max=${poolCfg.max}]`);
}

/**
 * Returns the pg.Pool for the given tier.
 * @param {string} tier
 * @returns {import('pg').Pool}
 */
function getPool(tier) {
  const pool = pools[tier];
  if (!pool) throw new Error(`Unknown tier: ${tier}`);
  return pool;
}

/**
 * Returns live metrics for a tier's connection pool.
 * @param {string} tier
 * @returns {{ active: number, idle: number, pending: number, max: number }}
 */
function getPoolMetrics(tier) {
  const pool = getPool(tier);
  return {
    active:  pool.totalCount - pool.idleCount,
    idle:    pool.idleCount,
    pending: pool.waitingCount,
    max:     config.pools[tier].max,
  };
}

/**
 * Gracefully end all pools (called on shutdown).
 */
async function closeAll() {
  await Promise.all(Object.values(pools).map((p) => p.end()));
}

module.exports = { getPool, getPoolMetrics, closeAll };
