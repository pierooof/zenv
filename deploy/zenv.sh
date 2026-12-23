#!/bin/sh
# docker compose con la configuración de producción. Uso: deploy/zenv.sh up -d
set -eu
cd "$(dirname "$0")"
export ZENV_ETC="${ZENV_ETC:-/etc/zenv}"
export ZENV_SECRETS="$ZENV_ETC/secrets"
export ZENV_VERSION="${ZENV_VERSION:-$(git rev-parse --short HEAD)}"
exec docker compose --env-file "$ZENV_ETC/zenv.env" -f compose.yml ${ZENV_COMPOSE_OVERRIDE:+-f "$ZENV_COMPOSE_OVERRIDE"} "$@"
