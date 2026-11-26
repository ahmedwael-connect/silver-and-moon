#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <backup-file.dump> [--yes]" >&2
  exit 1
fi

BACKUP_FILE="$1"
AUTO_YES="${2:-}"
ENV_FILE="${ENV_FILE:-.env.prod}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"

if [[ ! -f "$BACKUP_FILE" ]]; then
  echo "Error: Backup file not found: $BACKUP_FILE" >&2
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Error: Environment file not found: $ENV_FILE" >&2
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

echo "Verifying archive integrity..."
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T postgres \
  pg_restore --list < "$BACKUP_FILE" >/dev/null

if [[ "$AUTO_YES" != "--yes" ]]; then
  echo "WARNING: This will replace all data in database '${POSTGRES_DB}' from '${BACKUP_FILE}'."
  read -r -p "Type RESTORE to continue: " CONFIRM
  if [[ "$CONFIRM" != "RESTORE" ]]; then
    echo "Restore cancelled."
    exit 1
  fi
fi

echo "Stopping server container to release database connections..."
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" stop server >/dev/null 2>&1 || true

echo "Restoring database '${POSTGRES_DB}'..."
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T postgres \
  pg_restore --clean --if-exists --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  < "$BACKUP_FILE"

echo "Starting server container..."
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" start server >/dev/null
echo "Restore complete."
