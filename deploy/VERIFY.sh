#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${1:-https://hairsalon.speshway.site}"
HTTP_URL="${BASE_URL/https:\/\//http:\/\/}"
CUSTOMER_TOKEN="${CUSTOMER_TOKEN:-}"
OTHER_APPT_ID="${OTHER_APPT_ID:-507f1f77bcf86cd799439011}"

echo "=== Verifying production security controls on $BASE_URL ==="

check_status() {
  local name="$1"
  local expected="$2"
  shift 2
  local actual
  actual=$(curl -s -o /dev/null -w "%{http_code}" "$@")
  if [[ "$actual" == "$expected" ]]; then
    echo "PASS [$name]: HTTP $actual"
  else
    echo "FAIL [$name]: expected HTTP $expected, got HTTP $actual"
    exit 1
  fi
}

# 1. Unauthenticated access must return 401
check_status "Unauth /auth/me" "401" "$BASE_URL/api/v1/auth/me"
check_status "Unauth /admin/analytics" "401" "$BASE_URL/api/v1/admin/analytics"
check_status "Unauth /user/appointments" "401" "$BASE_URL/api/v1/user/appointments"
check_status "Unauth /upload/single" "401" -X POST "$BASE_URL/api/v1/upload/single"

# 2. Role check (403) when CUSTOMER_TOKEN is provided
if [[ -n "$CUSTOMER_TOKEN" ]]; then
  check_status "Customer -> /admin/analytics (403)" "403" \
    -H "Authorization: Bearer $CUSTOMER_TOKEN" \
    "$BASE_URL/api/v1/admin/analytics"

  # 3. Cross-user IDOR must return 404
  check_status "Cross-user cancel IDOR (404)" "404" \
    -X POST -H "Authorization: Bearer $CUSTOMER_TOKEN" \
    -H "Content-Type: application/json" -d '{"reason":"verify"}' \
    "$BASE_URL/api/v1/user/appointments/$OTHER_APPT_ID/cancel"
fi

# 4. Dotfiles (/.env) must be blocked (403 or 404)
env_code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL/.env")
if [[ "$env_code" == "403" || "$env_code" == "404" ]]; then
  echo "PASS [/.env blocked]: HTTP $env_code"
else
  echo "FAIL [/.env blocked]: got HTTP $env_code"
  exit 1
fi

# 5. HTTP -> HTTPS redirect (301/308)
redir_code=$(curl -s -o /dev/null -w "%{http_code}" "$HTTP_URL/health")
if [[ "$redir_code" == "301" || "$redir_code" == "308" ]]; then
  echo "PASS [HTTPS redirect]: HTTP $redir_code"
else
  echo "WARN [HTTPS redirect]: got HTTP $redir_code"
fi

# 6. Security headers check
headers=$(curl -sI "$BASE_URL/health")
echo "$headers" | grep -qi "x-content-type-options: nosniff" && echo "PASS [X-Content-Type-Options]" || { echo "FAIL [Missing X-Content-Type-Options]"; exit 1; }
echo "$headers" | grep -qi "content-security-policy:" && echo "PASS [Content-Security-Policy]" || { echo "FAIL [Missing CSP]"; exit 1; }
echo "$headers" | grep -qi "x-powered-by:" && { echo "FAIL [X-Powered-By exposed]"; exit 1; } || echo "PASS [X-Powered-By hidden]"

# 7. Rate limit check (429) on public-book burst
got_429=0
for i in $(seq 1 15); do
  code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/api/v1/appointments/public-book" \
    -H "Content-Type: application/json" -d '{}')
  if [[ "$code" == "429" ]]; then
    got_429=1
    break
  fi
done
if [[ "$got_429" == "1" ]]; then
  echo "PASS [Rate limit 429 triggered]"
else
  echo "WARN [Rate limit 429 not triggered within 15 requests]"
fi

echo "=== Verification complete ==="
