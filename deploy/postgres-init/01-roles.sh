#!/bin/sh
# Se ejecuta una sola vez, al crear el volumen. Los permisos por tabla están en las migraciones.
set -eu

secret() { cat "/run/secrets/$1"; }

psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres \
  -v migrator="$(secret zenv_migrator_password)" \
  -v app="$(secret zenv_app_password)" \
  -v ops="$(secret zenv_ops_password)" <<'SQL'
CREATE ROLE zenv_migrator LOGIN PASSWORD :'migrator';
CREATE ROLE zenv_app LOGIN PASSWORD :'app';
CREATE ROLE zenv_ops LOGIN PASSWORD :'ops';
SQL

for db in $ZENV_DATABASES; do
  psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres -v db="$db" <<'SQL'
CREATE DATABASE :"db";
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db" TO zenv_migrator, zenv_app, zenv_ops;
SQL
  psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$db" <<'SQL'
ALTER SCHEMA public OWNER TO zenv_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO zenv_app, zenv_ops;
SQL
done
