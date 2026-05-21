.PHONY: help install test demo down logs curl loadtest clean

help:
	@echo "Targets:"
	@echo "  make install   - install npm deps"
	@echo "  make test      - run Jest suite"
	@echo "  make demo      - docker compose up + healthcheck + sample curl"
	@echo "  make curl      - send a sample INR/RuPay payment to a running server"
	@echo "  make loadtest  - run autocannon: 100 RPS for 60s"
	@echo "  make down      - docker compose down"
	@echo "  make logs      - tail orchestrator logs"

install:
	npm install

test:
	npm test

demo:
	@echo ">> building images"
	docker compose build
	@echo ">> starting stack"
	docker compose up -d
	@echo ">> waiting for /health"
	@for i in 1 2 3 4 5 6 7 8 9 10; do \
		if curl -fsS http://localhost:8080/health >/dev/null 2>&1; then break; fi; \
		sleep 2; \
	done
	@echo ">> sample payment (INR RuPay, expect Razorpay):"
	@curl -s -X POST http://localhost:8080/v1/payments \
		-H "Content-Type: application/json" \
		-H "Idempotency-Key: demo-$$(date +%s)" \
		-d '{"amount":250000,"currency":"INR","card":{"number":"6521180000000007"}}' \
		| sed 's/,/,\n  /g'
	@echo ""
	@echo ">> Prometheus at http://localhost:9090  (try query: routing_decisions_total)"

curl:
	@curl -s -X POST http://localhost:8080/v1/payments \
		-H "Content-Type: application/json" \
		-d '{"amount":250000,"currency":"INR","card":{"number":"6521180000000007"}}'

loadtest:
	npm run loadtest

down:
	docker compose down

logs:
	docker compose logs -f orchestrator

clean:
	rm -rf node_modules coverage loadtest/results-*.json
