# Zenv

Gestión de variables de entorno por proyecto y entorno, con los valores cifrados. En desarrollo: aún no guarda secretos.

Diseño completo en [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md).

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
pnpm test:e2e     # necesita pnpm build
```
