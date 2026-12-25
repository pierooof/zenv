# Zenv: operación

Todas las órdenes se ejecutan en el servidor, como root, desde la carpeta del repositorio. `deploy/zenv.sh` es `docker compose` con la configuración de producción.

## Instalar

Necesitas un VPS con Docker, un dominio que apunte a él, un servidor de correo con TLS y un destino externo para las copias.

1. Abre solo los puertos 22, 80 y 443. Permite SSH solo con clave.
2. Instala las herramientas de las copias: `apt install age rclone jq`.
3. Clona el repositorio y prepara la configuración:

   ```bash
   install -d -m 755 /etc/zenv && install -d -m 711 /etc/zenv/secrets
   cp deploy/zenv.env.example /etc/zenv/zenv.env   # y edítalo
   (umask 077; cat > /etc/zenv/secrets/smtp_password)   # escribe la contraseña y pulsa Ctrl+D
   deploy/create-secrets.sh
   ```

4. **Antes de guardar ningún dato**, copia `/etc/zenv/secrets/zenv_keyring` fuera del servidor: un gestor de contraseñas o un soporte sin conexión, nunca junto a las copias de la base de datos. Sin ese archivo, los valores no se pueden recuperar.
5. En **otro equipo**, crea la clave de las copias con `age-keygen`. Guarda allí la parte privada y pon la pública en `BACKUP_RECIPIENT`. Configura el destino con `rclone config` y ponlo en `BACKUP_REMOTE`.
6. Arranca y crea el primer usuario, que recibirá un correo para elegir su contraseña:

   ```bash
   deploy/zenv.sh build && deploy/zenv.sh up -d
   deploy/zenv.sh run --rm cli users create tu@correo.com "Tu nombre"
   ```

7. Programa las tareas diarias en `/etc/cron.d/zenv` (cambia la ruta del repositorio):

   ```cron
   MAILTO=tu@correo.com
   15 3 * * * root /opt/zenv/deploy/backup.sh
   45 3 * * * root /opt/zenv/deploy/zenv.sh run --rm -T cli maintenance
   ```

8. Vigila `https://tu-dominio/healthz` con un monitor externo. Con `BACKUP_PING_URL`, un servicio como Healthchecks avisa si un día falta la copia.
9. Haz una copia y restáurala en otra máquina antes de guardar secretos reales.

La demo pública (`DEMO_MODE` y `REGISTRATION_ENABLED` en `true`) debe ser otra instalación, con otras claves.

## Publicar una versión

```bash
git rev-parse --short HEAD   # anótala: es la versión a la que volver
deploy/backup.sh
git pull && deploy/zenv.sh build && deploy/zenv.sh up -d
curl -fsS https://tu-dominio/healthz
```

`up` aplica las migraciones antes de arrancar la aplicación. Para volver atrás: `ZENV_VERSION=<versión anterior> deploy/zenv.sh up -d --no-build`.

## Restaurar una copia

En una máquina limpia, sigue los pasos 1 a 3 de la instalación, pero coloca antes tu copia de la clave maestra en `/etc/zenv/secrets/zenv_keyring`. `create-secrets.sh` la respeta y crea lo demás. Debe contener la clave que estaba activa el día de la copia.

```bash
deploy/zenv.sh build
deploy/zenv.sh up -d --wait postgres
age --decrypt --identity clave-privada.txt zenv-FECHA.dump.age \
  | deploy/zenv.sh exec -T postgres pg_restore -U postgres -d zenv --clean --if-exists --exit-on-error
deploy/zenv.sh up -d
deploy/zenv.sh run --rm cli keys verify
```

`keys verify` descifra todos los valores sin mostrarlos. Después borra `clave-privada.txt` del servidor. Las sesiones anteriores se cierran, porque la clave de firma es nueva.

## Rotar la clave maestra (KEK)

Cada año, o de inmediato si sospechas que se ha filtrado.

1. Añade una clave nueva, que pasa a ser la activa, y guarda una copia externa del archivo:

   ```bash
   docker run --rm --user 0 --network none -v /etc/zenv/secrets:/secrets "zenv:$(git rev-parse --short HEAD)" \
     node apps/api/src/cli.ts keys generate /secrets/zenv_keyring
   chown 10001:10001 /etc/zenv/secrets/zenv_keyring
   ```

