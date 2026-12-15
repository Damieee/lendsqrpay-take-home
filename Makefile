.PHONY: up down seed test logs reset

up:
	docker compose up -d --build

seed:
	docker compose exec api npm run seed

test:
	docker compose exec -e DB_HOST=mysql api npm test
	docker compose exec web npm test

logs:
	docker compose logs -f api worker

down:
	docker compose down

reset:
	docker compose down -v
