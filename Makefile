.NOTPARALLEL:

VERSION ?= dev
BIN ?= bin/my-expense-report

.PHONY: build frontend backend clean

build: frontend backend

frontend:
	cd frontend && npm ci && npm run build
	test -f backend/internal/webui/dist/index.html

backend:
	cd backend && go build -tags embed_frontend -ldflags "-X main.version=$(VERSION)" -o ../$(BIN) .

clean:
	rm -rf bin backend/internal/webui/dist frontend/node_modules
