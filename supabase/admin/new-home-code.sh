#!/bin/sh
# Run with the administrator's PostgreSQL connection configured through libpq.
set -eu
umask 077
file=$(mktemp "${TMPDIR:-/tmp}/bytovka-new-home.XXXXXXXX")
if ! psql -X -qAt -v ON_ERROR_STOP=1 >"$file" <<'SQL'
with token as materialized (select encode(extensions.gen_random_bytes(24), 'hex') as code),
issued as (
  insert into bytovka.invites(token_hash, home_id, expires_at)
  select extensions.digest(code, 'sha256'), null, now() + interval '3 days' from token
  returning 1
)
select code from token cross join issued;
SQL
then
  rm -f "$file"
  exit 1
fi
printf 'Одноразовый код нового дома на 3 дня записан в %s\n' "$file"
