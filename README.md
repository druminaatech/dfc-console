# Dada Finance — Loan Management System

Backend: Node.js + Express + Prisma (PostgreSQL 16, Redis 7). Frontend: Next.js 16.
Project map: [STRUCTURE.md](STRUCTURE.md) · First production install: [deploy/DEPLOY.md](deploy/DEPLOY.md) · Design system: [frontend/docs/brandkit.html](frontend/docs/brandkit.html)

## Docker

| File | Purpose |
|---|---|
| `docker-compose.yml` | Development: hot reload, Postgres, Redis |
| `deploy/docker-compose.prod.yml` | Production: nginx + frontend + backend + migrate + Postgres + Redis |
| `backend/Dockerfile` | Targets `runtime` (the API) and `migrate` (`prisma migrate deploy`) |
| `frontend/Dockerfile` | Next.js standalone server |
| `deploy/nginx.conf` | Reverse proxy behind the load balancer: `/api`, `/uploads` → backend, everything else → frontend |
| `.env.example`, `deploy/.env.production.example` | Every variable the containers need (names only) |

### Build images
```
docker build -t dfc-backend:dev --target runtime backend
docker build -t dfc-frontend:dev --build-arg NEXT_PUBLIC_API_URL=http://localhost:5000/api/v1 frontend
```

### Run the development stack
```
cp .env.example .env              # fill POSTGRES_PASSWORD and REDIS_PASSWORD
# backend/.env must exist (copy backend/.env.example); compose overrides its database and Redis settings
docker compose up                 # app http://localhost:3000 · API http://localhost:5000
docker compose down               # stop (add -v to also wipe the dev database)
```
Edits under `backend/` and `frontend/` reload automatically. The first start installs packages inside the containers, so it takes a few minutes.

### Run production
On the server, in `deploy/` (setup steps: [deploy/DEPLOY.md](deploy/DEPLOY.md)):
```
alias dc='docker compose -f docker-compose.prod.yml --env-file .env.production'
dc config --quiet                 # check the file and that every required variable is set
dc up -d --build                  # build images tagged APP_VERSION, migrate, start
dc ps
```

### Release a new version
```
./backup.sh                       # always before a release: migrations only go forward
# set APP_VERSION to a new tag in .env.production, e.g. 2026-12-30.1
dc build
dc up -d                          # runs migrations first; the backend starts only if they succeed
```

### Run migrations by hand
```
dc run --rm migrate               # prisma migrate deploy
dc run --rm migrate npx prisma migrate status
```

### Logs
```
dc logs -f backend                # also: frontend, nginx, postgres, redis, migrate
dc logs --since 1h nginx
```
Each container keeps at most 5 × 10 MB of logs (rotated by Docker).

### Back up and restore the database
Backups (daily cron, see DEPLOY.md):
```
./backup.sh                       # backups/dfc-DATE-TIME.sql.gz + backups/uploads-DATE-TIME.tar.gz
```
Restore (stop the backend first so nothing writes during the restore):
```
dc stop backend
gunzip -c backups/dfc-DATE-TIME.sql.gz | dc exec -T postgres psql -U dfc dfc
dc start backend
docker run --rm -v dfc_uploads:/u -v "$PWD/backups":/b postgres:16.11-alpine tar xzf /b/uploads-DATE-TIME.tar.gz -C /u
```
`backup.sh` writes plain SQL with `--clean --if-exists`, so it restores over the existing database with `psql`
(`pg_restore` is only for custom-format dumps, which this script doesn't make).

### Roll back to a previous image
Old images stay on the server until you prune them (`docker image ls dfc-backend`).
```
# set APP_VERSION back to the previous tag in .env.production
dc up -d --no-build
```
If the bad release changed the database, also restore the backup taken before it: migrations do not roll back.
