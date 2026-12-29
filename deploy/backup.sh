#!/bin/sh
# Postgres dump + uploads volume, kept 14 days. Cron: 0 2 * * * /opt/dfc/deploy/backup.sh
# Also run it by hand before every `prisma migrate deploy` (see the Docker section of README.md).
# Off-server copy: set BACKUP_S3_BUCKET in .env.production and install the aws CLI on the server.
set -eu
cd "$(dirname "$0")"
mkdir -p backups
STAMP=$(date +%F-%H%M)
DB="backups/dfc-$STAMP.sql.gz"
FILES="backups/uploads-$STAMP.tar.gz"

# Dump to a temp file first: with a plain pipe, a failed pg_dump would still leave a .gz that looks fine.
# --clean --if-exists lets the dump restore over a database that still has tables.
docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres pg_dump -U dfc --clean --if-exists dfc > backups/.dump.sql
gzip -c backups/.dump.sql > "$DB"
rm backups/.dump.sql

# Uploaded files (receipts and any local files) live in the compose volume, not in the database
docker run --rm -v dfc_uploads:/u:ro -v "$PWD/backups":/b postgres:16.11-alpine tar czf "/b/uploads-$STAMP.tar.gz" -C /u .

BUCKET=$(sed -n 's/^BACKUP_S3_BUCKET=//p' .env.production)
if [ -n "$BUCKET" ]; then
  aws s3 cp "$DB" "s3://$BUCKET/"
  aws s3 cp "$FILES" "s3://$BUCKET/"
else
  echo "WARNING: BACKUP_S3_BUCKET not set; backups stay on this server only" >&2
fi

find backups \( -name 'dfc-*.sql.gz' -o -name 'uploads-*.tar.gz' \) -mtime +14 -delete
