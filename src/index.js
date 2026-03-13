'use strict';

require('dotenv').config();

const express = require('express');
const config  = require('./config');
const logger  = require('./utils/logger');

// Pre-initialise the pool manager at startup so pools are ready
require('./bulkheads/poolManager');

// Routes
const healthRouter  = require('./routes/health');
const dataRouter    = require('./routes/data');
const metricsRouter = require('./routes/metrics');

const app = express();

// ── Global middleware ─────────────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// Request logging
app.use((req, _res, next) => {
  logger.info(`${req.method} ${req.path}`, {
    tier:      req.headers['x-tenant-tier'] || 'n/a',
    userAgent: req.headers['user-agent'],
  });
  next();
});

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/health',           healthRouter);
app.use('/api/data',         dataRouter);
app.use('/metrics/bulkheads', metricsRouter);

// ── 404 handler ───────────────────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: 'Not Found', message: 'The requested endpoint does not exist.' });
});

// ── Global error handler ──────────────────────────────────────────────────────
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  logger.error('Unhandled error', { error: err.message, stack: err.stack });
  res.status(500).json({ error: 'Internal Server Error', message: err.message });
});

// ── Server start ──────────────────────────────────────────────────────────────
if (require.main === module) {
  const server = app.listen(config.port, () => {
    logger.info(`🚀 Multi-Tenant Bulkhead API running on port ${config.port}`);
    logger.info(`   Tiers: ${config.tiers.join(', ')}`);
    logger.info(`   DB pool sizes  — free:${config.pools.free.max}  pro:${config.pools.pro.max}  enterprise:${config.pools.enterprise.max}`);
    logger.info(`   Thread pools   — free:${config.threadPools.free}  pro:${config.threadPools.pro}  enterprise:${config.threadPools.enterprise}`);
    logger.info(`   Rate limits    — free:${config.rateLimits.free}/min  pro:${config.rateLimits.pro}/min  enterprise:unlimited`);
  });

  // ── Graceful shutdown ─────────────────────────────────────────────────────────
  const { closeAll  } = require('./bulkheads/poolManager');
  const { destroyAll } = require('./bulkheads/threadPool');

  async function shutdown(signal) {
    logger.info(`${signal} received — shutting down gracefully`);
    server.close(async () => {
      try {
        await Promise.all([closeAll(), destroyAll()]);
        logger.info('All pools closed. Goodbye.');
        process.exit(0);
      } catch (e) {
        logger.error('Error during shutdown', { error: e.message });
        process.exit(1);
      }
    });
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT',  () => shutdown('SIGINT'));
}

module.exports = app; // for testing
