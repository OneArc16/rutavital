# RutaVital

Electronic health record (HCE) for Colombia's RPMS route (Res. 3280 de 2018). Project plan: [docs/](docs/).

## Stack

- `apps/api` — NestJS + Prisma 7 (PostgreSQL)
- `apps/web` — React + Vite + TypeScript
- PostgreSQL 17 runs in Docker (`docker-compose.yml`)

## Getting started

Requires Node 24, pnpm 10 and Docker.

```bash
cp .env.example .env      # then change POSTGRES_PASSWORD and DATABASE_URL
pnpm install
pnpm db:generate          # generates the Prisma client
pnpm db:up                # starts PostgreSQL on 127.0.0.1:5433 and waits until healthy
pnpm db:migrate           # applies migrations (run db:generate again after schema changes)
pnpm db:seed              # default roles and permissions (idempotent)
pnpm dev:api              # http://localhost:3000/health
pnpm dev:web              # http://localhost:5173
pnpm test                 # runs every workspace's tests
pnpm test:e2e             # integration tests against PostgreSQL (needs db:up)
```

Integration tests use a separate database (`TEST_DATABASE_URL`, must end in `_test`); the e2e setup creates it and applies migrations automatically.

The `auditoria` table is append-only: a database trigger rejects `UPDATE`, `DELETE` and `TRUNCATE` for every role.

Shared compiler rules (`strict`, etc.) live in `tsconfig.base.json`; each app's tsconfig extends it.

The database listens on host port `5433` (configurable with `POSTGRES_PORT`) to avoid clashing with a local PostgreSQL on `5432`.
Init scripts in `docker/postgres/init/` run only when the data volume is first created (`pgcrypto`, `citext`, `unaccent`, `pg_trgm`).
