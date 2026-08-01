.PHONY: dev build test test-e2e lint typecheck install

dev:
	docker compose up

build:
	docker compose build

test:
	cd frontend && yarn test:run

test-e2e:
	cd frontend && yarn test:e2e

lint:
	cd frontend && yarn lint

typecheck:
	cd frontend && yarn typecheck

install:
	cd frontend && yarn install
