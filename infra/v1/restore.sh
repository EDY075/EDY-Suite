#!/bin/sh
set -eu
# Banco sintético auxiliar, com nome exclusivo e remoção apenas após criação.
export PGUSER=postgres
db="verify_$(od -An -tx1 -N12 /dev/urandom | tr -d ' \n')"
dir=$(mktemp -d)
trap 'rm -f "$dir/bak" "$dir/source" "$dir/copy"; rmdir "$dir"' EXIT
createdb "$db"
trap 'dropdb "$db"; rm -f "$dir/bak" "$dir/source" "$dir/copy"; rmdir "$dir"' EXIT
dump() {
  psql -X -v ON_ERROR_STOP=1 -d "$1" -c 'COPY (SELECT * FROM events ORDER BY id) TO STDOUT'
}
dump edy > "$dir/source"
test -s "$dir/source" || { echo "Execute verify antes de recuperar."; exit 1; }
pg_dump -Fc -d edy --file="$dir/bak"
pg_restore --exit-on-error -d "$db" "$dir/bak"
dump "$db" > "$dir/copy"
cmp -s "$dir/source" "$dir/copy"
echo "Recuperados e comparados $(wc -l < "$dir/copy") eventos em outra base."