2. Recifra las claves de los proyectos y comprueba que solo se usa la nueva:

   ```bash
   deploy/zenv.sh up -d --force-recreate --wait app
   deploy/zenv.sh run --rm cli keys rewrap-kek
   deploy/zenv.sh run --rm cli keys verify
   ```

3. Quita la anterior (aquí, `k1`) del servidor. Si alguna todavía hace falta, la aplicación no arranca y dice cuál:

   ```bash
   cd /etc/zenv/secrets && (umask 077; jq 'del(.keys.k1)' zenv_keyring > nuevo) \
     && chown 10001:10001 nuevo && chmod 400 nuevo && mv nuevo zenv_keyring && cd -
   deploy/zenv.sh up -d --force-recreate --wait app
   ```

4. Conserva `k1` sin conexión hasta que caduque la última copia de seguridad que la necesita: 30 días.

## Rotar las claves de los proyectos (DEK)

```bash
deploy/zenv.sh run --rm cli keys rotate-dek --all
```

También acepta el identificador de un proyecto. Funciona con la aplicación en marcha. Si se interrumpe, repite la orden: continúa donde se quedó.

## Incidentes

| Qué ha pasado | Qué hacer |
|---|---|
| Se filtra la base de datos o una copia descifrada | Los valores siguen cifrados, pero quedan expuestos nombres, descripciones, correos y hashes de contraseñas. Cambia la clave JWT, rota las DEK y pide a todos que cambien su contraseña |
| Se filtra la clave maestra | Rota la KEK y después las DEK |
| Se filtran ambas, o alguien entra en el servidor | **Cambia los secretos en su origen** (Stripe, bases de datos…). Recifrar no protege lo que ya se copió. Reinstala el servidor |
| Se filtra la clave JWT | Borra `/etc/zenv/secrets/zenv_jwt_key`, ejecuta `deploy/create-secrets.sh` y recrea `app`. Se cierran todas las sesiones |
| Alguien deja el equipo | Expúlsalo de los proyectos. En la auditoría verás qué valores leyó: cámbialos en su origen |
| `INTEGRITY_ERROR`, o `keys verify` muestra `DAÑADO` | Un valor se alteró fuera de la aplicación. Conserva una copia de la base de datos, revisa quién accede a ella y restaura. Mientras tanto, ese entorno puede no listarse |
| Se pierde la clave maestra y su copia | Los valores son irrecuperables. Hay que introducirlos de nuevo |

Los logs están en `deploy/zenv.sh logs app`. No contienen valores, cuerpos ni cookies; cada respuesta de error lleva un `requestId` para localizarla.

## Demo pública en Railway

La demo vive en Railway, detrás de Cloudflare, y no sigue los pasos anteriores: `deploy/railway.sh` prepara los secretos, crea los roles, migra y arranca. Cada `push` a `main` la actualiza.

- **Servicios:** `Postgres` y `zenv`. El segundo tiene un volumen en `/data`, con la clave maestra en `/data/secrets/zenv_keyring`. Si se borra ese volumen, los valores no se pueden recuperar.
- **Variables que pones tú:** `RESEND_API_KEY`, en el servicio `zenv`.
- **Órdenes de servidor:** con la CLI de Railway, `railway ssh` y después `sh deploy/railway.sh keys verify`, o cualquier otra orden de `zenv`.
- **`TRUST_PROXY`** contiene la red interna de Railway y las [redes de Cloudflare](https://www.cloudflare.com/ips/). Si Cloudflare añade redes, hay que actualizarla o los límites por IP contarán la suya.
- **«Ver demo»:** entra sin cuenta con un usuario compartido, sin contraseña y de solo lectura. Para activarlo:
  1. Con esta versión ya desplegada, `railway ssh` y `sh deploy/railway.sh demo seed`.
  2. En el servicio `zenv`, `DEMO_LOGIN_ENABLED=true`. Para apagarlo, `false`: también cierra las sesiones de demo abiertas.

  `demo seed` se puede repetir cuando se quiera: rehace los proyectos de ejemplo con fechas recientes y borra la actividad de los visitantes. Solo toca los identificadores fijos de `apps/api/src/demo.ts`.
- **Es una demo:** quien controle la cuenta de Railway tiene a la vez la base de datos y la clave maestra. Para secretos reales, usa la instalación en un servidor propio.
