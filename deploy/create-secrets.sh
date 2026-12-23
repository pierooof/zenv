#!/bin/sh
# Crea los secretos de producción. Como root, en el servidor. No sobrescribe los que ya existen.
set -eu
umask 077
dir="${1:-/etc/zenv/secrets}"
app=10001      # usuario del contenedor de Zenv
postgres=70    # usuario de la imagen postgres:alpine
mkdir -p "$dir"
chmod 711 "$dir"

create() { # nombre, propietario; el contenido llega por la entrada estándar
  if [ -e "$dir/$1" ]; then
    cat >/dev/null
    echo "ya existe  $1"
  else
    cat >"$dir/$1"
    echo "creado     $1"
  fi
  chown "$2:$2" "$dir/$1"
  chmod 400 "$dir/$1"
}
password() { head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'; }
key() { head -c 32 /dev/urandom | base64 | tr -d '\n'; }

password | create postgres_password "$postgres"
for role in migrator app ops; do
  password | create "zenv_${role}_password" "$postgres"
  printf 'postgresql://zenv_%s:%s@%s/zenv' "$role" "$(cat "$dir/zenv_${role}_password")" "${ZENV_DB_HOST:-postgres:5432}" | create "zenv_${role}_url" "$app"
done
key | create zenv_jwt_key "$app"
printf '{"active":"k1","keys":{"k1":"%s"}}' "$(key)" | create zenv_keyring "$app"
if [ -e "$dir/smtp_password" ]; then
  chown "$app:$app" "$dir/smtp_password"
  chmod 400 "$dir/smtp_password"
elif [ -z "${RESEND_API_KEY:-}" ]; then
  echo "FALTA      smtp_password: escribe en ese archivo la contraseña de tu servidor de correo y repite esta orden"
fi
echo "Guarda ahora una copia de zenv_keyring fuera del servidor y separada de las copias de la base de datos."
