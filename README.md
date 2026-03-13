# Resilient Multi-Tenant API with Bulkhead Pattern

A production-grade Node.js/Express REST API demonstrating the **Bulkhead Pattern** for SaaS resource isolation. Each tenant tier (`free`, `pro`, `enterprise`) runs with its own isolated database connection pool, worker thread pool, rate limiter, and circuit breaker — ensuring that activity in one tier cannot degrade others.

---

## Architecture

```
                    ┌─────────────────────────────────────────────────┐
                    │                  Express API                     │
  HTTP Request ────▶│  tenantIdentifier → rateLimiter → circuitBreaker│
  X-Tenant-Tier     └──────────────┬──────────────────────────────────┘
                                   │  dispatch to tier's thread pool
                    ┌──────────────▼──────────────┐
                    │       Thread Bulkheads        │
                    │  free[10]  pro[30]  ent[60]  │  (Piscina worker pools)
                    └──────────────┬───────────────┘
                                   │  database query
                    ┌──────────────▼──────────────┐
                    │    DB Connection Bulkheads    │
                    │   free[5]  pro[20]  ent[50]  │  (pg.Pool instances)
                    └──────────────┬───────────────┘
                                   │
                         PostgreSQL Database
```

### Bulkhead Resources per Tier

| Tier       | DB Pool Max | Thread Pool | Rate Limit  | Rate Limited |
|------------|-------------|-------------|-------------|--------------|
| free       | 5           | 10 threads  | 100 req/min | Yes (429)    |
| pro        | 20          | 30 threads  | 1000 req/min| Yes (429)    |
| enterprise | 50          | 60 threads  | Unlimited   | No           |

### Circuit Breaker Behaviour

| State     | Trigger                          | Behaviour                         |
|-----------|----------------------------------|-----------------------------------|
| CLOSED    | Default                          | Requests pass through normally    |
| OPEN      | 5 consecutive failures           | Fast-fail with `503`              |
| HALF_OPEN | 30 s after opening               | One probe request allowed         |

---

## Project Structure

```
.
├── docker-compose.yml        # Orchestrates api + db services
├── Dockerfile                # Multi-stage Node.js image
├── init-db.sql               # DB schema + seed data
├── .env.example              # Environment variable template
├── load-test.sh              # Load test script
├── package.json
├── src/
│   ├── index.js              # Express entry point + graceful shutdown
│   ├── config.js             # Centralised configuration
│   ├── bulkheads/
│   │   ├── poolManager.js    # Per-tier pg.Pool (DB bulkhead)
│   │   └── threadPool.js     # Per-tier Piscina worker pools (thread bulkhead)
│   ├── middleware/
│   │   ├── tenantIdentifier.js      # X-Tenant-Tier header validation
│   │   ├── rateLimiter.js           # Sliding-window rate limiting
│   │   ├── circuitBreaker.js        # CB state machine
│   │   └── circuitBreakerRegistry.js # Per-tier CB instances + middleware
│   ├── routes/
│   │   ├── health.js         # GET /health
│   │   ├── data.js           # GET /api/data
│   │   └── metrics.js        # GET /metrics/bulkheads
│   ├── workers/
│   │   └── dataWorker.js     # Piscina worker thread (DB query)
│   └── utils/
│       └── logger.js         # Winston logger
└── tests/
    ├── api.test.js           # Integration tests
    └── circuitBreaker.test.js # Unit tests
```

---

## Prerequisites

- **Docker** ≥ 20.10 and **Docker Compose** ≥ 1.29
- (Local dev only) **Node.js** ≥ 18, **npm** ≥ 9

---

## Quick Start

### 1. Clone and configure

```bash
# Copy the environment template
cp .env.example .env
# Edit .env if you want to customise passwords/ports
```

### 2. Build and run

```bash
docker-compose up --build
```

Both containers will start. The API is ready when you see:
```
api    | 🚀 Multi-Tenant Bulkhead API running on port 8080
```

### 3. Verify health

```bash
curl http://localhost:8080/health
# {"status":"healthy"}
```

---

## API Reference

### `GET /health`
Liveness check.
```
200 OK  →  {"status":"healthy"}
```

### `GET /api/data`
Retrieves tenant data. Passes through rate limiter and circuit breaker.

**Required header:** `X-Tenant-Tier: free | pro | enterprise`

**Optional query param:** `?force_error=true` — simulates a DB failure to trip the circuit breaker.

