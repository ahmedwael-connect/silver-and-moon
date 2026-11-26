#!/usr/bin/env bash
set -euo pipefail

ENV_FILE="${ENV_FILE:-.env.prod}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
BACKUP_DIR="${BACKUP_DIR:-backups}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Error: Environment file not found: $ENV_FILE" >&2
  echo "Run: node scripts/init-prod-env.mjs --local (or --domain your.domain)" >&2
  exit 1
fi

read_env_var() {
  local key="$1"
  local default_val="$2"
  local line
  line=$(grep -E "^${key}=" "$ENV_FILE" | tail -n 1 || true)
  if [[ -n "$line" ]]; then
    echo "${line#*=}"
  else
    echo "$default_val"
  fi
}

POSTGRES_USER=$(read_env_var "POSTGRES_USER" "silvermoon")
POSTGRES_DB=$(read_env_var "POSTGRES_DB" "silvermoon")

mkdir -p "$BACKUP_DIR"
STAMP=$(date -u +"%Y%m%d-%H%M%S")
OUT_FILE="${BACKUP_DIR}/silver-moon-${STAMP}.dump"

echo "Creating PostgreSQL custom-format backup in ${OUT_FILE}..."
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T postgres \
  pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-privileges \
  > "$OUT_FILE"

chmod 600 "$OUT_FILE"

if [[ ! -s "$OUT_FILE" ]]; then
  echo "Error: Backup file is empty: $OUT_FILE" >&2
  rm -f "$OUT_FILE"
  exit 1
fi

# Verify archive integrity before reporting success
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T postgres \
  pg_restore --list < "$OUT_FILE" >/dev/null

SIZE=$(wc -c < "$OUT_FILE" | tr -d ' ')
echo "Backup verified and saved: ${OUT_FILE} (${SIZE} bytes)"
