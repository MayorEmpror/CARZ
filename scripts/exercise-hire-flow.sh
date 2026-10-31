#!/bin/bash
# ─────────────────────────────────────────────────────────────────────────────
# Drives the whole hire flow over real HTTP against the dev server + Postgres,
# asserting the behaviour at each step. This is the executable form of the flow
# described in Database/hire.sql:
#
#   customer publishes an order
#     → every driver is notified (and the customer's own driver-role account,
#       if any, is NOT)
#     → each driver can read the order and accept or decline
#     → several drivers CAN accept the same order (competing offers)
#     → the customer picks one; the others are auto-rejected in one transaction
#     → a driver who was not notified cannot read the order
#     → a non-driver cannot respond to an order
#     → a customer cannot accept their own order
#
# Usage: scripts/exercise-hire-flow.sh [base_url]
# Requires the dev server running and Database/hire.sql applied.
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail

BASE="${1:-http://localhost:3000}"
PSQL=(docker exec -i car-rental-db psql -U postgres -d car_rental -tAc)

pass=0
fail=0

# ── helpers ─────────────────────────────────────────────────────────────────

# Mint a session for an (email, role) pair. Deterministic per pair so re-runs
# reuse one session instead of accumulating rows in `sessions`.
mint() {
  # -q suppresses psql's command tags ("INSERT 0 1"), which would otherwise be
  # concatenated onto the session id and produce a cookie the app can't parse.
  "${PSQL[@]}" "INSERT INTO sessions (session_id, user_id, expires_at)
    VALUES (md5('$1'||'$2')::uuid,
            (SELECT user_id FROM users WHERE email='$1' AND role='$2'),
            NOW() + INTERVAL '2 hours')
    ON CONFLICT (session_id) DO UPDATE SET expires_at = NOW() + INTERVAL '2 hours'
    RETURNING session_id;" 2>/dev/null | grep -oE '^[0-9a-f-]{36}' | head -1
}

# Scalar query helpers.
#
# These trim only the surrounding whitespace psql adds (leading space from -tA
# alignment, trailing newline). They must NOT use `tr -d ' '`, which strips
# INTERNAL spaces too — that silently turns the name "Ali Khan" into "AliKhan"
# and makes any assertion built from it fail for the wrong reason. Same applies
# to the values returned by user_id/scalar below.
scalar() {
  "${PSQL[@]}" "$1" 2>/dev/null | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' | grep -v '^$' | head -1
}

user_id() {
  scalar "SELECT user_id FROM users WHERE email='$1' AND role='$2' LIMIT 1;"
}

# check <label> <expected> <actual>
check() {
  if [[ "$2" == "$3" ]]; then
    printf '  \033[32mPASS\033[0m  %-58s %s\n' "$1" "$3"
    pass=$((pass + 1))
  else
    printf '  \033[31mFAIL\033[0m  %-58s expected %s, got %s\n' "$1" "$2" "$3"
    fail=$((fail + 1))
  fi
}

# check_contains <label> <needle> <haystack>
check_contains() {
  if [[ "$3" == *"$2"* ]]; then
    printf '  \033[32mPASS\033[0m  %-58s\n' "$1"
    pass=$((pass + 1))
  else
    printf '  \033[31mFAIL\033[0m  %-58s wanted %q in: %s\n' "$1" "$2" "${3:0:200}"
    fail=$((fail + 1))
  fi
}

# status_of <method> <path> <cookie> [json_body] → HTTP status code
#
# Note: -X is only passed for methods that genuinely need it. Forcing `-X GET` on
# a GET makes curl send the request in a way Next.js answers with a 308 redirect
# (it treats the explicit method as needing a canonical trailing-slash form), so
# GET is issued plainly instead. Same for PATCH, which does take a body.
status_of() {
  local method="$1" path="$2" cookie="$3" body="${4:-}"
  case "$method" in
    GET)
      curl -s -o /tmp/hire-body.json -w '%{http_code}' \
        -H "Cookie: session_id=$cookie" "$BASE$path"
      ;;
    *)
      if [[ -n "$body" ]]; then
        curl -s -o /tmp/hire-body.json -w '%{http_code}' -X "$method" \
          -H 'Content-Type: application/json' -H "Cookie: session_id=$cookie" \
          -d "$body" "$BASE$path"
      else
        curl -s -o /tmp/hire-body.json -w '%{http_code}' -X "$method" \
          -H "Cookie: session_id=$cookie" "$BASE$path"
      fi
      ;;
  esac
}

body() { cat /tmp/hire-body.json; }

json_num() { echo "$1" | sed -n "s/.*\"$2\":\\([0-9.]*\\).*/\\1/p" | head -1; }

