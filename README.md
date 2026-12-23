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
pnpm dev          # web en http://localhost:5173, API en el puerto 3000
```

## Comprobaciones

```bash
pnpm lint
pnpm typecheck
pnpm test         # necesita pnpm db:up
pnpm build
pnpm test:e2e     # necesita pnpm build
```
