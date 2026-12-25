<div align="center">

<img src="apps/web/public/favicon.svg" alt="" width="72">

# Zenv

**Variables de entorno cifradas, por proyecto y entorno. Cada lectura queda registrada.**

[![CI](https://github.com/pierooof/zenv/actions/workflows/ci.yml/badge.svg)](https://github.com/pierooof/zenv/actions/workflows/ci.yml)

[Demo](https://zenv.pierooof.dev) · [Cómo funciona](#cómo-funciona) · [Empezar](#empezar) · [Documentación](#documentación)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/variables-oscuro.png">
  <img src="docs/images/variables-claro.png" alt="Variables de un entorno en Zenv: los secretos aparecen ocultos y el panel lateral muestra uno revelado, con sus versiones">
</picture>

Zenv sustituye los archivos `.env` que se pasan por chat. Es una aplicación web que instalas en tu servidor: guarda los secretos cifrados, decide quién puede leer cada entorno y anota quién leyó qué.

> [!WARNING]
> La demo es pública: no guardes en ella secretos reales. Con «Ver demo» la recorres sin cuenta, en modo de solo lectura. Zenv no ha pasado una auditoría de seguridad externa.

## Qué hace

- **Entornos separados.** Cada proyecto empieza con Development, Staging y Production. Los entornos protegidos piden la contraseña de nuevo para leer sus valores.
- **Cuatro roles por proyecto.** Un Developer trabaja en los entornos normales sin poder leer los protegidos.
- **Historial de versiones.** Los valores anteriores se conservan, también cifrados.
- **Comparador.** Enseña qué falta o difiere entre dos entornos, sin mostrar los valores.
- **Importar y exportar `.env`.** Con revisión previa y errores por línea.
- **Auditoría.** Registra cada lectura de un secreto, cada cambio y cada acceso denegado, nunca los valores.
- **Rotación de claves.** Tanto la clave maestra como las de los proyectos, sin perder datos.

| Comparar entornos | Auditoría |
|---|---|
| ![Comparador: cada variable aparece como igual, diferente o ausente en uno de los entornos](docs/images/comparar.png) | ![Auditoría: lista de quién vio, creó o cambió cada variable, con entorno, IP y fecha](docs/images/auditoria.png) |

<details>
<summary>Pantalla de entrada</summary>

![Pantalla de entrada, con la Z de Zenv sobre amarillo](docs/images/entrada.png)

</details>

## Cómo funciona

```mermaid
flowchart LR
  U[Navegador] -->|HTTPS| C[Caddy]
  C --> A[Node: API y web]
  A --> P[(PostgreSQL)]
  K[/Clave maestra, en un archivo/] -.->|solo lectura| A
```

Un solo proceso sirve la API y la web desde el mismo origen. La clave maestra vive en un archivo, fuera de la base de datos.

### Cifrado

```mermaid
flowchart LR
  KEK[Clave maestra] -->|cifra| DEK[Clave del proyecto]
  DEK -->|cifra| V[Cada valor y cada versión]
```

- Todos los valores se cifran con AES-256-GCM, también los no sensibles.
- Cada proyecto tiene su propia clave, que se guarda cifrada con la clave maestra.
- Cada valor queda ligado a su proyecto, entorno, nombre y versión. Si alguien lo altera o lo mueve en la base de datos, el descifrado falla.

### Permisos

| | Viewer | Developer | Admin | Owner |
|---|:---:|:---:|:---:|:---:|
| Ver nombres y valores no sensibles* | Sí | Sí | Sí | Sí |
| Leer secretos y editar, en entornos normales | No | Sí | Sí | Sí |
| Leer secretos y editar, en entornos protegidos | No | No | Sí | Sí |
| Gestionar entornos y miembros, y ver la auditoría | No | No | Sí | Sí |
| Transferir o eliminar el proyecto | No | No | No | Sí |

\* En un entorno protegido, todos los valores están ocultos. Solo el Owner gestiona a los Admin.

### Qué protege y qué no

| Situación | ¿Protege? |
|---|---|
| Roban la base de datos o una copia de seguridad | Sí, mientras no roben también la clave maestra |
| Alguien altera o intercambia valores cifrados | Sí: el descifrado falla |
| Se filtran los logs | Sí: no contienen valores |
| Alguien controla el servidor | **No**: puede leer los valores |
| Roban la contraseña de un usuario | **No**: todavía no hay segundo factor (MFA) |

No es cifrado de extremo a extremo. Los nombres de las variables, sus descripciones y los correos se guardan sin cifrar.

## Tecnologías

| Parte | Con qué |
|---|---|
| Web | React 19, React Router 8, TanStack Query 5, Tailwind CSS 4, Vite 8 |
| API | Node.js 26, Express 5, Zod 4, Prisma 7, Pino |
| Datos | PostgreSQL 18, con un rol distinto para la aplicación, las migraciones y el mantenimiento |
| Seguridad | `node:crypto` (AES-256-GCM y scrypt), jose, Helmet |
| Pruebas | Vitest, Playwright en Chromium, Firefox y WebKit, axe |
| Despliegue | Docker Compose, Caddy, copias cifradas con age y rclone |

Todo está escrito en TypeScript, en un único repositorio con pnpm:

```text
apps/api          API, cifrado y órdenes de servidor
apps/web          interfaz
packages/shared   esquemas, permisos y límites que comparten ambas
e2e               pruebas de extremo a extremo
deploy            Docker, Caddy, copias y secretos
docs              diseño y operación
```

## Empezar

Necesitas [pnpm](https://pnpm.io/installation) y Docker. `pnpm install` descarga la versión de Node del proyecto, sin tocar la del sistema.

```bash
git clone https://github.com/pierooof/zenv.git && cd zenv
pnpm install
pnpm generate     # cliente de Prisma
pnpm run setup    # crea .env y .secrets/, sin sobrescribir
pnpm db:up        # PostgreSQL y Mailpit
pnpm db:migrate   # crea o actualiza las tablas
pnpm dev
```

Abre <http://localhost:5173> y crea una cuenta. El correo de confirmación llega a Mailpit, en <http://localhost:58025>.

Para ver el botón «Ver demo», ejecuta `pnpm zenv demo seed` y pon `DEMO_LOGIN_ENABLED=true` en `.env`.

Para instalarlo en un servidor, sigue el [manual de operación](docs/RUNBOOK.md).

### Comprobaciones

```bash
pnpm lint
pnpm typecheck
pnpm test         # necesita pnpm db:up
pnpm build
pnpm test:e2e     # necesita pnpm build y pnpm exec playwright install
```

<details>
<summary>Cambiar el modelo de datos</summary>

Edita `apps/api/prisma/schema.prisma` y genera el SQL a partir de la base de datos de desarrollo, ya migrada:

```bash
cd apps/api
export DATABASE_URL_FILE=../../.secrets/zenv_migrator_url
mkdir prisma/migrations/<fecha>_<nombre>
pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script -o prisma/migrations/<fecha>_<nombre>/migration.sql
```

Revisa el SQL, añade los permisos de `zenv_app` y `zenv_ops` para las tablas nuevas y ejecuta `pnpm db:migrate`. No uses `prisma migrate dev`: necesita crear bases de datos y el rol de migración no puede.

</details>

## Documentación

- [Plan técnico](docs/PROJECT_PLAN.md): arquitectura, API, cifrado, riesgos y decisiones.
- [Operación](docs/RUNBOOK.md): instalación, copias, restauración, rotación de claves e incidentes.
- [Dirección visual](docs/DESIGN.md): el signo `=` como sistema.

## Licencia

[MIT](LICENSE). Las fuentes Archivo y Martian Mono tienen su propia licencia, la [OFL](apps/web/src/fonts/).
