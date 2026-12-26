#!/bin/sh
# Arranque en Railway, que no monta archivos secretos: se crean una vez en un volumen propio.
# Empieza como root para prepararlo todo y sirve la aplicación como un usuario sin privilegios.
set -eu
cd "$(dirname "$0")/.."
secrets=/data/secrets

export ZENV_DB_HOST="$PGHOST:$PGPORT" POSTGRES_USER="$PGUSER" ZENV_DATABASES=zenv
deploy/create-secrets.sh "$secrets"
# La aplicación no puede leer las conexiones con más permisos: solo root migra y hace mantenimiento.
chown 0 "$secrets/zenv_migrator_url" "$secrets/zenv_ops_url"
ln -sfn "$secrets" /run/secrets
export DATABASE_URL_FILE="$secrets/zenv_app_url" OPS_DATABASE_URL_FILE="$secrets/zenv_ops_url"
export JWT_KEY_FILE="$secrets/zenv_jwt_key" KEYRING_FILE="$secrets/zenv_keyring"

if [ -n "${RESEND_API_KEY:-}" ]; then
  rm -f /tmp/resend_api_key
  (umask 077 && printf '%s' "$RESEND_API_KEY" >/tmp/resend_api_key)
  chown 10001 /tmp/resend_api_key
  export RESEND_API_KEY_FILE=/tmp/resend_api_key
fi

# Órdenes de servidor, desde `railway ssh`: sh deploy/railway.sh keys verify
if [ $# -gt 0 ]; then exec node apps/api/src/cli.ts "$@"; fi

# La base de datos puede tardar o estar reiniciándose. Si no aparece, Railway vuelve a arrancar el servicio.
export PGCONNECT_TIMEOUT=5
tries=0
until psql -d postgres -qtAc 'SELECT 1' >/dev/null 2>&1; do
  tries=$((tries + 1))
  if [ "$tries" -ge 20 ]; then echo "La base de datos no responde" >&2; exit 1; fi
  sleep 2
done
if [ "$(psql -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = 'zenv'")" != 1 ]; then
  sh deploy/postgres-init/01-roles.sh
fi
(cd apps/api && DATABASE_URL_FILE="$secrets/zenv_migrator_url" node_modules/.bin/prisma migrate deploy)

# La aplicación no debe conocer la contraseña de administración de la base de datos.
unset PGHOST PGPORT PGUSER PGPASSWORD RESEND_API_KEY
# Al arrancar y luego cada día: con Serverless el contenedor puede no llegar a estar 24 h despierto.
(while true; do node apps/api/src/cli.ts maintenance || true; sleep 86400; done) &
exec su-exec 10001:10001 node apps/api/src/server.ts