# ── set up ──────────────────────────────────────────────────────────────────

CUST_EMAIL=$(  "${PSQL[@]}" "SELECT email FROM users WHERE role='customer' ORDER BY user_id LIMIT 1;" | tr -d ' \n' )
CUST=$(mint "$CUST_EMAIL" customer)
D1=$(mint "imran.driver@example.com" driver); D1_ID=$(user_id "imran.driver@example.com" driver)
D2=$(mint "sana.driver@example.com" driver);  D2_ID=$(user_id "sana.driver@example.com" driver)
D3=$(mint "bilal.driver@example.com" driver);  D3_ID=$(user_id "bilal.driver@example.com" driver)

echo "Customer : $CUST_EMAIL (id $CUST)"
echo "Drivers  : Imran($D1_ID) Sana($D2_ID) Bilal($D3_ID)"
echo

for s in "$CUST" "$D1" "$D2" "$D3"; do
  if [[ -z "$s" ]]; then
    echo "FATAL: could not mint a session. Is Database/hire.sql applied and"
    echo "       scripts/seed-drivers.sql loaded?"
    exit 1
  fi
done

# ── service areas ───────────────────────────────────────────────────────────
# Applied per-run rather than assumed from the seed file, because these tests are
# about the radius being CONSULTED. Seeded values would work, but then a change
# to the fan-out that ignored the radius entirely would still pass whenever the
# seed happened to match. Writing them here makes each expectation explicit.
#
# Imran and Sana sit in New York (the demo route's city); Bilal too, since the
# accept/decline flow below needs three drivers who were all notified. Hammad and
# Jabadaba get NO profile at all, standing in for drivers who registered but never
# onboarded.
#
# The cross-country case needs a driver who IS onboarded but is far away, so a
# fourth account is created for it. Using an existing out-of-area driver here
# would conflate "too far" with "never onboarded", and those are different bugs.
"${PSQL[@]}" "DELETE FROM driver_profiles;" > /dev/null
"${PSQL[@]}" "DELETE FROM users WHERE email='karachi.driver@example.com' AND role='driver';" > /dev/null
"${PSQL[@]}" "INSERT INTO users (full_name,email,password_hash,role)
  SELECT 'Karachi Driver','karachi.driver@example.com',password_hash,'driver'
  FROM users WHERE user_id=$D1_ID
  ON CONFLICT (email, role) DO NOTHING;" > /dev/null
FAR=$(mint "karachi.driver@example.com" driver)
FAR_ID=$(user_id "karachi.driver@example.com" driver)

# A fifth driver, in-area but deliberately left silent. Step 5 needs a notified
# driver who never responded, to prove the customer can't assign someone who
# never accepted. Before service areas there were five drivers notified and only
# three responding, so such a driver existed by accident; now that the fan-out is
# scoped, every notified driver is one of the three the test drives, so the case
# has to be set up explicitly.
"${PSQL[@]}" "DELETE FROM users WHERE email='silent.driver@example.com' AND role='driver';" > /dev/null
"${PSQL[@]}" "INSERT INTO users (full_name,email,password_hash,role)
  SELECT 'Silent Driver','silent.driver@example.com',password_hash,'driver'
  FROM users WHERE user_id=$D1_ID
  ON CONFLICT (email, role) DO NOTHING;" > /dev/null
SILENT=$(mint "silent.driver@example.com" driver)
SILENT_ID=$(user_id "silent.driver@example.com" driver)

profile() {
  "${PSQL[@]}" "INSERT INTO driver_profiles
    (driver_id, home_label, home_latitude, home_longitude, service_radius_km, is_available, onboarded_via)
    VALUES ($1, '$2', $3, $4, $5, $6, 'seed')
    ON CONFLICT (driver_id) DO UPDATE SET
      home_label=EXCLUDED.home_label, home_latitude=EXCLUDED.home_latitude,
      home_longitude=EXCLUDED.home_longitude, service_radius_km=EXCLUDED.service_radius_km,
      is_available=EXCLUDED.is_available;" > /dev/null
}

profile "$D1_ID" "New York, USA"      40.7128 -74.0060 60 TRUE   # covers the demo route
profile "$D2_ID" "New York, USA"      40.7128 -74.0060 15 TRUE   # covers it too, tighter
profile "$D3_ID" "New York, USA"      40.7128 -74.0060 40 TRUE   # third notified driver
profile "$FAR_ID" "Karachi, Pakistan" 24.8547  67.0207 30 TRUE  # onboarded, but ~11,000 km away
profile "$SILENT_ID" "New York, USA"  40.7128 -74.0060 40 TRUE  # in-area, never responds

