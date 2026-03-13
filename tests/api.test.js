'use strict';

const request = require('supertest');
const app     = require('../src/index');

describe('GET /health', () => {
  it('returns 200 with status healthy', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'healthy' });
  });
});

describe('GET /api/data', () => {
  it('returns 400 when X-Tenant-Tier header is missing', async () => {
    const res = await request(app).get('/api/data');
    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Bad Request');
  });

  it('returns 400 for an invalid tier value', async () => {
    const res = await request(app)
      .get('/api/data')
      .set('X-Tenant-Tier', 'superduper');
    expect(res.status).toBe(400);
  });

  it('accepts valid tier headers', async () => {
    for (const tier of ['free', 'pro', 'enterprise']) {
      const res = await request(app)
        .get('/api/data')
        .set('X-Tenant-Tier', tier);
      // May be 200 (DB available) or 500/503 (no DB in unit tests)
      expect([200, 500, 503]).toContain(res.status);
    }
  }, 20_000); // Allow up to 20 s — each tier may wait on the pg connection timeout (~5 s) when DB is not running
});

describe('GET /metrics/bulkheads', () => {
  it('returns 200 with bulkheads for all tiers', async () => {
    const res = await request(app).get('/metrics/bulkheads');
    expect(res.status).toBe(200);

    const { bulkheads } = res.body;
    expect(bulkheads).toBeDefined();

    for (const tier of ['free', 'pro', 'enterprise']) {
      expect(bulkheads[tier]).toBeDefined();
      expect(bulkheads[tier].connectionPool).toBeDefined();
      expect(bulkheads[tier].threadPool).toBeDefined();
      expect(bulkheads[tier].circuitBreaker).toBeDefined();
      expect(['CLOSED', 'OPEN', 'HALF_OPEN']).toContain(
        bulkheads[tier].circuitBreaker.state
      );
    }
  });

  it('reports correct max pool sizes', async () => {
    const res = await request(app).get('/metrics/bulkheads');
    const { bulkheads } = res.body;

    expect(bulkheads.free.connectionPool.max).toBe(5);
    expect(bulkheads.pro.connectionPool.max).toBe(20);
    expect(bulkheads.enterprise.connectionPool.max).toBe(50);

    expect(bulkheads.free.threadPool.poolSize).toBe(10);
    expect(bulkheads.pro.threadPool.poolSize).toBe(30);
    expect(bulkheads.enterprise.threadPool.poolSize).toBe(60);
  });
});
