# Deploy: Vercel (frontend) + Railway (backend, PostgreSQL, Redis)

```
browser --HTTPS--> Vercel (Next.js) --/api/v1, /uploads rewrite--> Railway backend --private network--> Postgres, Redis
```
The browser only talks to the Vercel domain: `next.config.ts` proxies `/api/v1` and `/uploads` to `BACKEND_URL`.
Auth cookies stay first-party, so `sameSite: 'strict'` keeps working. No CORS is involved.

## 1. Railway: database and Redis
1. railway.com -> New Project -> **Deploy PostgreSQL**.
2. In the same project: **+ Create -> Database -> Redis**.

## 2. Railway: backend service
1. **+ Create -> GitHub Repo** -> this repository.
2. Service -> Settings:
   - **Root Directory**: `/backend`
   - **Config file path**: `/backend/railway.json` (the config file path does not follow Root Directory)
   - **Region**: the one closest to your users (e.g. Singapore for India). Postgres and Redis go in the same region.
3. Service -> **+ Volume**, mount path `/app/uploads` (employee photos; everything else on disk is lost on redeploy).
4. Service -> Variables (Raw Editor). Generate each secret with `openssl rand -hex 32`:
   ```
   NODE_ENV=production
   DATABASE_URL=${{Postgres.DATABASE_URL}}
   REDIS_URL=${{Redis.REDIS_URL}}
   REDIS_PASSWORD=${{Redis.REDISPASSWORD}}
   # Vercel proxy + Railway edge = 2 hops, so req.ip is the real client IP
   TRUST_PROXY=2
   # The volume is mounted as root; the image runs as user "node"
   RAILWAY_RUN_UID=0
   APP_URL=https://YOUR_FRONTEND_DOMAIN
   CORS_ORIGINS=https://YOUR_FRONTEND_DOMAIN
   DIGILOCKER_REDIRECT_URL=https://YOUR_FRONTEND_DOMAIN/kyc/digilocker
   JWT_ACCESS_SECRET=
   JWT_REFRESH_SECRET=
   CSRF_SECRET=
   ENCRYPTION_KEY=
   TOTP_ENC_KEY=
   ```
   Then add every remaining value from `deploy/.env.production.example` under "Backend" and the sections after it
   (S3, SMTP, SMS, KYC, Surepass, MAX_FILE_SIZE_MB, SEED_*). Do **not** set `PORT`: Railway sets it.
   Back up ENCRYPTION_KEY and TOTP_ENC_KEY somewhere safe. If you lose them, encrypted data and 2FA can no longer be read.
5. Settings -> Networking -> **Generate Domain** (e.g. `dfc-backend.up.railway.app`). Vercel needs it.
6. Deploy. Each deploy runs `prisma migrate deploy` first (railway.json `preDeployCommand`), and a failed migration stops the deploy.
7. First run only: seed the roles and the super-admin:
   ```
   npm i -g @railway/cli
   railway login
   railway link            # pick the project and the backend service
   railway ssh -- node prisma/seed.js
   ```
   Then log in, **change the super-admin password**, and delete the SEED_* variables.

## 3. Vercel: frontend
1. vercel.com -> Add New -> Project -> import this repository.
2. **Root Directory**: `frontend`. Vercel detects Next.js. Keep the default build settings.
3. Environment Variables (Production). Both are read at build time, so redeploy after you change them:
   ```
   BACKEND_URL=https://dfc-backend.up.railway.app
   NEXT_PUBLIC_API_URL=https://YOUR_FRONTEND_DOMAIN/api/v1
   ```
   `NEXT_PUBLIC_API_URL` must be the **Vercel** domain, not Railway's. Requests must go through the rewrite, or the cookies break.
4. Deploy, then add your custom domain under Settings -> Domains. If the domain changes, update
   `NEXT_PUBLIC_API_URL` on Vercel and APP_URL, CORS_ORIGINS and DIGILOCKER_REDIRECT_URL on Railway.

## 4. Verify
- `https://dfc-backend.up.railway.app/health/ready` reports database and redis "ok".
- The Railway backend logs do not show `[Redis] Unavailable`.
- Log in at the Vercel domain. Security admin -> login events shows **your** IP, not a Vercel or Railway address.
  If it shows a proxy address, change TRUST_PROXY (try 1 or 3) and check again.
- Upload a customer document (S3) and an employee photo (volume), then redeploy the backend and confirm the photo is still there.

## 5. Backups
Railway Postgres -> Backups: turn on scheduled backups. Railway does not back up the uploads volume (`backup.sh` is only for the Docker setup).
