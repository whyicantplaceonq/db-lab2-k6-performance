# ===================================================================
# ORDERING TESTS
# Auto-assigned visit_order and moving a location inside a plan
# ===================================================================

POST {{host}}/api/travel-plans
Content-Type: application/json
{
  "title": "Ordering Test Plan"
}

HTTP 201
[Captures]
order_plan_id: jsonpath "$.id"

POST {{host}}/api/travel-plans/{{order_plan_id}}/locations
Content-Type: application/json
{ "name": "Paris" }

HTTP 201
[Captures]
paris_id: jsonpath "$.id"
paris_version: jsonpath "$.version"
[Asserts]
jsonpath "$.visit_order" == 1

POST {{host}}/api/travel-plans/{{order_plan_id}}/locations
Content-Type: application/json
{ "name": "Rome" }

HTTP 201
[Captures]
rome_id: jsonpath "$.id"
rome_version: jsonpath "$.version"
[Asserts]
jsonpath "$.visit_order" == 2

POST {{host}}/api/travel-plans/{{order_plan_id}}/locations
Content-Type: application/json
{ "name": "Madrid" }

HTTP 201
[Captures]
madrid_id: jsonpath "$.id"
madrid_version: jsonpath "$.version"
[Asserts]
jsonpath "$.visit_order" == 3

# Move Madrid to the first position: the others are shifted, orders stay unique
PUT {{host}}/api/locations/{{madrid_id}}
Content-Type: application/json
{
  "visit_order": 1,
  "version": {{madrid_version}}
}

HTTP 200
[Asserts]
jsonpath "$.visit_order" == 1
jsonpath "$.version" == 2

GET {{host}}/api/travel-plans/{{order_plan_id}}

HTTP 200
[Asserts]
jsonpath "$.locations" count == 3
jsonpath "$.locations[0].name" == "Madrid"
jsonpath "$.locations[1].name" == "Paris"
jsonpath "$.locations[2].name" == "Rome"
jsonpath "$.locations[0].visit_order" == 1
jsonpath "$.locations[1].visit_order" == 2
jsonpath "$.locations[2].visit_order" == 3
# shifted neighbours keep their version: their own data did not change
jsonpath "$.locations[1].version" == 1

# A stale version must not reorder anything
PUT {{host}}/api/locations/{{madrid_id}}
Content-Type: application/json
{
  "visit_order": 3,
  "version": {{madrid_version}}
}

HTTP 409

# Invalid visit_order
PUT {{host}}/api/locations/{{paris_id}}
Content-Type: application/json
{
  "visit_order": 0,
  "version": {{paris_version}}
}

HTTP 400
[Asserts]
jsonpath "$.error" contains "Validation error"

# New location after a reorder gets MAX + 1
POST {{host}}/api/travel-plans/{{order_plan_id}}/locations
Content-Type: application/json
{ "name": "Barcelona" }

HTTP 201
[Asserts]
jsonpath "$.visit_order" == 4

DELETE {{host}}/api/travel-plans/{{order_plan_id}}

HTTP 204
