const http = require('http');

const API_HOST = 'http://localhost:8080';
const DATA_URL = `${API_HOST}/api/data`;
const METRICS_URL = `${API_HOST}/metrics/bulkheads`;

const makeRequest = (tier, forceError = false) => {
  return new Promise((resolve) => {
    const url = new URL(DATA_URL + (forceError ? '?force_error=true' : ''));
    const req = http.request(url, {
      method: 'GET',
      headers: { 'X-Tenant-Tier': tier }
    }, (res) => {
      resolve(res.statusCode);
      res.on('data', () => {});
    });
    req.on('error', (err) => resolve(500));
    req.end();
  });
};

const sendRequests = async (tier, count, label) => {
  console.log(`\n  ${label}`);
  const promises = Array.from({ length: count }, () => makeRequest(tier));
  const results = await Promise.all(promises);
  
  const stats = results.reduce((acc, code) => {
    acc[code] = (acc[code] || 0) + 1;
    return acc;
  }, {});

  console.log(`    200 OK          : ${stats[200] || 0}`);
  console.log(`    429 Too Many    : ${stats[429] || 0}`);
  console.log(`    503 Unavailable : ${stats[503] || 0}`);
  const other = Object.keys(stats).filter(k => !['200', '429', '503'].includes(k));
  if (other.length) {
    other.forEach(k => console.log(`    ${k}              : ${stats[k]}`));
  }
};

const getMetrics = () => {
  return new Promise((resolve) => {
    http.get(METRICS_URL, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve(JSON.parse(data)));
    });
  });
};

const runAndExit = async () => {
  try {
    console.log("[Phase 1] Baseline — 5 requests per tier");
    await sendRequests('free', 5, 'FREE tier');
    await sendRequests('pro', 5, 'PRO tier');
    await sendRequests('enterprise', 5, 'ENTERPRISE tier');

    console.log("\n[Phase 2] Flooding FREE tier (150 requests)");
    await Promise.all([
      sendRequests('free', 150, 'FREE tier (150 req)'),
      sendRequests('pro', 50, 'PRO tier (50 req)'),
      sendRequests('enterprise', 50, 'ENTERPRISE tier (50 req)')
    ]);

    console.log("\n[Phase 3] Metrics snapshot");
    const metrics = await getMetrics();
    console.log(JSON.stringify(metrics, null, 2));

    console.log("\n[Phase 4] Tripping the FREE tier circuit breaker");
    for (let i = 0; i < 6; i++) {
      const code = await makeRequest('free', true);
      console.log(`  Request ${i+1} -> HTTP ${code}`);
    }

    const { bulkheads } = await getMetrics();
    console.log(`  FREE state: ${bulkheads.free.circuitBreaker.state}, failures: ${bulkheads.free.circuitBreaker.failures}`);
    console.log(`  PRO state: ${bulkheads.pro.circuitBreaker.state}, failures: ${bulkheads.pro.circuitBreaker.failures}`);

    console.log("\n[Phase 5] Proving PRO & ENTERPRISE tiers unaffected");
    await sendRequests('pro', 10, 'PRO tier (10 req while FREE is OPEN)');
    await sendRequests('enterprise', 10, 'ENTERPRISE tier (10 req while FREE is OPEN)');

    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

runAndExit();
