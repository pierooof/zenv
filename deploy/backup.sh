#!/bin/sh
# Copia cifrada de la base de datos, enviada fuera del servidor. No incluye la clave maestra.
set -eu
umask 077
cd "$(dirname "$0")"
. "${ZENV_ETC:-/etc/zenv}/zenv.env"
: "${BACKUP_RECIPIENT:?falta la clave pública de age}" "${BACKUP_REMOTE:?falta el destino de rclone}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
file="zenv-$(date -u +%Y%m%dT%H%M%SZ).dump.age"

# Sin tubería: en sh, un fallo de pg_dump a la izquierda pasaría desapercibido.
./zenv.sh exec -T postgres pg_dump -U postgres -d zenv --format=custom >"$work/zenv.dump"
age --recipient "$BACKUP_RECIPIENT" --output "$work/$file" "$work/zenv.dump"
rm "$work/zenv.dump"
rclone copyto "$work/$file" "$BACKUP_REMOTE/$file"
# Solo si la copia nueva ha llegado.
rclone delete --min-age 30d --include 'zenv-*.dump.age' "$BACKUP_REMOTE"
echo "Copia enviada: $file"
if [ -n "${BACKUP_PING_URL:-}" ]; then curl -fsS --max-time 10 --retry 3 "$BACKUP_PING_URL" >/dev/null; fi
