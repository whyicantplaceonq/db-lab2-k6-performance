# ===================================================================
# SECURITY TESTS
# SQL injection payloads must be stored as plain data,
# XSS payloads must come back as JSON text that browsers do not render
# ===================================================================

POST {{host}}/api/travel-plans
Content-Type: application/json
{
  "title": "x'); DROP TABLE travel_plans; --",
  "description": "' OR '1'='1"
}

HTTP 201
[Captures]
sec_plan_id: jsonpath "$.id"
[Asserts]
jsonpath "$.title" == "x'); DROP TABLE travel_plans; --"
jsonpath "$.description" == "' OR '1'='1"

# The table is still there and the payload is stored literally
GET {{host}}/api/travel-plans/{{sec_plan_id}}

HTTP 200
[Asserts]
jsonpath "$.title" == "x'); DROP TABLE travel_plans; --"

# Injection through the path parameter is rejected before reaching SQL
GET {{host}}/api/travel-plans/1;DROP%20TABLE%20travel_plans

HTTP 400
[Asserts]
jsonpath "$.error" contains "Validation error"

# Injection through query parameters
GET {{host}}/api/travel-plans?limit=1;DROP%20TABLE%20travel_plans

HTTP 400
[Asserts]
jsonpath "$.error" contains "Validation error"

# XSS: the script is data, the response is JSON with nosniff and a restrictive CSP
POST {{host}}/api/travel-plans/{{sec_plan_id}}/locations
Content-Type: application/json
{
  "name": "<script>alert(1)</script>",
  "notes": "<img src=x onerror=alert(1)>"
}

HTTP 201
Content-Type: application/json; charset=utf-8
[Asserts]
header "X-Content-Type-Options" == "nosniff"
header "Content-Security-Policy" contains "default-src 'none'"
jsonpath "$.name" == "<script>alert(1)</script>"

DELETE {{host}}/api/travel-plans/{{sec_plan_id}}

HTTP 204