| Scenario                    | Status |
|-----------------------------|--------|
| Success                     | 200    |
| Missing/invalid tier header | 400    |
| Rate limit exceeded         | 429    |
| Circuit breaker OPEN        | 503    |

```bash
curl -H "X-Tenant-Tier: enterprise" http://localhost:8080/api/data
```

### `GET /metrics/bulkheads`
Real-time observability of all bulkheads.

```bash
curl http://localhost:8080/metrics/bulkheads
```

```json
{
  "timestamp": "2026-03-13T08:45:00.000Z",
  "bulkheads": {
    "free": {
      "connectionPool": { "active": 0, "idle": 5, "pending": 0, "max": 5 },
      "threadPool":     { "active": 0, "queued": 0, "poolSize": 10 },
      "circuitBreaker": { "state": "CLOSED", "failures": 0 }
    },
    "pro": { ... },
    "enterprise": { ... }
  },
  "rateLimits": { ... }
}
```

---

## Load Testing

The `load-test.sh` script runs 5 phases automatically:

1. **Baseline** — 5 requests per tier (all should be 200)
2. **Flood** — 150 FREE + 50 PRO + 50 ENTERPRISE requests concurrently
3. **Metrics snapshot** — live pool/CB state after flood
4. **Circuit breaker trip** — 6 forced errors on FREE tier
5. **Isolation proof** — POST-flood PRO and ENTERPRISE requests succeed

```bash
bash load-test.sh
# Or against a remote host:
bash load-test.sh http://your-server:8080
```

**Expected output:**
```
[Phase 2] Flooding FREE tier (150 requests — limit is 100/min)
  FREE tier (150 req)
    200 OK          : 100
    429 Too Many    : 50
  PRO tier  (50 req)
    200 OK          : 50
  ENTERPRISE tier (50 req)
    200 OK          : 50
```

---

## Circuit Breaker Demo

```bash
# Trip the FREE tier circuit breaker (5 failures needed)
for i in {1..6}; do
  curl -s -o /dev/null -w "HTTP %{http_code}\n" \
    -H "X-Tenant-Tier: free" \
    "http://localhost:8080/api/data?force_error=true"
done

# Check CB state — free should be OPEN, others CLOSED
curl -s http://localhost:8080/metrics/bulkheads | python3 -m json.tool

# PRO tier unaffected
curl -H "X-Tenant-Tier: pro" http://localhost:8080/api/data
```

---

## Environment Variables

See [`.env.example`](.env.example) for the full list. Key variables:

| Variable                          | Default | Description                              |
|-----------------------------------|---------|------------------------------------------|
| `API_PORT`                        | 8080    | Listening port                           |
| `DATABASE_URL`                    | —       | Postgres connection string               |
| `FREE_POOL_MAX`                   | 5       | Max DB connections for free tier         |
| `PRO_POOL_MAX`                    | 20      | Max DB connections for pro tier          |
| `ENTERPRISE_POOL_MAX`             | 50      | Max DB connections for enterprise tier   |
| `FREE_THREAD_POOL_SIZE`           | 10      | Worker threads for free tier             |
| `PRO_THREAD_POOL_SIZE`            | 30      | Worker threads for pro tier              |
| `ENTERPRISE_THREAD_POOL_SIZE`     | 60      | Worker threads for enterprise tier       |
| `FREE_RATE_LIMIT`                 | 100     | Free tier req/min limit                  |
| `PRO_RATE_LIMIT`                  | 1000    | Pro tier req/min limit                   |
| `CIRCUIT_BREAKER_FAILURE_THRESHOLD` | 5     | Failures before CB opens                 |
| `CIRCUIT_BREAKER_TIMEOUT_MS`      | 30000   | MS before CB transitions to HALF_OPEN    |

---

## Running Tests

```bash
# Install dependencies
npm install

# Run tests (does not require a running database)
npm test
```

---

## Security Notes

- The API runs as a non-root user inside the Docker container.
- In production, add JWT/API-key validation in `tenantIdentifier.js` to prevent header spoofing.
- The `X-Tenant-Tier` header should be set by a trusted API gateway/proxy, not exposed directly to end users.
- Never commit `.env` — only `.env.example` is tracked.

---

## Stopping the Stack

```bash
docker-compose down          # Stop and remove containers
docker-compose down -v       # Also remove the postgres volume
```
