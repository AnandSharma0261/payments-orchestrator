---
description: Send a sample payment to the local server and print the routing trace
allowed-tools: [Bash]
---

Send one test payment to `http://localhost:8080` and show the routing trace.

Use this card and amount:
- Card number: `6521180000000007` (Indian RuPay)
- Amount: `250000` (2,500 in paise)
- Currency: `INR`
- Idempotency key: anything unique, like `manual-$(date +%s)`

If the server is not running, just tell the user to start it with `npm start`
or `docker compose up` in another terminal. Do not start it yourself.

Steps:

1. POST the payment:
   ```
   curl -s -X POST http://localhost:8080/v1/payments \
     -H 'Content-Type: application/json' \
     -H "Idempotency-Key: manual-$(date +%s)" \
     -d '{"amount":250000,"currency":"INR","card":{"number":"6521180000000007"}}'
   ```
2. Take the `id` from the response.
3. Get the trace:
   ```
   curl -s http://localhost:8080/v1/payments/<id>/routing-trace
   ```
4. Print both responses. Point out which connector was picked and the reason.
