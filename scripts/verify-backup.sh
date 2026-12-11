#!/usr/bin/env bash
set -euo pipefail

HOST="${1:-127.0.0.1}"
PORT="${2:-55432}"
USERNAME="${3:-finora}"
PASSWORD="${4:-finora-local}"
SOURCE_DB="${5:-finora}"
RESTORE_DB="${6:-finora_restore}"
BACKUP_FILE="${BACKUP_FILE:-$(mktemp --suffix=.dump)}"

export PGPASSWORD="$PASSWORD"
common=(--host="$HOST" --port="$PORT" --username="$USERNAME")

pg_dump "${common[@]}" --dbname="$SOURCE_DB" --format=custom --file="$BACKUP_FILE"
psql "${common[@]}" --dbname=postgres --set=ON_ERROR_STOP=1 --command="DROP DATABASE IF EXISTS $RESTORE_DB"
psql "${common[@]}" --dbname=postgres --set=ON_ERROR_STOP=1 --command="CREATE DATABASE $RESTORE_DB"
pg_restore "${common[@]}" --dbname="$RESTORE_DB" --no-owner --exit-on-error "$BACKUP_FILE"

balance_sql="SELECT md5(COALESCE(string_agg(id::text || '|' || balance::text, chr(10) ORDER BY id), '')) FROM account_balance;"
history_sql="SELECT md5(COALESCE(string_agg(id::text || '|' || account_id::text || '|' || coalesce(category_id::text,'') || '|' || type || '|' || amount::text || '|' || transaction_date::text || '|' || coalesce(note,''), chr(10) ORDER BY id), '')) FROM ledger_entry;"

source_balances="$(psql "${common[@]}" --dbname="$SOURCE_DB" --tuples-only --no-align --set=ON_ERROR_STOP=1 --command="$balance_sql" | xargs)"
restore_balances="$(psql "${common[@]}" --dbname="$RESTORE_DB" --tuples-only --no-align --set=ON_ERROR_STOP=1 --command="$balance_sql" | xargs)"
source_history="$(psql "${common[@]}" --dbname="$SOURCE_DB" --tuples-only --no-align --set=ON_ERROR_STOP=1 --command="$history_sql" | xargs)"
restore_history="$(psql "${common[@]}" --dbname="$RESTORE_DB" --tuples-only --no-align --set=ON_ERROR_STOP=1 --command="$history_sql" | xargs)"

test "$source_balances" = "$restore_balances"
test "$source_history" = "$restore_history"
echo "Проверка резервной копии пройдена: балансы и история совпадают."