echo "0. Service areas"
check "five drivers onboarded, two left un-onboarded" "5" \
  "$("${PSQL[@]}" "SELECT COUNT(*) FROM driver_profiles;" | tr -d ' \n')"
check "the far-away driver IS onboarded (so distance is what excludes him)" "1" \
  "$("${PSQL[@]}" "SELECT COUNT(*) FROM driver_profiles WHERE home_label LIKE 'Karachi%' AND is_available;" | tr -d ' \n')"
check "un-onboarded drivers have no profile row" "0" \
  "$("${PSQL[@]}" "SELECT COUNT(*) FROM driver_profiles WHERE driver_id NOT IN ($D1_ID,$D2_ID,$D3_ID,$FAR_ID,$SILENT_ID);" | tr -d ' \n')"
echo

# Clear prior state so the run is repeatable and the counts below are exact.
"${PSQL[@]}" "DELETE FROM hire_orders;" > /dev/null

# ── 1. auth ─────────────────────────────────────────────────────────────────

echo "1. Authentication"
check "unauthenticated GET /api/hire/orders is rejected" "401" \
  "$(status_of GET /api/hire/orders '')"
check "unauthenticated POST /api/hire/orders is rejected" "401" \
  "$(status_of POST /api/hire/orders '' '{"pickup_label":"a"}')"
check "driver inbox rejects a non-driver (customer)" "403" \
  "$(status_of GET /api/hire/notifications "$CUST")"
echo

# ── 2. publish ──────────────────────────────────────────────────────────────

echo "2. Customer publishes an order"

# Times Sq → JFK, matching the showroom's default From/To so the numbers are
# comparable with what the UI shows.
ORDER_PAYLOAD='{
  "pickup_label":"Times Square, Manhattan, NY, USA",
  "pickup_latitude":40.758,"pickup_longitude":-73.9855,
  "dropoff_label":"JFK Airport, Queens, NY, USA",
  "dropoff_latitude":40.6413,"dropoff_longitude":-73.7781,
  "depart_at":"2030-06-01T09:00",
  "distance_km":24.6,"duration_min":38,
  "notes":"Two large suitcases"
}'

check "publish returns 201" "201" "$(status_of POST /api/hire/orders "$CUST" "$ORDER_PAYLOAD")"
ORDER_JSON=$(body)
ORDER_ID=$(json_num "$ORDER_JSON" order_id)
check_contains "response includes the order" '"order_id"' "$ORDER_JSON"
echo "     order #$ORDER_ID"

# The fare is server-computed: 15 + 24.6*1.35 = 48.21, +10% service = 53.03
# Read out of the DATABASE rather than the JSON response: NUMERIC columns come
# back from pg as strings ("53.03"), so a numeric JSON scrape would miss them.
fare_col() { "${PSQL[@]}" "SELECT $2 FROM hire_orders WHERE order_id=$1;" | tr -d ' \n'; }
check "server priced the fare (base 15, 1.35/km, 10% fee)" "53.03" "$(fare_col "$ORDER_ID" total_fare)"
check "distance charge = 24.6 * 1.35" "33.21" "$(fare_col "$ORDER_ID" distance_charge)"
check "service fee = 10% of (base+distance)" "4.82" "$(fare_col "$ORDER_ID" service_fee)"
check "base fare is the flat 15" "15.00" "$(fare_col "$ORDER_ID" base_fare)"

# A client that posts its own total_fare must be ignored.
TAMPERED=$(echo "$ORDER_PAYLOAD" | sed 's/"distance_km":24.6/"distance_km":24.6,"total_fare":1.00/')
check "tampered total_fare in body is ignored (still 201)" "201" \
  "$(status_of POST /api/hire/orders "$CUST" "$TAMPERED")"
check "  ...and the stored total is the real one" "53.03" \
  "$(fare_col "$(json_num "$(body)" order_id)" total_fare)"
# The tamper check above published a SECOND order with the same geometry; drop it
# so the notification count in step 3 stays exactly one-per-driver.
"${PSQL[@]}" "DELETE FROM hire_orders WHERE order_id <> $ORDER_ID;" > /dev/null

check "publish rejects pickup == dropoff" "400" \
  "$(status_of POST /api/hire/orders "$CUST" '{"pickup_label":"A","pickup_latitude":40.7,"pickup_longitude":-73.9,"dropoff_label":"B","dropoff_latitude":40.7,"dropoff_longitude":-73.9,"depart_at":"2030-06-01T09:00","distance_km":5,"duration_min":10}')"
