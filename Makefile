.PHONY: dev build test lint typecheck install

dev:
	docker compose up

build:
	docker compose build

test:
	cd frontend && yarn test:run

lint:
	cd frontend && yarn lint

typecheck:
	cd frontend && yarn typecheck

install:
	cd frontend && yarn install
