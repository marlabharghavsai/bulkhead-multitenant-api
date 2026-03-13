#!/usr/bin/env bash
# ============================================================
# load-test.sh
# Demonstrates bulkhead isolation:
#   - FREE tier gets hammered → triggers 429 rate limiting
#   - PRO and ENTERPRISE tiers receive steady traffic → always 200
#
# Prerequisites: curl (already available in most systems)
# Usage:  bash load-test.sh [API_HOST]
# ============================================================

set -euo pipefail

API_HOST="${1:-http://localhost:8080}"
DATA_URL="${API_HOST}/api/data"
METRICS_URL="${API_HOST}/metrics/bulkheads"

# Colours
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m' # No Colour

echo ""
echo -e "${CYAN}================================================================${NC}"
echo -e "${CYAN}  Multi-Tenant Bulkhead API — Load Test${NC}"
echo -e "${CYAN}  Target: ${API_HOST}${NC}"
echo -e "${CYAN}================================================================${NC}"
echo ""

# ── Helper: send N requests and count status codes ──────────────────────────
send_requests() {
  local tier="$1"
  local count="$2"
  local label="$3"
  local ok=0 limited=0 unavail=0 other=0

  for _ in $(seq 1 "$count"); do
    status=$(curl -s -o /dev/null -w "%{http_code}" \
      -H "X-Tenant-Tier: ${tier}" \
      "${DATA_URL}")
    case "$status" in
      200)  ((ok++))       ;;
      429)  ((limited++))  ;;
      503)  ((unavail++))  ;;
      *)    ((other++))    ;;
    esac
  done

  echo -e "  ${label}"
  echo -e "    ${GREEN}200 OK${NC}            : ${ok}"
  echo -e "    ${YELLOW}429 Too Many${NC}     : ${limited}"
  echo -e "    ${RED}503 Unavailable${NC}  : ${unavail}"
  [ "$other" -gt 0 ] && echo -e "    Other            : ${other}"
  echo ""
}

# ── Phase 1: Baseline check ──────────────────────────────────────────────────
echo -e "${CYAN}[Phase 1] Baseline — 5 requests per tier${NC}"
send_requests "free"       5 "FREE tier"
send_requests "pro"        5 "PRO tier"
send_requests "enterprise" 5 "ENTERPRISE tier"

# ── Phase 2: Hammer FREE tier to trigger rate limiting ──────────────────────
echo -e "${CYAN}[Phase 2] Flooding FREE tier (150 requests — limit is 100/min)${NC}"
echo -e "  Concurrently sending 50 PRO requests and 50 ENTERPRISE requests..."
echo ""

# Run all three in background, collect pids
(send_requests "free" 150 "FREE tier (150 req)") &
FREE_PID=$!

(send_requests "pro"  50  "PRO tier  (50 req)") &
PRO_PID=$!

(send_requests "enterprise" 50 "ENTERPRISE tier (50 req)") &
ENT_PID=$!

wait "$FREE_PID"
wait "$PRO_PID"
wait "$ENT_PID"

# ── Phase 3: Metrics snapshot ────────────────────────────────────────────────
echo -e "${CYAN}[Phase 3] Metrics snapshot${NC}"
echo ""
curl -s "${METRICS_URL}" | python3 -m json.tool 2>/dev/null \
  || curl -s "${METRICS_URL}"
echo ""

# ── Phase 4: Circuit breaker test ───────────────────────────────────────────
echo -e "${CYAN}[Phase 4] Tripping the FREE tier circuit breaker${NC}"
echo "  Sending 6 forced-error requests to /api/data?force_error=true for FREE tier..."
echo ""

for i in $(seq 1 6); do
  status=$(curl -s -o /dev/null -w "%{http_code}" \
    -H "X-Tenant-Tier: free" \
    "${DATA_URL}?force_error=true")
  echo "  Request $i → HTTP $status"
done

echo ""
echo -e "${CYAN}  Circuit breaker state after forced errors:${NC}"
curl -s "${METRICS_URL}" | python3 -c "
import json, sys
data = json.load(sys.stdin)
bh = data.get('bulkheads', data)
for tier in ['free','pro','enterprise']:
  cb = bh[tier]['circuitBreaker']
  print(f'  {tier:12s}: state={cb[\"state\"]:10s}  failures={cb[\"failures\"]}')
" 2>/dev/null || curl -s "${METRICS_URL}"
echo ""

# ── Phase 5: Prove other tiers unaffected ────────────────────────────────────
echo -e "${CYAN}[Phase 5] Proving PRO & ENTERPRISE tiers unaffected${NC}"
send_requests "pro"        10 "PRO tier  (10 requests while FREE CB is OPEN)"
send_requests "enterprise" 10 "ENTERPRISE tier (10 requests while FREE CB is OPEN)"

echo -e "${CYAN}================================================================${NC}"
echo -e "${CYAN}  Load test complete. Review results above.${NC}"
echo -e "${CYAN}  Expected: FREE shows 429/503; PRO & ENTERPRISE show 200.${NC}"
echo -e "${CYAN}================================================================${NC}"
echo ""
