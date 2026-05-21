---
description: Run all tests, then send three sample payments and check the right connector was picked
allowed-tools: [Bash, Read]
---

Quick check that the router is still working.

1. Run `npm test`. All 19 tests should pass. Stop if any fail and show the error.
2. Make sure the server is running at `http://localhost:8080`. If `/health` is not OK,
   ask the user to run `npm start`. Do not start it yourself.
3. Send these three payments and check the connector that comes back:

   | Card | Currency | Amount | Should pick |
   |---|---|---|---|
   | `6521180000000007` (RuPay) | INR | 250000 | `razorpay` |
   | `4242424242424242` (US Visa) | USD | 5000 | `adyen` |
   | `5454000000000000` (UK MC) | EUR | 12000 | `adyen` |

4. For each payment, also call `/v1/payments/<id>/routing-trace` and check that
   `decision.reason` is `lowest_fee_among_eligible`.
5. Give a short summary: tests passed yes/no, connectors matched yes/no, anything off.
