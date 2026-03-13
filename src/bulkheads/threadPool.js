'use strict';

const path   = require('path');
const Piscina = require('piscina');
const config  = require('../config');
const logger  = require('../utils/logger');

/**
 * Thread Pool Manager — creates one Piscina worker pool per tenant tier.
 *
 * This is the "thread bulkhead": each tier's requests are executed by its own,
 * bounded set of worker threads. A burst of free-tier work cannot consume all
 * CPU threads, leaving pro/enterprise threads idle and unaffected.
 */

const workerFile = path.resolve(__dirname, '../workers/dataWorker.js');

const threadPools = {};
// Track per-tier queued/active counts manually because Piscina exposes them
const stats = {};

for (const tier of config.tiers) {
  const maxThreads = config.threadPools[tier];

  threadPools[tier] = new Piscina({
    filename:   workerFile,
    maxThreads: maxThreads,
    // Piscina uses a FIFO queue; reject immediately if queue is full
    maxQueue:   maxThreads * 2,
  });

  stats[tier] = { active: 0, queued: 0 };

  logger.info(`Thread pool created [tier=${tier}, maxThreads=${maxThreads}]`);
}

/**
 * Run a task on the tier's dedicated thread pool.
 * @param {string} tier
 * @param {{ tier: string, forceError: boolean }} workerData
 * @returns {Promise<any>}
 */
async function runOnPool(tier, workerData) {
  const pool = threadPools[tier];
  if (!pool) throw new Error(`Unknown tier: ${tier}`);

  stats[tier].queued++;
  try {
    const result = await pool.run(workerData);
    return result;
  } finally {
    stats[tier].queued = Math.max(0, stats[tier].queued - 1);
  }
}

/**
 * Returns live metrics for a tier's thread pool.
 * @param {string} tier
 * @returns {{ active: number, queued: number, poolSize: number }}
 */
function getThreadPoolMetrics(tier) {
  const pool = threadPools[tier];
  return {
    active:   pool ? pool.threads.length - (pool.queueSize || 0) : 0,
    queued:   pool ? pool.queueSize || 0 : 0,
    poolSize: config.threadPools[tier],
  };
}

/**
 * Destroys all worker pools (called on shutdown).
 */
async function destroyAll() {
  await Promise.all(Object.values(threadPools).map((p) => p.destroy()));
}

module.exports = { runOnPool, getThreadPoolMetrics, destroyAll };
