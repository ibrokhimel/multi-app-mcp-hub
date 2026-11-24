# Sprint 14 review — notes (sample file)

Date: 2026-11-20 · Attendees: Aziza (PM), Bekzod (backend), Dilnoza (design), Jasur (QA)

## Done
- Checkout flow redesign shipped to 100% of users. Conversion +3.1% week over week.
- Payment retries: backend done, behind feature flag `payments.retry_v2`.
- 14 bugs closed; 3 of them critical (all in invoice PDF rendering).

## Not done
- Saved-cards UI: blocked on design review, moved to sprint 15.
- Load test for the new search API: test environment not ready.

## Risks
- Invoice PDF service runs on a single instance; any outage blocks billing emails.
- QA capacity: Jasur is on leave Dec 2–6.

## Action items
1. Bekzod — enable `payments.retry_v2` for 10% of users by Nov 27.
2. Dilnoza — finish the saved-cards design review by Nov 26.
3. Jasur — write a test plan for the search API load test.
4. Aziza — find QA cover for Dec 2–6.