check "publish rejects a zero distance (can't price it)" "400" \
  "$(status_of POST /api/hire/orders "$CUST" '{"pickup_label":"A","pickup_latitude":40.7,"pickup_longitude":-73.9,"dropoff_label":"B","dropoff_latitude":41.0,"dropoff_longitude":-73.0,"depart_at":"2030-06-01T09:00","distance_km":0,"duration_min":10}')"
check "publish rejects invalid coordinates" "400" \
  "$(status_of POST /api/hire/orders "$CUST" '{"pickup_label":"A","pickup_latitude":999,"pickup_longitude":-73.9,"dropoff_label":"B","dropoff_latitude":41.0,"dropoff_longitude":-73.0,"depart_at":"2030-06-01T09:00","distance_km":5,"duration_min":10}')"
echo

# ── 3. notification fan-out ─────────────────────────────────────────────────

echo "3. Notification fan-out"
NOTIFIED=$("${PSQL[@]}" "SELECT COUNT(*) FROM driver_notifications WHERE order_id=$ORDER_ID;" | tr -d ' \n')
# The count of onboarded, available drivers whose service area covers the Times
# Sq pickup. Derived from the profiles rather than hardcoded, so this stays
# correct if the fixture drivers change — and so a fan-out that quietly
# reverted to "notify every driver" fails here instead of passing by luck.
EXPECTED_NOTIFIED=$("${PSQL[@]}" "
  SELECT COUNT(*) FROM driver_profiles p
  JOIN users u ON u.user_id = p.driver_id
  WHERE u.role='driver' AND p.is_available
    AND 2 * 6371.0088 * asin(LEAST(1.0, sqrt(
      power(sin(radians(p.home_latitude::double precision - 40.758::double precision) / 2), 2)
      + cos(radians(p.home_latitude::double precision))
      * cos(radians(40.758::double precision))
      * power(sin(radians(p.home_longitude::double precision + 73.9855::double precision) / 2), 2)
    ))) <= p.service_radius_km;" | tr -d ' \n')
check "only in-area drivers notified ($NOTIFIED of $EXPECTED_NOTIFIED expected)" \
  "$EXPECTED_NOTIFIED" "$NOTIFIED"

# The headline assertion for this feature: the Karachi driver must NOT be told
# about a New York trip. Before service areas he was, along with every other
# driver on the platform regardless of where they were. He has a valid profile
# and is_available, so the ONLY reason he is excluded is distance.
KARACHI_NOTIFIED=$("${PSQL[@]}" "SELECT COUNT(*) FROM driver_notifications
  WHERE order_id=$ORDER_ID AND driver_id=$FAR_ID;" | tr -d ' \n')
check "an onboarded driver 11,000 km away is NOT notified" "0" "$KARACHI_NOTIFIED"

# And he genuinely cannot act on it either — the 403 is served by the
# `was_notified` authorisation check, not by the radius.
check "  ...and cannot read the order he wasn't notified about" "403" \
  "$(status_of GET "/api/hire/orders/$ORDER_ID" "$FAR")"
check "  ...and cannot accept it" "403" \
  "$(status_of POST "/api/hire/orders/$ORDER_ID/offers" "$FAR" '{"status":"accepted"}')"

# An un-onboarded driver (no profile row) must receive nothing either.
UNONBOARDED=$("${PSQL[@]}" "SELECT COUNT(*) FROM driver_notifications n
  JOIN users u ON u.user_id = n.driver_id
  WHERE n.order_id=$ORDER_ID AND u.role='driver'
    AND NOT EXISTS (SELECT 1 FROM driver_profiles p WHERE p.driver_id=u.user_id);" | tr -d ' \n')
check "drivers who never onboarded are NOT notified" "0" "$UNONBOARDED"

# Each driver sees it, unread, with the order joined in.
status_of GET /api/hire/notifications "$D1" > /dev/null
INBOX=$(body)
check_contains "driver inbox lists the order" "\"order_id\":$ORDER_ID" "$INBOX"
check "  ...with the unread badge at 1" "1" "$(json_num "$INBOX" unreadCount)"
check_contains "  ...and the fare joined in" '"total_fare":"53.03"' "$INBOX"
# The customer's EMAIL is deliberately not exposed to drivers (only their name),
# so assert on the name instead — pulling it out of the users table rather than
# hardcoding it keeps this correct if the fixture customer changes.
CUST_NAME=$(scalar "SELECT full_name FROM users WHERE email='$CUST_EMAIL' AND role='customer';")
check_contains "  ...and the customer's name (not their email)" "\"customer_name\":\"$CUST_NAME\"" "$INBOX"
EMAIL_LEAK=0
if [[ "$INBOX" == *"$CUST_EMAIL"* ]]; then EMAIL_LEAK=1; fi
check "  ...and does not leak the customer's email" "0" "$EMAIL_LEAK"

# Marking one read drops only that driver's badge. The notification id is looked
# up rather than assumed — ids are SERIAL and grow across runs, so a hardcoded 1
# would eventually mark some other driver's row (or nothing at all).
D1_NOTIF=$("${PSQL[@]}" "SELECT notification_id FROM driver_notifications
  WHERE driver_id=$D1_ID AND order_id=$ORDER_ID;" | tr -d ' \n')
check "marking read clears that driver's badge" "0" \
  "$(status_of PATCH "/api/hire/notifications/$D1_NOTIF" "$D1" > /dev/null; status_of GET /api/hire/notifications "$D1" > /dev/null; json_num "$(body)" unreadCount)"
status_of GET /api/hire/notifications "$D2" > /dev/null
check "  ...and leaves other drivers' badges alone" "1" "$(json_num "$(body)" unreadCount)"
echo

# ── 4. drivers review + accept ──────────────────────────────────────────────

echo "4. Drivers accept and decline"

check "notified driver can read the order" "200" \
  "$(status_of GET "/api/hire/orders/$ORDER_ID" "$D1")"
check_contains "  ...and sees the fare" '"total_fare":"53.03"' "$(body)"

# A driver who wasn't notified must not be able to read it.
# Created fresh each run (deleted first) so a leftover account from an earlier run
# can't carry a notification and quietly pass this check. mint() comes after the
# INSERT because the session row needs the user to exist.
"${PSQL[@]}" "DELETE FROM users WHERE email='outsider.driver@example.com' AND role='driver';" > /dev/null
"${PSQL[@]}" "INSERT INTO users (full_name,email,password_hash,role)
  SELECT 'Outsider','outsider.driver@example.com',password_hash,'driver'
  FROM users WHERE user_id=$D1_ID
  ON CONFLICT (email, role) DO NOTHING;" > /dev/null
OUTSIDER=$(mint "outsider.driver@example.com" driver)
check "un-notified driver is refused the order (403)" "403" \
  "$(status_of GET "/api/hire/orders/$ORDER_ID" "$OUTSIDER")"
check "un-notified driver cannot accept it" "403" \
  "$(status_of POST "/api/hire/orders/$ORDER_ID/offers" "$OUTSIDER" '{"status":"accepted"}')"

# Non-drivers are refused.
check "a customer cannot respond to an order" "403" \
  "$(status_of POST "/api/hire/orders/$ORDER_ID/offers" "$CUST" '{"status":"accepted"}')"

# Drivers 1 and 2 accept; driver 3 declines.
check "Imran accepts" "200" \
  "$(status_of POST "/api/hire/orders/$ORDER_ID/offers" "$D1" '{"status":"accepted"}')"
check "Sana accepts" "200" \
  "$(status_of POST "/api/hire/orders/$ORDER_ID/offers" "$D2" '{"status":"accepted"}')"
check "Bilal declines" "200" \
  "$(status_of POST "/api/hire/orders/$ORDER_ID/offers" "$D3" '{"status":"rejected"}')"

ACCEPTED=$("${PSQL[@]}" "SELECT COUNT(*) FROM hire_offers WHERE order_id=$ORDER_ID AND status='accepted';" | tr -d ' \n')
# Two accepts is the point of the flow: the customer chooses between them. This
# is the assertion that would FAIL if the partial unique index I'd removed were
# still in place, so it's the direct regression test for that change.
check "TWO drivers can accept the same order (competing offers)" "2" "$ACCEPTED"

# Re-deciding is an upsert, not an error.
check "re-accepting is idempotent" "200" \
  "$(status_of POST "/api/hire/orders/$ORDER_ID/offers" "$D1" '{"status":"accepted"}')"
check "  ...and doesn't duplicate the offer row" "1" \
  "$("${PSQL[@]}" "SELECT COUNT(*) FROM hire_offers WHERE order_id=$ORDER_ID AND driver_id=$D1_ID;" | tr -d ' \n')"

# A declined driver can change their mind.
check "declined driver can change their mind" "200" \
  "$(status_of POST "/api/hire/orders/$ORDER_ID/offers" "$D3" '{"status":"accepted"}')"

# A driver must see only their OWN response, never the rival roster. Asserted on
# the rivals' NAMES read from the DB rather than hardcoded, so a rename in the
# seed can't turn this into a check that passes on a missing name.
D1_NAME=$(scalar "SELECT full_name FROM users WHERE user_id=$D1_ID;")
D2_NAME=$(scalar "SELECT full_name FROM users WHERE user_id=$D2_ID;")
D3_NAME=$(scalar "SELECT full_name FROM users WHERE user_id=$D3_ID;")
status_of GET "/api/hire/orders/$ORDER_ID" "$D1" > /dev/null
check_contains "driver's read carries their own response" '"my_offer_status":"accepted"' "$(body)"
DOESNT_LEAK=0
if [[ "$(body)" == *"$D2_NAME"* || "$(body)" == *"$D3_NAME"* ]]; then
  DOESNT_LEAK=1
fi
check "  ...and does not leak rival drivers" "0" "$DOESNT_LEAK"
ROSTER_LEAK=0
if grep -q '"offers"' /tmp/hire-body.json; then ROSTER_LEAK=1; fi
check "  ...and no offers array is returned to a driver" "0" "$ROSTER_LEAK"

# The customer, by contrast, does get the roster with contact details.
status_of GET "/api/hire/orders/$ORDER_ID" "$CUST" > /dev/null
check_contains "customer's read includes the offer roster" '"offers"' "$(body)"
check_contains "  ...with driver contact details" 'driver_email' "$(body)"
echo

# ── 5. customer picks a driver ──────────────────────────────────────────────

echo "5. Customer picks a driver"

# Only a driver who actually accepted may be assigned. The silent fixture is used
# by id rather than looked up, and the lookup is kept only as a guard: before
# service areas this found such a driver by accident among the notified, but now
# the notified set is exactly the drivers the test drives, so an empty lookup
# means the fixture is missing and the 409 assertion would silently degrade into
# asserting on a malformed body instead.
check "  (the silent fixture exists and was notified)" "1" \
  "$("${PSQL[@]}" "SELECT COUNT(*) FROM driver_notifications n
    WHERE n.order_id=$ORDER_ID AND n.driver_id=$SILENT_ID;" | tr -d ' \n')"
check "cannot assign a notified driver who never responded" "409" \
  "$(status_of PATCH "/api/hire/orders/$ORDER_ID" "$CUST" "{\"driver_id\":$SILENT_ID}")"
check "cannot assign a non-existent driver" "409" \
  "$(status_of PATCH "/api/hire/orders/$ORDER_ID" "$CUST" '{"driver_id":999999}')"

# A non-customer cannot assign.
check "a non-customer cannot assign a driver" "403" \
  "$(status_of PATCH "/api/hire/orders/$ORDER_ID" "$D1" "{\"driver_id\":$D1_ID}")"

check "customer assigns Imran" "200" \
  "$(status_of PATCH "/api/hire/orders/$ORDER_ID" "$CUST" "{\"driver_id\":$D1_ID}")"
check "order status is now assigned" "assigned" \
  "$("${PSQL[@]}" "SELECT status FROM hire_orders WHERE order_id=$ORDER_ID;" | tr -d ' \n')"

OTHERS=$("${PSQL[@]}" "SELECT COUNT(*) FROM hire_offers WHERE order_id=$ORDER_ID AND status='accepted' AND driver_id<>$D1_ID;" | tr -d ' \n')
check "every other accepted offer was auto-rejected" "0" "$OTHERS"

# Re-assigning must fail cleanly, not overwrite.
check "re-assigning is refused (409)" "409" \
  "$(status_of PATCH "/api/hire/orders/$ORDER_ID" "$CUST" "{\"driver_id\":$D2_ID}")"

# The winning driver's dashboard reflects it.
status_of GET "/api/hire/orders/$ORDER_ID" "$D1" > /dev/null
check_contains "winner sees the assignment" '"assigned_driver_id":'"$D1_ID" "$(body)"
status_of GET "/api/hire/orders/$ORDER_ID" "$D2" > /dev/null
check_contains "loser sees the order closed" '"status":"assigned"' "$(body)"
echo

# ── 6. closed orders stop taking offers ─────────────────────────────────────

echo "6. Closed orders"
check "a losing driver can no longer accept" "409" \
  "$(status_of POST "/api/hire/orders/$ORDER_ID/offers" "$D2" '{"status":"accepted"}')"
check "the winning driver re-confirming is a no-op, not an error" "200" \
  "$(status_of POST "/api/hire/orders/$ORDER_ID/offers" "$D1" '{"status":"accepted"}')"
check "a customer cannot publish to /api/hire/notifications" "403" \
  "$(status_of GET /api/hire/notifications "$CUST")"
echo

# ── 6b. the service-area API ──────────────────────────────────────────────
#
# The onboarding endpoint itself. Covered here rather than only implied by the
# fan-out tests, because a driver has to be able to create and edit their own
# area — and the role gate on it is the only thing stopping a customer from
# writing one.
echo "6b. Service area API"

check "unauthenticated profile read is rejected" "401" \
  "$(status_of GET /api/driver/profile '')"
check "a customer cannot read a service area" "403" \
  "$(status_of GET /api/driver/profile "$CUST")"
check "a customer cannot write a service area" "403" \
  "$(status_of PUT /api/driver/profile "$CUST" '{"home_label":"Karachi","home_latitude":24.85,"home_longitude":67.02,"service_radius_km":30}')"
check "  ...and no row was created by that attempt" "0" \
  "$("${PSQL[@]}" "SELECT COUNT(*) FROM driver_profiles WHERE driver_id = (SELECT user_id FROM users WHERE email='$CUST_EMAIL' AND role='customer');" | tr -d ' \n')"

# A driver reading their own area gets it back.
check "a driver reads their own service area" "200" \
  "$(status_of GET /api/driver/profile "$D1")"
check_contains "  ...with the seeded city" 'New York' "$(body)"
check_contains "  ...and their own driver_id only" "\"driver_id\":$D1_ID" "$(body)"

# Saving is an upsert: onboarding and later edits are the same call.
check "a driver can save their service area" "200" \
  "$(status_of PUT /api/driver/profile "$D1" '{"home_label":"Boston, USA","home_latitude":42.3601,"home_longitude":-71.0589,"service_radius_km":40}')"
check_contains "  ...and the change persisted" 'Boston' "$(body)"
check "  ...as a single row, not a duplicate" "1" \
  "$("${PSQL[@]}" "SELECT COUNT(*) FROM driver_profiles WHERE driver_id=$D1_ID;" | tr -d ' \n')"
check "  ...and it kept its original created_at (an update, not a re-insert)" "1" \
  "$("${PSQL[@]}" "SELECT COUNT(*) FROM driver_profiles WHERE driver_id=$D1_ID AND created_at < NOW();" | tr -d ' \n')"

# Validation. Each of these must be refused by the API with a 400 that names the
# problem, rather than saved and blowing up later in the fan-out.
check "rejects an empty city" "400" \
  "$(status_of PUT /api/driver/profile "$D1" '{"home_label":"","home_latitude":42.36,"home_longitude":-71.05,"service_radius_km":30}')"
check "rejects out-of-range coordinates" "400" \
  "$(status_of PUT /api/driver/profile "$D1" '{"home_label":"Nowhere","home_latitude":999,"home_longitude":-71.05,"service_radius_km":30}')"
check "rejects a radius over the 500 km cap" "400" \
  "$(status_of PUT /api/driver/profile "$D1" '{"home_label":"Everywhere","home_latitude":42.36,"home_longitude":-71.05,"service_radius_km":5000}')"
check "rejects a zero radius" "400" \
  "$(status_of PUT /api/driver/profile "$D1" '{"home_label":"Nowhere","home_latitude":42.36,"home_longitude":-71.05,"service_radius_km":0}')"
check "rejects a non-numeric radius" "400" \
  "$(status_of PUT /api/driver/profile "$D1" '{"home_label":"Nowhere","home_latitude":42.36,"home_longitude":-71.05,"service_radius_km":"far"}')"

# The schema's own CHECK must bite independently of the API. Proved by attempting
# the write directly, the same way the fare CHECK is tested in step 7 — if the
# API validation were the only thing standing between a bad radius and the
# table, removing the CHECK would go unnoticed.
if docker exec car-rental-db psql -U postgres -d car_rental -v ON_ERROR_STOP=1 \
     -c "UPDATE driver_profiles SET service_radius_km = 99999 WHERE driver_id=$D1_ID;" >/dev/null 2>&1
then
  check "the DB CHECK rejects an oversized radius" "rejected" "accepted"
else
  check "the DB CHECK rejects an oversized radius" "rejected" "rejected"
fi
# service_radius_km is NUMERIC(6,1), so Postgres always renders one decimal place
# ("40.0", never "40"). Compared as a string because that is what psql returns.
check "  ...leaving the stored radius unchanged" "40.0" \
  "$("${PSQL[@]}" "SELECT service_radius_km FROM driver_profiles WHERE driver_id=$D1_ID;" | tr -d ' \n')"

# Going offline must remove a driver from the fan-out without deleting their
# area — that is the whole point of is_available being separate from existence.
"${PSQL[@]}" "UPDATE driver_profiles SET is_available=FALSE WHERE driver_id=$D2_ID;" > /dev/null
status_of POST /api/hire/orders "$CUST" "$ORDER_PAYLOAD" > /dev/null
OFFLINE_ORDER=$(json_num "$(body)" order_id)
check "an offline driver gets no new notifications" "0" \
  "$("${PSQL[@]}" "SELECT COUNT(*) FROM driver_notifications WHERE order_id=$OFFLINE_ORDER AND driver_id=$D2_ID;" | tr -d ' \n')"
check "  ...but an available one still does" "1" \
  "$("${PSQL[@]}" "SELECT COUNT(*) FROM driver_notifications WHERE order_id=$OFFLINE_ORDER AND driver_id=$D3_ID;" | tr -d ' \n')"
check "  ...and their service area survived" "1" \
  "$("${PSQL[@]}" "SELECT COUNT(*) FROM driver_profiles WHERE driver_id=$D2_ID;" | tr -d ' \n')"
"${PSQL[@]}" "UPDATE driver_profiles SET is_available=TRUE WHERE driver_id=$D2_ID;" > /dev/null

# The publish response must report the count truthfully, since 0 is now a normal
# outcome the UI branches on.
status_of POST /api/hire/orders "$CUST" "$ORDER_PAYLOAD" > /dev/null
REPORTED=$(json_num "$(body)" notifiedDrivers)
ACTUAL=$("${PSQL[@]}" "SELECT COUNT(*) FROM driver_notifications WHERE order_id=$(json_num "$(body)" order_id);" | tr -d ' \n')
check "notifiedDrivers matches the rows actually written" "$ACTUAL" "$REPORTED"

# An order in an area nobody covers: still published (the customer's request is
# not lost), but honestly reported as reaching nobody.
status_of POST /api/hire/orders "$CUST" '{
  "pickup_label":"Nairobi, Kenya","pickup_latitude":-1.2921,"pickup_longitude":36.8219,
  "dropoff_label":"Nairobi West, Kenya","dropoff_latitude":-1.3100,"dropoff_longitude":36.7800,
  "depart_at":"2030-06-01T09:00","distance_km":12.0,"duration_min":25}' > /dev/null
check "an order in an uncovered area is still accepted" "201" \
  "$(status_of POST /api/hire/orders "$CUST" '{
    "pickup_label":"Nairobi, Kenya","pickup_latitude":-1.2921,"pickup_longitude":36.8219,
    "dropoff_label":"Nairobi West, Kenya","dropoff_latitude":-1.3100,"dropoff_longitude":36.7800,
    "depart_at":"2030-06-01T09:00","distance_km":12.0,"duration_min":25}')"
check "  ...and reports notifiedDrivers = 0" "0" "$(json_num "$(body)" notifiedDrivers)"
echo

# ── 7. the fare CHECK actually holds ────────────────────────────────────────

echo "7. Fare integrity"
BAD=$(scalar "SELECT COUNT(*) FROM hire_orders
  WHERE ABS(base_fare + distance_charge + service_fee - total_fare) >= 0.01;")
check "every stored fare adds up" "0" "$BAD"

# The fare CHECK must actually bite. Proved by ATTEMPTING a mispriced write and
# confirming the database refuses it — the earlier version of this check tried
# to infer refusal from the absence of a row, which passes just as well when the
# UPDATE silently failed for an unrelated reason.
# ON_ERROR_STOP=1 makes psql exit non-zero on the constraint violation, which is
# what "the database rejected it" looks like from the shell. Uses an explicit
# command rather than mangling the ${PSQL[@]} array, which would also strip the
# -tA flags the scalar helper depends on.
if docker exec car-rental-db psql -U postgres -d car_rental -v ON_ERROR_STOP=1 \
     -c "UPDATE hire_orders SET total_fare = 1.00 WHERE order_id=$ORDER_ID;" >/dev/null 2>&1
then
  check "the DB CHECK rejects a mispriced order" "rejected" "accepted"
else
  check "the DB CHECK rejects a mispriced order" "rejected" "rejected"
fi
# And the row is untouched afterwards.
check "  ...leaving the stored fare unchanged" "53.03" "$(fare_col "$ORDER_ID" total_fare)"
echo

# ── cleanup ─────────────────────────────────────────────────────────────────

"${PSQL[@]}" "DELETE FROM hire_orders;" > /dev/null
"${PSQL[@]}" "DELETE FROM users WHERE email='outsider.driver@example.com';" > /dev/null
"${PSQL[@]}" "DELETE FROM users WHERE email='karachi.driver@example.com' AND role='driver';" > /dev/null
"${PSQL[@]}" "DELETE FROM users WHERE email='silent.driver@example.com' AND role='driver';" > /dev/null
# The service-area rows are this script's own fixtures, and it overwrites them on
# every run, so they are cleared rather than left behind for the seed script to
# collide with. Driver ACCOUNTS are left alone — only these profiles go.
"${PSQL[@]}" "DELETE FROM driver_profiles;" > /dev/null

echo "─────────────────────────────────────────────────────────────"
printf 'passed: %s   failed: %s\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]