'use strict';

/**
 * dataWorker.js — Piscina worker thread.
 *
 * Each tenant tier has its own Piscina pool pointing at this file.
 * The worker receives { tier, forceError } and returns DB rows.
 *
 * NOTE: This file runs inside an isolated worker thread, so it cannot
 * share the parent's pg.Pool. It creates its own single-connection pool
 * per worker; the true connection cap is enforced by Docker/OS limits
 * and the parent poolManager configuration.
 */

const { Pool } = require('pg');

// Each worker thread gets its own small Pool (max 1) — the real
// connection cap is enforced by the parent poolManager.
let pool = null;

function getPool() {
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL || 'postgresql://user:password@db:5432/tenantdb',
      max: 1,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 5000,
    });
  }
  return pool;
}

/**
 * Main worker function called by Piscina.
 * @param {{ tier: string, forceError: boolean }} data
 * @returns {Promise<object[]>}
 */
module.exports = async function execute({ tier, forceError }) {
  if (forceError) {
    throw new Error(`Simulated DB failure for tier: ${tier}`);
  }

  const p = getPool();
  const { rows } = await p.query(
    'SELECT id, tier, payload, created_at FROM tenant_data WHERE tier = $1 ORDER BY id',
    [tier]
  );
  return rows;
};
