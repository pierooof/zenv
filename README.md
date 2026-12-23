# Zenv

Gestión de variables de entorno por proyecto y entorno (Development, Staging, Production), con todos los valores cifrados.

- Roles por proyecto y entornos protegidos, que piden la contraseña de nuevo para leer sus valores.
- Cifrado AES-256-GCM con una clave por proyecto y una clave maestra fuera de la base de datos. Ambas se pueden rotar.
- Historial de versiones cifrado, auditoría de cada lectura y cambio, comparador de entornos, e importación y exportación de `.env`.

Diseño y decisiones en [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md). Instalación, copias y rotación de claves en [docs/RUNBOOK.md](docs/RUNBOOK.md).

**Límites conocidos:** no tiene MFA, y quien controle el servidor puede leer los valores. No ha pasado una auditoría de seguridad externa.

## Desarrollo

Necesitas pnpm y Docker. `pnpm install` descarga la versión de Node del proyecto, sin tocar la del sistema.

```bash
pnpm install
pnpm generate     # cliente de Prisma
pnpm run setup    # crea .env y .secrets/, sin sobrescribir
pnpm db:up        # PostgreSQL en 55432 y Mailpit en http://localhost:58025
pnpm db:migrate   # crea o actualiza las tablas
pnpm dev          # web en http://localhost:5173, API en el puerto 3000
```

## Cambiar el modelo de datos

Edita `apps/api/prisma/schema.prisma` y genera el SQL a partir de la base de datos de desarrollo, ya migrada:

```bash
cd apps/api
export DATABASE_URL_FILE=../../.secrets/zenv_migrator_url
mkdir prisma/migrations/<fecha>_<nombre>
pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script -o prisma/migrations/<fecha>_<nombre>/migration.sql
```

Revisa el SQL, añade los permisos de `zenv_app` y `zenv_ops` para las tablas nuevas y ejecuta `pnpm db:migrate`. No uses `prisma migrate dev`: necesita crear bases de datos y el rol de migración no puede.

## Comprobaciones

```bash
pnpm lint
pnpm typecheck
pnpm test         # necesita pnpm db:up
pnpm build
pnpm test:e2e     # necesita pnpm build y pnpm exec playwright install
```
