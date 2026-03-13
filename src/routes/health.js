'use strict';

const express = require('express');

const router = express.Router();

/**
 * GET /health
 * Lightweight liveness probe.
 */
router.get('/', (_req, res) => {
  res.status(200).json({ status: 'healthy' });
});

module.exports = router;
