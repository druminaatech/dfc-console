# Deploy guide (single server behind a load balancer, Docker Compose)

Target: AWS Lightsail Mumbai, Ubuntu 22.04/24.04, 4 GB plan, with a Lightsail load balancer in front.
Any Ubuntu VPS behind any HTTPS load balancer works the same way.
Day-to-day commands (updates, migrations, backups, logs, rollback) are in the **Docker** section of the root `README.md`.

```
browser --HTTPS--> load balancer (TLS certificate) --HTTP:80--> nginx --> frontend:3000
                                                                      \-> backend:5000 (/api, /uploads)
```

## 1. Create the server and the load balancer
1. Lightsail -> Create instance -> Region **Mumbai** -> Linux, **OS only: Ubuntu** -> plan **4 GB**.
2. Lightsail -> Create load balancer in the same region. Attach the instance. Health check path: **`/nginx-health`**.
3. Load balancer -> Custom domains -> create a certificate for `app.yourdomain.com`, add its validation CNAME at your registrar,
   then point `app.yourdomain.com` at the load balancer (CNAME or alias). Turn on **HTTP to HTTPS redirect**.
4. Instance firewall: open **22** (your IP only if possible) and **80 from the load balancer only**. Do not open 443: HTTPS ends at the load balancer.

## 2. Install Docker (on the server, via SSH)
```
sudo apt update && sudo apt -y upgrade
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER      # log out and back in afterwards
```

## 3. Copy the project to the server
`git clone` the repository to `/opt/dfc`, or from your PC (PowerShell), skipping node_modules/.next/.env files:
```
scp -r deploy backend frontend ubuntu@YOUR_IP:/opt/dfc/
```
Do **not** upload `backend/.env`, the root `.env` or `frontend/.env.local`.

## 4. Create the secrets file
```
cd /opt/dfc/deploy
cp .env.production.example .env.production
nano .env.production
```
Fill every value; each line's comment says what it is. Generate each secret with `openssl rand -hex 32`
(POSTGRES_PASSWORD, REDIS_PASSWORD, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, CSRF_SECRET, ENCRYPTION_KEY, TOTP_ENC_KEY).
Set APP_VERSION (e.g. `2026-12-29.1`), DOMAIN, APP_URL, CORS_ORIGINS and DIGILOCKER_REDIRECT_URL.
Back up ENCRYPTION_KEY and TOTP_ENC_KEY somewhere safe: losing them makes encrypted data and 2FA unreadable.
Compose refuses to start if POSTGRES_PASSWORD, REDIS_PASSWORD, DOMAIN or APP_VERSION is empty, and the backend
refuses to start without its secrets.

## 5. First start
```
cd /opt/dfc/deploy
alias dc='docker compose -f docker-compose.prod.yml --env-file .env.production'
dc up -d --build                      # builds images, runs migrations (migrate service), then starts everything
dc run --rm backend node prisma/seed.js   # first run only: creates the super-admin and roles
```
The first build takes several minutes.

`docker-compose.prod.yml` just includes `docker-compose.backend.yml` (Postgres, Redis, migrate, backend) and
`docker-compose.frontend.yml` (frontend, nginx). To rebuild or restart only one side, point `-f` at that file
(e.g. `docker compose -f docker-compose.frontend.yml --env-file .env.production up -d --build`). Start the backend first.

## 6. Verify
```
dc ps                                 # all "running (healthy)"; migrate "exited (0)"
dc exec backend wget -qO- http://127.0.0.1:5000/health/ready   # database + redis "ok"
curl -s http://localhost/nginx-health # ok
```
Open `https://app.yourdomain.com`, log in with the seeded super-admin, **change the password**, then
remove the SEED_* values from `.env.production`.

## 7. Backups
`chmod +x backup.sh`, then `crontab -e` -> `0 2 * * * /opt/dfc/deploy/backup.sh`.
Each run writes `backups/dfc-DATE-TIME.sql.gz` (database) and `backups/uploads-DATE-TIME.tar.gz` (uploads volume), kept 14 days.
For an off-server copy, set `BACKUP_S3_BUCKET` in `.env.production` and install the aws CLI (`sudo apt install awscli`, then `aws configure`).
Restore steps: README.md, Docker section.

## 8. Security checklist
- Instance firewall: 22 from your IP, 80 from the load balancer only. Nothing else.
- Postgres and Redis sit on an internal Docker network with no published ports and no internet access.
- Disable SSH password login (key only). Enable Lightsail automatic snapshots.
- S3 IAM user limited to the one bucket; bucket private.
- Rotate any password that has ever been committed to the repository.

## Moving an existing server from Caddy to the load balancer
The old setup ran Caddy on 80/443. The project name (`dfc`) and volume names are unchanged, so the database and uploads carry over.
1. `./backup.sh`
2. `docker compose --env-file .env.production down` (old file name), then pull the new files.
3. Add `APP_VERSION=` to `.env.production`, set up the load balancer (section 1), then `dc up -d --build`.
4. Close port 443 on the instance firewall. The old `dfc_caddy_data` and `dfc_caddy_config` volumes can be removed with `docker volume rm`.
