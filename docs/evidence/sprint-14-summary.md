# Sprint 14 Summary

_Generated: 2026-11-24T19:41:46.501Z_

## Summary

Sprint 14 (review on 2026-11-20) shipped the checkout redesign to 100% of users, which raised conversion by 3.1% week over week. It also finished the payment-retry backend and closed 14 bugs. Saved-cards UI and the search API load test slipped. The biggest risk is the invoice PDF service: it runs on a single instance, it caused all 3 critical bugs, and it has the slowest support response times, including an open critical ticket that waited 210 min for a first response. Support logged 12 tickets from Nov 17 to 22. Average first response was 45.2 min, and 3 tickets are still open.

## Key Results

- **Checkout flow redesign** shipped to 100% of users. Conversion **+3.1%** week over week.
- **Payment retries:** backend finished, behind feature flag `payments.retry_v2` (not yet enabled).
- **14 bugs closed.** 3 were critical, all in invoice PDF rendering.

**Not done (carried over):**
- Saved-cards UI: blocked on design review, moved to sprint 15.
- Search API load test: the test environment is not ready.

## Open Risks

| Risk | Impact | Evidence / Notes |
| --- | --- | --- |
| Invoice PDF service runs on a single instance | Any outage blocks billing emails | All 3 critical bugs this sprint were in invoice PDF; it has the slowest support responses (avg 99.3 min) and an open critical ticket (T-1008) |
| QA capacity gap: Jasur on leave Dec 2–6 | Testing slows down in early sprint 15 (retry_v2 rollout, search load test) | Cover not yet found (action item 4) |
| Search API load test not started | The new search API may go live without validated performance | Test environment not ready; test plan has no due date |

## Action Items

Two items have no due date in the notes and need one.

| # | Action | Owner | Due date |
| --- | --- | --- | --- |
| 1 | Enable `payments.retry_v2` for 10% of users | Bekzod (backend) | 2026-11-27 |
| 2 | Finish the saved-cards design review | Dilnoza (design) | 2026-11-26 |
| 3 | Write a test plan for the search API load test | Jasur (QA) | Not set (suggest before Dec 2 leave) |
| 4 | Find QA cover for Dec 2–6 | Aziza (PM) | Not set (needed before 2026-12-02) |

## Support Tickets by Category

12 tickets, 2026-11-17 to 2026-11-22. Overall average first response: **45.2 min**. Open: **3** (T-1003, T-1008, T-1010).

| Category | Tickets | Open | Avg first response (min) |
| --- | --- | --- | --- |
| billing | 4 | 1 | 50.3 |
| invoice-pdf | 3 | 1 | 99.3 |
| login | 3 | 0 | 5.7 |
| shipping | 2 | 1 | 13 |
| Total | 12 | 3 | 45.2 |

## Support Tickets by Priority

High and critical tickets get the *slowest* first responses. Triage should be reversed so they are answered first.

| Priority | Tickets | Open | Avg first response (min) |
| --- | --- | --- | --- |
| critical | 2 | 1 | 120.5 |
| high | 3 | 1 | 75.7 |
| medium | 4 | 0 | 11 |
| low | 3 | 1 | 10 |
| Total | 12 | 3 | 45.2 |

## Support Observations

- **Email is the slowest channel:** 5 tickets, average 93.6 min. Chat averages 7.4 min (5 tickets) and phone 18.5 min (2 tickets). All critical and most high-priority tickets arrived by email.
- **Open critical ticket T-1008** (invoice-pdf, 210 min first response). It matches the invoice PDF single-instance risk.
- **Open high-priority billing ticket T-1003** (128 min first response).
- **Suggestion:** set up priority-based routing or an SLA for email (e.g. critical ≤ 30 min), and make the invoice PDF service redundant.

## Sources

- samples/sprint-notes.md (Sprint 14 review, 2026-11-20)
- samples/support-tickets.csv (12 tickets, 2026-11-17 to 2026-11-22)
