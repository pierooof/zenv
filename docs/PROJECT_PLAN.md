# Zenv: plan técnico del proyecto

| | |
|---|---|
| Estado | Fases 1 a 11 terminadas. Fase 12 preparada y ensayada en local; falta publicarla en un VPS |
| Fecha | 2026-12-23 |
| Alcance | Versión 1 |
| Punto de partida | Repositorio vacío, sin código previo |

## Índice

1. [Resumen ejecutivo](#1-resumen-ejecutivo)
2. [Problema que resuelve](#2-problema-que-resuelve)
3. [Alcance del producto](#3-alcance-del-producto)
4. [Requisitos funcionales](#4-requisitos-funcionales)
5. [Requisitos no funcionales](#5-requisitos-no-funcionales)
6. [Arquitectura](#6-arquitectura)
7. [Diagramas Mermaid](#7-diagramas-mermaid)
8. [Modelo de datos](#8-modelo-de-datos)
9. [Relaciones entre entidades](#9-relaciones-entre-entidades)
10. [Estructura de carpetas](#10-estructura-de-carpetas)
11. [Diseño de endpoints REST](#11-diseño-de-endpoints-rest)
12. [Arquitectura criptográfica](#12-arquitectura-criptográfica)
13. [Gestión de claves](#13-gestión-de-claves)
14. [Estrategia de permisos](#14-estrategia-de-permisos)
15. [Sistema de auditoría](#15-sistema-de-auditoría)
16. [Testing](#16-testing)
17. [Despliegue](#17-despliegue)
18. [Variables de entorno](#18-variables-de-entorno)
19. [Riesgos técnicos](#19-riesgos-técnicos)
20. [Alternativas tecnológicas](#20-alternativas-tecnológicas)
21. [Justificación de decisiones](#21-justificación-de-decisiones)
22. [Roadmap](#22-roadmap)
23. [Criterios de aceptación](#23-criterios-de-aceptación)

---

## 1. Resumen ejecutivo

Zenv es una aplicación web para gestionar las variables de entorno de varios proyectos en un solo sitio. Cada proyecto tiene entornos (Development, Staging y Production por defecto), miembros con roles, historial de cambios e importación y exportación de archivos `.env`.

La seguridad manda sobre el resto de funciones:

- **Todos los valores se guardan cifrados** con AES-256-GCM, también los no sensibles y las versiones antiguas.
- **La clave maestra vive fuera de la base de datos y del repositorio.** Quien robe solo la base de datos o un backup no puede leer los valores.
- **Production está protegido por defecto:** solo Owner y Admin acceden a sus valores, y deben haber introducido su contraseña en los últimos 10 minutos.
- **Cada revelación y exportación queda auditada** antes de entregar el valor.

Es un monolito modular en TypeScript (React, Express, Prisma, PostgreSQL) que se despliega con Docker Compose en un VPS. La primera versión es un proyecto de portafolio con calidad de producción: una instancia, sin alta disponibilidad ni facturación.

La limitación principal: el servidor descifra los valores, así que quien controle el VPS como root, o el proceso de la aplicación, puede leerlos. La sección [19](#19-riesgos-técnicos) recoge esta y otras limitaciones.

## 2. Problema que resuelve

| Situación habitual | Consecuencia | Respuesta de Zenv |
|---|---|---|
| Los `.env` se comparten por chat o correo | Copias de secretos sin control | Un único sitio con permisos |
| Nadie sabe qué variable falta en cada entorno | Despliegues que fallan | Comparador de entornos |
| No se sabe quién cambió un valor ni cuándo | Incidentes difíciles de investigar | Historial y auditoría |
| Todo el equipo tiene los secretos de producción | Más superficie de ataque | Entornos protegidos |
| Los secretos se guardan en texto plano | Una filtración lo expone todo | Cifrado con claves separadas |

**Usuarios:** desarrolladores individuales y equipos pequeños, de hasta 50 miembros por proyecto.

## 3. Alcance del producto

### Incluido en la v1

- Registro, verificación de correo, inicio y cierre de sesión, recuperación de contraseña y gestión de cuenta.
- Proyectos, miembros, invitaciones y cuatro roles.
- Entornos: crear, renombrar, proteger, duplicar, comparar y eliminar.
- Variables: crear, editar, eliminar, describir, buscar, marcar como sensibles, mostrar y ocultar.
- Importación y exportación de `.env`.
- Historial de variables y registro de auditoría.
- Cifrado, rotación de claves, backups y restauración.

### Fuera de la v1

| Función | Motivo |
|---|---|
| Autenticación multifactor (MFA) | Primera candidata para la v1.1. Riesgo aceptado: [R-06](#19-riesgos-técnicos) |
| SSO, organizaciones y facturación | No aportan al objetivo de portafolio |
| Alta disponibilidad | El destino es un único VPS |
| Tokens de API, CLI para desarrolladores e integraciones CI/CD | Abren otra vía de acceso a los secretos y necesitan su propio diseño |
| Cambio de correo de la cuenta | Exige un segundo flujo de verificación |
| Interpolación de `${VAR}` | El valor se conserva tal cual; interpretarlo es tarea de quien lo consume |

### Límites del producto

| Recurso | Límite |
|---|---|
| Proyectos creados por usuario | 20 |
| Entornos por proyecto | 10 |
| Miembros por proyecto | 50 |
| Variables por entorno | 500 |
| Tamaño de un valor | 32 KiB |
| Tamaño de un `.env` importado | 256 KiB |

### Demo pública y uso propio

Son **dos despliegues separados**, con base de datos y claves distintas. La demo avisa de que no se introduzcan secretos reales. La instancia personal desactiva el registro abierto con `REGISTRATION_ENABLED=false`.

Con `DEMO_LOGIN_ENABLED`, «Ver demo» abre una sesión con un usuario fijo, sin contraseña y de solo lectura:

- `http/route.ts` rechaza con `DEMO_READ_ONLY` toda ruta con sesión que no sea GET, salvo las marcadas con `demo`: salir, revelar, comparar y exportar.
- No lee entornos protegidos, porque no puede confirmar una contraseña.
- Sus sesiones y eventos no guardan la IP, y cada visitante solo ve su propia sesión.

## 4. Requisitos funcionales

Las columnas API y Pruebas remiten a las secciones [11](#11-diseño-de-endpoints-rest) y [16](#16-testing).

| ID | Requisito | API | Pruebas |
|---|---|---|---|
| RF-01 | Registrarse y verificar el correo | A-01, A-02, A-03 | T-AUT-01, T-AUT-02 |
| RF-02 | Iniciar sesión | A-04 | T-AUT-03, T-AUT-04 |
| RF-03 | Cerrar sesión con efecto inmediato | A-05 | T-AUT-05 |
| RF-04 | Recuperar la contraseña | A-07, A-08 | T-AUT-06 |
| RF-05 | Gestionar la cuenta: nombre, contraseña, sesiones y baja | U-01 a U-06 | T-AUT-07 |
| RF-06 | Crear, editar y eliminar proyectos | P-01 a P-05 | T-PRJ-01 |
| RF-07 | Gestionar miembros, invitaciones y roles | P-06 a P-13 | T-PRJ-02, T-PER-01 |
| RF-08 | Crear, renombrar, proteger y eliminar entornos | E-01 a E-04 | T-ENT-01 |
| RF-09 | Duplicar la configuración de un entorno | E-05 | T-ENT-02 |
| RF-10 | Comparar dos entornos y ver variables ausentes o diferentes | E-06 | T-ENT-03 |
| RF-11 | Crear variables con descripción | V-01, V-02 | T-VAR-01 |
| RF-12 | Editar valores y descripciones | V-03 | T-VAR-02 |
| RF-13 | Eliminar variables | V-04 | T-VAR-03 |
| RF-14 | Marcar variables como sensibles | V-02, V-03 | T-VAR-04 |
| RF-15 | Mostrar y ocultar valores; ocultos por defecto si son sensibles | V-05 | T-VAR-05 |
| RF-16 | Buscar variables por nombre y descripción | V-01 | T-VAR-06 |
| RF-17 | Importar `.env` con validación, detección de duplicados y errores por línea | I-01, I-02 | T-IMP-01 a T-IMP-04 |
| RF-18 | Exportar `.env` | I-03 | T-EXP-01, T-EXP-02 |
| RF-19 | Consultar el historial: qué cambió, quién y cuándo | H-01, V-06 | T-AUD-01 |
| RF-20 | Revelar un valor anterior, con los mismos permisos que el actual | V-07 | T-AUD-02 |
| RF-21 | Consultar la auditoría del proyecto | H-02 | T-AUD-03 |

La búsqueda se hace en el navegador sobre el listado ya cargado, que tiene 500 variables como máximo. Nunca busca dentro de los valores.

## 5. Requisitos no funcionales

| ID | Requisito | Cómo se comprueba |
|---|---|---|
| RNF-01 | Ningún valor en claro en base de datos, backups, logs, auditoría o URL | T-CIF-05: se siembra un valor marcador y se busca en el volcado y los logs |
| RNF-02 | La aplicación no arranca con claves ausentes, mal formadas o con permisos de archivo abiertos | T-CIF-06 |
| RNF-03 | Un valor cifrado alterado o movido nunca se devuelve | T-INT-01, T-INT-02 |
| RNF-04 | Cada endpoint declara su permiso; sin declaración se deniega | T-PER-02 |
| RNF-05 | Listar 500 variables en menos de 300 ms (p95) en un VPS de 2 vCPU | Medido en desarrollo (28 hilos), no en un VPS: 9 ms con valores ocultos y 20 ms descifrando los 500 |
| RNF-06 | Pérdida máxima de datos de 24 h; recuperación en menos de 4 h | Simulacro de restauración en la fase 12 |
| RNF-07 | Accesibilidad WCAG 2.2 AA en los flujos principales | Revisión con teclado y contraste en la fase 11 |
| RNF-08 | Últimas dos versiones de Chrome, Firefox, Edge y Safari | Playwright en Chromium, Firefox y WebKit |
| RNF-09 | TypeScript estricto, sin `any` en `crypto` ni en autorización | Comprobación de tipos en CI |
| RNF-10 | Dependencias con versión exacta y sin vulnerabilidades altas conocidas | Lockfile y `pnpm audit` en CI |

## 6. Arquitectura

### 6.1 Visión general

Un monolito modular. Un proceso Express sirve la API en `/api/v1` y los archivos de la SPA de React desde el mismo origen, lo que evita CORS y permite cookies `SameSite=Strict`. Caddy termina TLS por delante. PostgreSQL queda en una red interna.

### 6.2 Módulos y responsabilidades

| Módulo | Responsable de | No puede |
|---|---|---|
| `auth` | Registro, login, sesiones, tokens de correo, contraseñas, reautenticación | Conocer proyectos |
| `users` | Perfil, sesiones activas y baja de la cuenta | Leer hashes de contraseña fuera de `auth` |
| `projects` | Proyectos, miembros, invitaciones y **la función única de autorización** | Leer valores |
| `environments` | Entornos, protección, duplicado y comparación | Usar claves directamente |
| `variables` | Metadatos, versiones y revelación | Registrar valores en logs |
| `crypto` | Cifrar y descifrar valores, crear y rotar claves. **Único módulo que toca claves** | Decidir permisos |
| `audit` | Registrar y consultar eventos | Aceptar valores: su tipo de entrada no tiene ese campo |
| `transfer` | Analizar y generar `.env` | Escribir en tablas: delega en `variables` |

**Reglas de dependencia.** Los módulos se llaman por las funciones que exporta su `index.ts`. `crypto` y `audit` no dependen de ningún módulo de negocio. Solo `crypto` importa funciones de cifrado de `node:crypto`; `auth` lo usa para `scrypt`, tokens aleatorios y hashes. Una regla de lint lo comprueba.

### 6.3 Recorrido de una petición

1. Caddy termina TLS y reenvía la petición.
2. Se aplican identificador de petición, cabeceras de seguridad y límite de tamaño.
3. Rate limiting por IP.
4. En métodos que modifican, `Origin` debe coincidir con `APP_ORIGIN` y el contenido debe ser JSON.
5. Se verifican el JWT y la sesión en la base de datos.
6. Zod valida parámetros y cuerpo.
7. `authorize()` comprueba rol y entorno.
8. El servicio trabaja en una transacción que incluye el evento de auditoría.
9. Zod da forma a la respuesta, de modo que un campo no declarado no sale.

### 6.4 Autenticación y sesiones

**Contraseñas**
- `scrypt` de `node:crypto` con N=2¹⁵, r=8, p=3 y sal aleatoria de 16 bytes. Hay que fijar `maxmem` en 64 MiB, porque el valor por defecto de Node no alcanza.
- Se guardan los parámetros junto al hash para subirlos más adelante en el siguiente login.
- Como mucho 4 cálculos simultáneos, para que una ráfaga de logins no agote la memoria.
- Entre 15 y 128 caracteres, sin reglas de composición. Se rechazan las que contienen el correo o «zenv».

**Sesión**
- JWT HS256 en la cookie `__Host-zenv_session`: `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`.
- Contiene `sub`, `sid`, `iat`, `exp`, `iss` y `aud`. No lleva roles, porque quedarían obsoletos al cambiar permisos.
- El algoritmo, el emisor y la audiencia se exigen al verificar.
- El `sid` se comprueba en la tabla `Session` en cada petición. Cerrar sesión revoca al instante y no hacen falta refresh tokens.
- Caduca tras 24 h de inactividad o 7 días en total. Cada login crea una sesión nueva.
- Cambiar o recuperar la contraseña cierra las demás sesiones o todas, respectivamente.

**Verificación y recuperación**
- Tokens de 32 bytes aleatorios, de un solo uso. En la base de datos solo está su SHA-256.
- Duran 24 h (verificación), 30 min (recuperación) y 7 días (invitación).
- El enlace lleva el token en el fragmento (`#token=`), que el navegador no envía al servidor ni aparece en sus logs.
- **Verificar el correo exige también la contraseña de la cuenta.** Así, si alguien registra un correo ajeno, el dueño no activa por error una cuenta cuya contraseña conoce el atacante. El dueño puede tomar el control con la recuperación, que además verifica el correo.
- Registro, reenvío y recuperación responden siempre `202` con el mismo texto. El login calcula un hash aunque la cuenta no exista. Esto reduce la enumeración de cuentas, sin garantizar tiempos idénticos.

**Reautenticación**

Se exige haber introducido la contraseña en los últimos 10 minutos (el login cuenta) para:
- revelar, exportar o duplicar valores de un entorno protegido;
- quitar la protección de un entorno;
- eliminar un entorno o un proyecto, y transferir un proyecto;
- dar de baja la cuenta.

### 6.5 Rate limiting

| Ámbito | Límite | Clave |
|---|---|---|
| General | 300 por minuto | IP |
| Comprobar una contraseña (login, reautenticación, verificación, cambio) | 10 fallos cada 15 min | IP |
| Comprobar una contraseña | 20 fallos cada 15 min | Cuenta |
| Registro, recuperación y reenvío | 5 por hora | IP y correo |
| Revelar valores | 60 por minuto | Usuario |
| Importar, exportar y duplicar | 10 por minuto | Usuario |
| Invitar | 5 al día | Usuario |

Los contadores están en memoria: bastan para una instancia y se reinician con el proceso. El límite por cuenta permite que un tercero bloquee temporalmente el login de otra persona; se acepta porque dura 15 minutos y la recuperación sigue disponible.

### 6.6 Defensa en el navegador

- CSP estricta: `default-src 'self'`, sin scripts ni estilos en línea, `frame-ancestors 'none'`. Fuentes alojadas en la propia aplicación.
- HSTS, `X-Content-Type-Options: nosniff` y `Referrer-Policy: no-referrer`.
- Los valores revelados no se guardan en la caché de consultas, en `localStorage` ni en la URL. Se ocultan a los 30 segundos y al salir de la vista.
- React escapa el contenido; `dangerouslySetInnerHTML` se prohíbe por lint.

### 6.7 Interfaz

Interfaz en español, código en inglés. Referencias: densidad de Linear, sobriedad de Vercel, uso con teclado de Raycast y navegación por proyecto y entorno de Railway.

**Principios visuales**
- La dirección visual completa está en [DESIGN.md](DESIGN.md): el signo `=` como sistema y el amarillo solo para lo que está a la vista.
- El color de estado se reserva para errores y avisos, siempre acompañado de texto o icono.
- Tipografía sans para la interfaz y monoespaciada para nombres y valores.
- Sin tarjetas ni sombras decorativas. Temas claro y oscuro según el sistema.
- Atajos: `/` para buscar, flechas para moverse por la tabla, `Enter` para abrir el detalle y `Esc` para cerrar.

**Vista principal: selectores, tabla y detalle**

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ Zenv   api-pagos ▾  /  Development ▾                             ana@…  ▾    │
├──────────────────────────────────────────────────────────────────────────────┤
│ Variables   Comparar   Historial   Miembros   Ajustes                        │
├──────────────────────────────────────────────────┬───────────────────────────┤
│ / Buscar…              Importar  Exportar  Nueva │ DATABASE_URL           ✕  │
├──────────────────────────────────────────────────┤ Sensible                  │
│ Nombre           Valor           Modificada      │                           │
│ DATABASE_URL     ••••••••  [ver] hace 2 h · Ana  │ Valor  ••••••••  Mostrar  │
│ LOG_LEVEL        debug           ayer · Luis     │ Conexión a PostgreSQL     │
│ STRIPE_KEY       ••••••••  [ver] 12 dic · Ana    │                           │
│                                                  │ Versiones                 │
│                                                  │ v3  Ana   hace 2 h  [ver] │
│                                                  │ v2  Luis  10 dic    [ver] │
│ 3 variables                                      │ v1  Ana   1 dic     [ver] │
└──────────────────────────────────────────────────┴───────────────────────────┘
```

**Comparador**

```text
 Development ▾   ↔   Staging ▾                    Solo diferencias [x]
 ─────────────────────────────────────────────────────────────────────
 Nombre           Development   Staging        Estado
 DATABASE_URL     presente      presente       ≠ Diferente
 LOG_LEVEL        presente      presente       = Igual
 SENTRY_DSN       presente      —              ! Falta en Staging
```

**Otras vistas**
- **Dashboard:** proyectos con su rol, último cambio y entornos, cada uno con su número de variables y enlace directo. Debajo, los últimos cambios de todos los proyectos. Si no hay ninguno, una acción para crear el primero.
- **Historial:** lista cronológica con filtros por entorno; muestra quién, qué y cuándo, nunca el valor.
- **Importación:** archivo o texto, tabla de resultado por línea, elección de omitir o sobrescribir y confirmación.
- **Entorno protegido:** etiqueta con candado junto al selector y petición de contraseña al revelar.
- Cada vista define sus estados vacío, cargando, error y sin permiso.

### 6.8 Errores y logs

- Formato único: `{ "error": { "code", "message", "details" }, "requestId" }`.
- Los errores de validación devuelven la ruta del campo y un código, nunca lo recibido.
- `pino` registra método, ruta parametrizada, estado, duración, usuario e identificador. No registra cuerpos, cookies ni cabeceras de autorización. El log de consultas de Prisma se desactiva en producción.

## 7. Diagramas Mermaid

### 7.1 Contexto y despliegue

```mermaid
flowchart LR
  U[Navegador] -->|HTTPS| C
  subgraph VPS
    C[Caddy: TLS] --> A[App Node: API y SPA]
    A -->|red interna| P[(PostgreSQL)]
    K[/Archivo de claves 0400/] -.->|solo lectura| A
    O[CLI de operaciones] --> P
    K -.->|solo lectura| O
  end
  A -->|TLS| S[Servidor SMTP]
  P -->|volcado cifrado con age| B[(Backups externos)]
  K -.->|copia manual, custodia aparte| X[Gestor de contraseñas sin conexión al VPS]
```

### 7.2 Módulos

```mermaid
flowchart TD
  auth --> audit
  users --> auth
  users --> audit
  projects --> audit
  projects -->|crea la clave del proyecto| crypto
  environments --> projects
  environments --> variables
  variables --> projects
  variables --> crypto
  variables --> audit
  transfer --> projects
  transfer --> variables
  environments --> audit
  transfer --> audit
```

### 7.3 Entidad-relación

```mermaid
erDiagram
  User ||--o{ Session : tiene
  User ||--o{ UserToken : recibe
  User ||--o{ ProjectMember : participa
  User ||--o{ Invitation : envia
  User ||--o{ VariableVersion : escribe
  Project ||--|{ ProjectMember : incluye
  Project ||--o{ Invitation : tiene
  Project ||--|{ ProjectKey : protege
  Project ||--o{ Environment : contiene
  Environment ||--o{ Variable : contiene
  Variable ||--|{ VariableVersion : versiona
  ProjectKey ||--o{ VariableVersion : cifra
  Project {
    uuid id PK
    string name
  }
  ProjectKey {
    uuid projectId PK
    int version PK
    bytes wrappedKey
    string kekId
    enum status
  }
  Environment {
    uuid id PK
    uuid projectId FK
    string name
    boolean isProtected
  }
  Variable {
    uuid id PK
    uuid environmentId FK
    string name
    boolean isSensitive
    int currentVersion
    datetime deletedAt
  }
  VariableVersion {
    uuid variableId PK
    int version PK
    bytes ciphertext
    bytes nonce
    bytes tag
    int keyVersion
    uuid authorId FK
  }
  AuditEvent {
    uuid id PK
    uuid projectId
    uuid actorId
    string action
    datetime createdAt
  }
```

`AuditEvent` no tiene claves foráneas a propósito: debe sobrevivir a la eliminación del proyecto.

### 7.4 Escribir un valor

```mermaid
sequenceDiagram
  actor U as Usuario
  participant A as API
  participant Z as authorize
  participant C as crypto
  participant D as PostgreSQL
  U->>A: PATCH variable (valor, expectedVersion)
  A->>D: Inicia transacción
  A->>Z: ¿variable.write en este entorno?
  Z->>D: Rol y protección
  A->>D: Bloquea el proyecto (FOR SHARE) y lee la DEK activa cifrada
  A->>C: Cifrar valor con contexto
  C->>C: Descifra la DEK con la KEK
  C->>C: Nonce aleatorio y AES-256-GCM con AAD
  C-->>A: ciphertext, nonce, tag, keyVersion
  A->>D: Avanza currentVersion si coincide con expectedVersion
  alt La versión no coincide
    A-->>U: 409 VERSION_CONFLICT
  else Coincide
    A->>D: Inserta VariableVersion y AuditEvent
    A->>D: Confirma
    A-->>U: 200 sin el valor
  end
```

### 7.5 Revelar un valor

```mermaid
sequenceDiagram
  actor U as Usuario
  participant A as API
  participant C as crypto
  participant D as PostgreSQL
  U->>A: POST reveal
  A->>D: Autoriza por rol y protección
  opt Entorno protegido sin contraseña reciente
    A-->>U: 403 REAUTH_REQUIRED
  end
  A->>D: Lee versión y DEK cifrada en una sola consulta
  A->>C: Descifrar con contexto
  alt Tag o AAD no válidos
    A->>D: Registra integrity.failed
    A-->>U: 500 INTEGRITY_ERROR
  else Correcto
    A->>D: Registra variable.revealed y confirma
    A-->>U: 200 con el valor y Cache-Control no-store
  end
```

### 7.6 Autorización

```mermaid
flowchart TD
  I[Petición a un proyecto] --> S{¿Sesión válida?}
  S -->|No| E401[401]
  S -->|Sí| M{¿Es miembro del proyecto?}
  M -->|No| E404[404]
  M -->|Sí| R{¿El recurso pertenece al proyecto de la URL?}
  R -->|No| E404
  R -->|Sí| P{¿El rol permite la acción en este entorno?}
  P -->|No| E403[403 FORBIDDEN]
  P -->|Sí| Q{¿Exige contraseña reciente y falta?}
  Q -->|Sí| E403R[403 REAUTH_REQUIRED]
  Q -->|No| OK[Ejecutar]
```

### 7.7 Rotación de la clave de un proyecto

```mermaid
stateDiagram-v2
  [*] --> Activa: se crea el proyecto
  Activa --> Retirandose: se activa una DEK nueva
  Retirandose --> Retirandose: recifrado por lotes, reanudable
  Retirandose --> Eliminada: cero versiones la usan
  Eliminada --> [*]
```

## 8. Modelo de datos

Los identificadores son UUID generados por la aplicación, porque forman parte del contexto cifrado y deben existir antes de insertar. Las fechas se guardan en UTC con `timestamptz`.

| Entidad | Campos principales | Restricciones |
|---|---|---|
| `User` | `id`, `email`, `name`, `passwordHash`, `emailVerifiedAt`, `deletedAt`, `createdAt` | `email` único, normalizado a minúsculas |
| `Session` | `id`, `userId`, `createdAt`, `lastSeenAt`, `expiresAt`, `reauthenticatedAt`, `revokedAt`, `ip`, `userAgent` | Índice por `userId` |
| `UserToken` | `id`, `userId`, `type` (`VERIFY_EMAIL`, `RESET_PASSWORD`), `tokenHash`, `expiresAt`, `usedAt` | `tokenHash` único |
| `Project` | `id`, `name`, `description`, `createdAt`, `updatedAt` | |
| `ProjectMember` | `projectId`, `userId`, `role` (`OWNER`, `ADMIN`, `DEVELOPER`, `VIEWER`), `createdAt` | Clave (`projectId`, `userId`). Índice único parcial: un solo `OWNER` por proyecto |
| `Invitation` | `id`, `projectId`, `email`, `role`, `tokenHash`, `invitedById`, `expiresAt`, `acceptedAt`, `revokedAt` | Una pendiente por proyecto y correo. `role` no admite `OWNER` |
| `ProjectKey` | `projectId`, `version`, `wrappedKey`, `nonce`, `tag`, `kekId`, `status` (`ACTIVE`, `RETIRING`), `createdAt` | Clave (`projectId`, `version`). Una sola `ACTIVE` por proyecto |
| `Environment` | `id`, `projectId`, `name`, `isProtected`, `createdAt`, `updatedAt` | `name` único por proyecto |
| `Variable` | `id`, `projectId`, `environmentId`, `name`, `description`, `isSensitive`, `currentVersion`, `createdAt`, `updatedAt`, `deletedAt` | `name` único por entorno entre las no eliminadas |
| `VariableVersion` | `variableId`, `version`, `projectId`, `ciphertext`, `nonce`, `tag`, `keyVersion`, `authorId`, `createdAt` | Clave (`variableId`, `version`). Clave foránea (`projectId`, `keyVersion`) a `ProjectKey` |
| `AuditEvent` | `id`, `createdAt`, `actorId`, `action`, `outcome`, `projectId`, `environmentId`, `targetType`, `targetId`, `metadata`, `ip`, `requestId` | Índice (`projectId`, `createdAt`). Sin claves foráneas |

**Reglas**

- **Metadatos y valores separados.** Listar nombres consulta `Variable` y no toca ningún texto cifrado.
- **El historial son las versiones.** No hay otra copia de los valores anteriores.
- **Nombre inmutable.** `Variable.name` sigue `^[A-Za-z_][A-Za-z0-9_]*$`, con 255 caracteres como máximo. Para renombrar se crea otra variable y se elimina la anterior.
- **Concurrencia.** Editar un valor exige `expectedVersion`. Si otra persona se adelantó, se responde `409`.
- **Índices parciales.** Se declaran en `schema.prisma` con `partialIndexes`, una función de Prisma 7 aún en vista previa. Las restricciones `CHECK` (formato del nombre, longitudes de nonce y tag, correo en minúsculas) y los permisos se escriben en SQL dentro de la migración.

**Eliminación y retención**

| Qué se elimina | Efecto |
|---|---|
| Variable | Se marca con `deletedAt`. Su historial sigue disponible 90 días y después se purga |
| Entorno | Borrado definitivo de sus variables y versiones. Exige escribir su nombre |
| Proyecto | Borrado definitivo en cascada, incluidas sus claves. Exige escribir su nombre |
| Cuenta | Se anonimizan nombre y correo y se cierran sus sesiones. Se rechaza si es Owner de algún proyecto |
| Auditoría | Se purga a los 365 días |

**Roles de PostgreSQL**

| Rol | Uso | Permisos |
|---|---|---|
| `zenv_migrator` | Migraciones | Propietario del esquema |
| `zenv_app` | Aplicación | Lectura y escritura necesarias. En `AuditEvent`, `VariableVersion` y `ProjectKey`, solo `SELECT` e `INSERT`. En `Variable` no puede cambiar el nombre, el proyecto ni el entorno |
| `zenv_ops` | CLI de rotación y mantenimiento | Recifrar versiones, gestionar claves y purgar datos caducados. Sin acceso a `User` |

La aplicación puede eliminar un entorno sin permiso `DELETE` directo sobre las versiones, porque PostgreSQL ejecuta las cascadas con los permisos del propietario de la tabla.

## 9. Relaciones entre entidades

| Relación | Cardinalidad | Al eliminar |
|---|---|---|
| `User` – `Session`, `UserToken` | 1:N | La cuenta se anonimiza; sesiones y tokens se borran |
| `User` – `Project` mediante `ProjectMember` | N:M | Se elimina la pertenencia |
| `Project` – `ProjectMember` | 1:N, con exactamente un Owner | Cascada |
| `Project` – `Invitation` | 1:N | Cascada |
| `Project` – `ProjectKey` | 1:N, con una sola activa | Cascada |
| `Project` – `Environment` | 1:N | Cascada |
| `Environment` – `Variable` | 1:N | Cascada |
| `Variable` – `VariableVersion` | 1:N, mínimo una | Cascada |
| `ProjectKey` – `VariableVersion` | 1:N | Restricción aplazada: una clave en uso no se puede borrar por separado |
| `User` – `VariableVersion` (autor) | 1:N | Se conserva; el autor aparece como «Usuario eliminado» |
| `AuditEvent` – resto | Referencia lógica | Se conserva |

`Variable` y `VariableVersion` repiten `projectId` para imponer la pertenencia con claves foráneas compuestas: una versión no puede apuntar a la clave de otro proyecto, ni una variable a un entorno ajeno. La clave foránea de `VariableVersion` a `ProjectKey` debe ser `NO ACTION DEFERRABLE INITIALLY DEFERRED`. Comprobado en PostgreSQL 18: con `RESTRICT` o `NO ACTION` inmediatos, eliminar un proyecto con variables falla, porque la cascada llega antes a la clave que a las versiones. Aplazada, la eliminación funciona y sigue sin poder borrarse una clave en uso. Prisma no expresa esta opción, así que se escribe en SQL en la migración.

## 10. Estructura de carpetas

```text
zenv/
├── apps/
│   ├── api/
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   └── migrations/
│   │   ├── src/
│   │   │   ├── modules/
│   │   │   │   ├── auth/
│   │   │   │   ├── users/
│   │   │   │   ├── projects/        # incluye authorize.ts
│   │   │   │   ├── environments/
│   │   │   │   ├── variables/
│   │   │   │   ├── crypto/          # cipher.ts, keyring.ts, rotation.ts
│   │   │   │   ├── audit/
│   │   │   │   └── transfer/        # dotenv.ts: lectura y escritura
│   │   │   ├── http/                # middleware, errores, rate limiting
│   │   │   ├── config.ts            # lee y valida la configuración con Zod
│   │   │   ├── db.ts
│   │   │   ├── mailer.ts
│   │   │   ├── cli.ts               # claves, usuarios y mantenimiento
│   │   │   ├── app.ts
│   │   │   └── server.ts
│   │   └── test/                    # integración con PostgreSQL real
│   └── web/
│       └── src/
│           ├── features/            # auth, projects, environments, variables…
│           ├── components/          # botón, diálogo, tabla, campo secreto
│           └── lib/                 # cliente HTTP
├── packages/
│   └── shared/                      # esquemas Zod, tipos, matriz de permisos
├── e2e/                             # Playwright
├── deploy/
│   ├── Dockerfile
│   ├── compose.yml
│   ├── compose.dev.yml              # PostgreSQL y Mailpit
│   ├── Caddyfile
│   ├── postgres-init/               # creación de roles
│   ├── create-secrets.sh
│   ├── zenv.sh                      # docker compose con la configuración de producción
│   └── backup.sh
├── docs/
│   ├── PROJECT_PLAN.md
│   └── RUNBOOK.md                   # instalación, claves, restauración e incidentes
├── .env.example
├── .gitignore
├── package.json
└── pnpm-workspace.yaml
```

Las pruebas unitarias van junto a su archivo (`cipher.test.ts`). Cada módulo tiene como mucho rutas, servicio e `index.ts`; el servicio usa Prisma directamente, sin capa de repositorios.

La web usa la matriz de permisos compartida para ocultar acciones. La API la vuelve a aplicar siempre.

## 11. Diseño de endpoints REST

**Convenciones**

- Prefijo `/api/v1`, JSON y UUID en las rutas.
- `:p` es el proyecto, `:e` el entorno y `:v` la variable. `P` abrevia `/projects/:p` y `E` abrevia `/projects/:p/environments/:e`.
- «Reauth» indica que se exige contraseña reciente: siempre, o solo si el entorno está protegido.
- El historial y la auditoría usan paginación por cursor, con 50 elementos.
- Ninguna respuesta de creación o edición devuelve el valor.
- Todas las respuestas de la API llevan `Cache-Control: no-store`.

### Autenticación

| ID | Método y ruta | Acceso | Evento |
|---|---|---|---|
| A-01 | `POST /auth/register` | Público, si el registro está activo | `auth.registered` |
| A-02 | `POST /auth/verify-email` (token y contraseña) | Público | `auth.email_verified` |
| A-03 | `POST /auth/resend-verification` | Público | — |
| A-04 | `POST /auth/login` | Público | `auth.login_succeeded`, `auth.login_failed` |
| A-05 | `POST /auth/logout` | Sesión | `auth.logged_out` |
| A-06 | `POST /auth/reauthenticate` | Sesión | `auth.reauthenticated`, `auth.login_failed` |
| A-07 | `POST /auth/forgot-password` | Público | `auth.password_reset_requested` |
| A-08 | `POST /auth/reset-password` | Público, con token | `auth.password_reset` |
| A-09 | `POST /auth/demo` | Público, si `DEMO_LOGIN_ENABLED` | `auth.login_succeeded`, sin IP |

### Cuenta

| ID | Método y ruta | Acceso | Evento |
|---|---|---|---|
| U-01 | `GET /me` | Sesión | — |
| U-02 | `PATCH /me` | Sesión | `user.updated` |
| U-03 | `POST /me/password` (actual y nueva) | Sesión | `auth.password_changed` |
| U-04 | `GET /me/sessions` | Sesión | — |
| U-05 | `DELETE /me/sessions/:id` | Sesión, solo propias | `auth.session_revoked` |
| U-06 | `DELETE /me` | Sesión y reauth | `user.deleted` |

### Proyectos y miembros

| ID | Método y ruta | Permiso | Reauth | Evento |
|---|---|---|---|---|
| P-01 | `GET /projects` | Sesión; solo los propios | No | — |
| P-02 | `POST /projects` | Sesión | No | `project.created` |
| P-03 | `GET P` | `project.read` | No | — |
| P-04 | `PATCH P` | `project.update` | No | `project.updated` |
| P-05 | `DELETE P` | `project.delete` | Sí | `project.deleted` |
| P-06 | `POST P/transfer` | `project.transfer` | Sí | `project.transferred` |
| P-07 | `GET P/members` | `member.read` | No | — |
| P-08 | `PATCH P/members/:userId` | `member.manage` | No | `member.role_changed` |
| P-09 | `DELETE P/members/:userId` | `member.manage`, o uno mismo | No | `member.removed` |
| P-10 | `GET P/invitations` | `member.manage` | No | — |
| P-11 | `POST P/invitations` | `member.manage` | No | `member.invited` |
| P-12 | `DELETE P/invitations/:id` | `member.manage` | No | `member.invitation_revoked` |
| P-13 | `POST /invitations/accept` | Sesión con el correo invitado | No | `member.joined` |

Crear un proyecto genera su clave y los tres entornos, con Production protegido. Al aceptar una invitación se vuelve a comprobar que quien invitó conserva permiso para conceder ese rol.

### Entornos

| ID | Método y ruta | Permiso | Reauth | Evento |
|---|---|---|---|---|
| E-01 | `GET P/environments` | `project.read` | No | — |
| E-02 | `POST P/environments` | `environment.manage` | No | `environment.created` |
| E-03 | `PATCH E` (nombre, protección) | `environment.manage` | Al desproteger | `environment.updated` |
| E-04 | `DELETE E` | `environment.manage` | Sí | `environment.deleted` |
| E-05 | `POST E/duplicate` | `variable.reveal` en origen y `variable.write` en destino | Si el origen está protegido | `environment.duplicated` |
| E-06 | `POST P/environments/compare` | `project.read` | No | `environment.compared` |

- **Duplicar (E-05)** copia a un entorno existente, omitiendo o sobrescribiendo conflictos, o crea uno nuevo. Crearlo exige además `environment.manage` y hereda la protección del origen. Copiar de protegido a normal requiere confirmar un aviso.
- **Comparar (E-06)** devuelve por variable `MISSING_LEFT`, `MISSING_RIGHT`, `EQUAL`, `DIFFERENT` o `PRESENT_BOTH`, nunca valores. El último estado se usa cuando falta `variable.reveal` en alguno de los dos lados.

### Variables

| ID | Método y ruta | Permiso | Reauth | Evento |
|---|---|---|---|---|
| V-01 | `GET E/variables` | `variable.read` | No | — |
| V-02 | `POST E/variables` | `variable.write` | No | `variable.created` |
| V-03 | `PATCH E/variables/:v` | `variable.write` | No | `variable.updated` |
| V-04 | `DELETE E/variables/:v` | `variable.write` | No | `variable.deleted` |
| V-05 | `POST E/variables/:v/reveal` | `variable.reveal` | Si está protegido | `variable.revealed` |
| V-06 | `GET E/variables/:v/versions` | `variable.read` | No | — |
| V-07 | `POST E/variables/:v/versions/:n/reveal` | `variable.reveal` | Si está protegido | `variable.version_revealed` |

El listado V-01 incluye el valor solo si la variable no es sensible **y** el entorno no está protegido. En otro caso devuelve `value: null` y `masked: true`. El listado de versiones nunca incluye valores.

### Importación y exportación

| ID | Método y ruta | Permiso | Reauth | Evento |
|---|---|---|---|---|
| I-01 | `POST E/import/preview` | `variable.write` | No | — |
| I-02 | `POST E/import` | `variable.write` | No | `environment.imported` |
| I-03 | `POST E/export` | `variable.reveal` | Si está protegido | `environment.exported` |

1. La vista previa recibe `{ content }` en JSON y devuelve por variable `NEW`, `CHANGED` o `UNCHANGED`, su versión actual y los errores con número de línea. Nunca devuelve valores.
2. La aplicación reenvía el contenido con `strategy` (`skip` u `overwrite`) y `expectedVersions`. El servidor vuelve a analizarlo todo; si algo cambió entre medias, responde `409` sin aplicar nada.
3. Las variables nuevas se marcan como sensibles. Las que no cambian no generan versión.

**Formato `.env` admitido**

| Elemento | Tratamiento |
|---|---|
| Líneas vacías, comentarios `#`, prefijo `export` y BOM inicial | Aceptados e ignorados |
| Valor sin comillas | Se recorta; ` #` inicia un comentario |
| Comillas simples, dobles e invertidas | Aceptadas, también en varias líneas |
| `\n` entre comillas dobles | Salto de línea |
| `${VAR}` | Se conserva literal, con un aviso |
| Nombre no válido, falta `=` o comillas sin cerrar | Error con número de línea |
| Nombre repetido | Error con ambas líneas; bloquea la importación |

Al exportar se elige el primer entrecomillado que conserve el valor exacto: sin comillas para caracteres seguros, después simples, dobles e invertidas. Si ninguno sirve, la exportación falla con `VALUE_NOT_REPRESENTABLE` y nombra la variable. Los retornos de carro (`\r`) entran en ese caso, porque los lectores los normalizan.

### Historial, auditoría y estado

| ID | Método y ruta | Permiso | Contenido |
|---|---|---|---|
| H-01 | `GET P/history` | `history.read` | Cambios de entornos y variables: quién, qué y cuándo |
| H-02 | `GET P/audit` | `audit.read` | Todos los eventos del proyecto, con IP |
| H-03 | `GET /activity` | Sesión; solo los propios | Los 8 últimos cambios de H-01 entre todos los proyectos de los que se es miembro |
| S-01 | `GET /healthz` (sin prefijo) | Público | Solo estado; comprueba la base de datos |
| S-02 | `GET /config` | Público | Si el registro está abierto, si es una demo y si ofrece «Ver demo» |

### Códigos de error

| Código | Uso |
|---|---|
| `400` | Validación o `.env` no válido |
| `401` | Sin sesión, o caducada |
| `403` | `FORBIDDEN`, `REAUTH_REQUIRED`, `ORIGIN_REJECTED`, `EMAIL_NOT_VERIFIED` o `DEMO_READ_ONLY` |
| `404` | No existe, o no eres miembro |
| `409` | `VERSION_CONFLICT`, nombre repetido o cuenta que aún es Owner |
| `413` | Cuerpo demasiado grande |
| `422` | `VALUE_NOT_REPRESENTABLE`, `CONFIRMATION_REQUIRED` o límite del producto alcanzado |
| `429` | Rate limiting, con `Retry-After` |
| `500` | Error interno, o `INTEGRITY_ERROR` sin detalles |

## 12. Arquitectura criptográfica

### 12.1 Qué protege

| Escenario | ¿Protege? |
|---|---|
| Robo de la base de datos o de un backup | **Sí**, si la KEK no se filtra también |
| Alteración o intercambio de textos cifrados en la base de datos | **Sí**: el descifrado falla |
| Lectura de los logs | **Sí**: no contienen valores |
| Un miembro sin permiso | **Sí**, mediante autorización; no mediante cifrado |
| Aplicación comprometida en ejecución | **No** |
| Root en el VPS | **No** |

No es cifrado de extremo a extremo: el servidor puede descifrar. Es lo que permite comparar entornos y exportar.

### 12.2 Cifrado de sobre

```mermaid
flowchart LR
  KEK[KEK: archivo fuera de la base de datos] -->|cifra| DEK[DEK: una por proyecto]
  DEK -->|cifra| V1[Valor v1]
  DEK -->|cifra| V2[Valor v2]
  DEK -->|cifra| V3[Valor v3]
```

- **KEK** (clave maestra): 256 bits. Solo cifra DEK.
- **DEK** (clave de datos): 256 bits aleatorios por proyecto. Se guarda cifrada en `ProjectKey`.

Rotar la KEK obliga a recifrar solo una fila por proyecto, y una DEK filtrada afecta a un único proyecto.

### 12.3 Parámetros

| Parámetro | Valor |
|---|---|
| Algoritmo | AES-256-GCM mediante `node:crypto` (OpenSSL) |
| Nonce | 96 bits de `randomBytes`, nuevo en cada cifrado |
| Tag | 128 bits. Se exige esa longitud al descifrar con `authTagLength: 16` |
| Aleatoriedad | Generador criptográfico del sistema |

**Nonces.** Repetir nonce y clave en GCM rompe la confidencialidad y la autenticidad. Con nonces aleatorios, NIST SP 800-38D limita cada clave a 2³² cifrados. Un proyecto con los límites de la sección 3 queda muy por debajo, y rotar la DEK reinicia el margen. El código nunca acepta un nonce como parámetro: lo genera la función de cifrado.

### 12.4 Datos autenticados (AAD)

El contexto se autentica sin cifrarse. Es un array JSON con orden fijo, lo que evita ambigüedades al concatenar:

```text
Valor: ["zenv","v1","value",projectId,environmentId,variableId,name,version,keyVersion]
DEK:   ["zenv","v1","dek",projectId,keyVersion,kekId]
```

Si alguien con acceso a la base de datos copia el valor de Production a una variable de Development, el contexto no coincide y el descifrado falla. Por eso duplicar un entorno descifra y vuelve a cifrar.

El campo `isSensitive` y la protección del entorno no están en el AAD, porque cambian sin tocar el valor. Se protegen con permisos de base de datos y auditoría.

### 12.5 Cifrar

1. Autorizar la acción.
2. Bloquear la fila del proyecto con `FOR SHARE` y leer la DEK activa cifrada. El bloqueo impide que una rotación retire la clave a mitad de la escritura.
3. Descifrar la DEK con la KEK indicada en `kekId`.
4. Construir el AAD con la versión `expectedVersion + 1`.
5. Generar el nonce, cifrar y obtener el tag.
6. Guardar `ciphertext`, `nonce`, `tag` y `keyVersion`, junto con el evento de auditoría.
7. Sobrescribir con ceros el buffer de la DEK.

### 12.6 Descifrar

1. Autorizar y, si procede, exigir contraseña reciente.
2. Leer la versión y su DEK cifrada en una sola consulta, para no cruzarse con una rotación.
3. Descifrar la DEK, reconstruir el AAD desde las columnas y descifrar el valor.
4. Si el tag no valida: no se devuelve nada, se registra `integrity.failed` y se responde `INTEGRITY_ERROR`.
5. Registrar la revelación. **Si el registro falla, el valor no se entrega.**
6. Responder con `Cache-Control: no-store`.

La DEK en claro no se guarda en caché: descifrarla cuesta microsegundos y así permanece menos tiempo en memoria.

### 12.7 Interfaz del módulo

```ts
type ValueContext = {
  projectId: string; environmentId: string; variableId: string;
  name: string; version: number;
};
type Encrypted = { ciphertext: Buffer; nonce: Buffer; tag: Buffer; keyVersion: number };

createProjectKey(tx, projectId): Promise<void>;
encryptValue(tx, ctx: ValueContext, plaintext: string): Promise<Encrypted>;
decryptValue(tx, ctx: ValueContext, data: Encrypted): Promise<string>;
```

Hacia dentro, `keyring.ts` ofrece `wrapKey` y `unwrapKey`. Son el único punto que habría que cambiar para usar un KMS. No se crea una abstracción de proveedores hasta que haya un segundo.

## 13. Gestión de claves

### 13.1 Inventario

| Clave | Dónde está | Rotación |
|---|---|---|
| KEK | Archivo `zenv_keyring` en el VPS y copia externa | Anual o tras un incidente |
| DEK | Tabla `ProjectKey`, cifrada | Anual, tras un incidente o al salir un Admin de un proyecto delicado |
| Clave de firma JWT | Archivo `zenv_jwt_key` | Anual o tras un incidente. Cierra todas las sesiones |
| Clave de backups (`age`) | La pública, en el VPS; la privada, fuera | Anual |

La KEK y la clave JWT son independientes y aleatorias. Ninguna se deriva de una contraseña.

### 13.2 Formato y custodia en producción

```json
{ "active": "k2", "keys": { "k1": "<base64 de 32 bytes>", "k2": "<base64 de 32 bytes>" } }
```

- Se genera en el servidor con `zenv keys generate`, que escribe el archivo y no muestra la clave.
- Vive en `/etc/zenv/secrets/`, fuera del repositorio, propiedad del UID 10001 del contenedor y con modo `0400`. Se monta en `/run/secrets/`. Compose monta estos archivos con los permisos del anfitrión, así que hay que fijarlos allí.
- No se pasa como variable de entorno, porque aparecería en `docker inspect` y la heredarían los procesos hijos.
- Copia de seguridad en un gestor de contraseñas o soporte sin conexión, **nunca junto a los backups**.
- Al arrancar se comprueban permisos, longitud y que existan todas las KEK que usan las DEK. Si algo falla, la aplicación no arranca.
- En desarrollo, un script crea claves propias en `.secrets/`, ignorado por Git.

### 13.3 Rotar la KEK

1. Añadir `k2` al archivo como activa, manteniendo `k1`. Hacer la copia externa de `k2`.
2. Reiniciar la aplicación: lee con ambas y cifra con `k2`.
3. `zenv keys rewrap-kek`: recifra cada DEK con `k2`, una por transacción. Se puede repetir sin efectos adicionales.
4. `zenv keys verify`: descifra todos los datos sin mostrarlos y confirma que nada usa `k1`.
5. Quitar `k1` del servidor y reiniciar.
6. **Conservar `k1` sin conexión hasta que caduque el último backup que dependa de ella.** Sin ella, esos backups no se pueden leer.

### 13.4 Rotar una DEK

1. `zenv keys rotate-dek <id>` o `--all`. Los lotes se toman con `SKIP LOCKED`: dos rotaciones a la vez se reparten el trabajo sin repetirlo.
2. Con el proyecto bloqueado (`FOR UPDATE`), se crea la nueva DEK como `ACTIVE` y la anterior pasa a `RETIRING`. Desde entonces se escribe con la nueva y se lee con ambas.
3. Se recifran las versiones en lotes de 100, historial incluido, cada lote en su transacción. El AAD cambia porque incluye `keyVersion`.
4. Con el proyecto bloqueado de nuevo, si ninguna versión usa la antigua, se borra.

Si se interrumpe, al repetir el comando continúa por las versiones pendientes. Ambas rotaciones registran inicio y final en la auditoría.

La rotación solo existe en la CLI del servidor. Exponerla por HTTP daría a una sesión robada una operación sobre todos los datos.

### 13.5 Respuesta a incidentes

| Incidente | Respuesta |
|---|---|
| Se filtra solo la base de datos | Los valores siguen cifrados. Quedan expuestos nombres, descripciones, correos y hashes. Rotar DEK y JWT; forzar cambio de contraseñas |
| Se filtra solo la KEK | Rotar KEK y DEK de inmediato |
| Se filtran ambas | **Rotar los secretos en su origen** (Stripe, base de datos, etc.). Recifrar no protege lo ya copiado |
| Se filtra la clave JWT | Sustituirla. Falsificar una sesión exige además un `sid` vigente |
| Se pierde la KEK y su copia | Los valores son irrecuperables. Hay que introducirlos de nuevo |

## 14. Estrategia de permisos

### 14.1 Matriz

Cada miembro tiene un rol por proyecto. La protección del entorno restringe el acceso a los valores.

| Permiso | Viewer | Developer | Admin | Owner |
|---|---|---|---|---|
| `project.read`, `member.read`, `history.read` | Sí | Sí | Sí | Sí |
| `variable.read` (metadatos; valores no sensibles en entorno normal) | Sí | Sí | Sí | Sí |
| `variable.reveal`, entorno normal | No | Sí | Sí | Sí |
| `variable.write`, entorno normal | No | Sí | Sí | Sí |
| `variable.reveal`, entorno protegido | No | No | Sí | Sí |
| `variable.write`, entorno protegido | No | No | Sí | Sí |
| `project.update`, `environment.manage`, `audit.read` | No | No | Sí | Sí |
| `member.manage` sobre Developer y Viewer | No | No | Sí | Sí |
| `member.manage` sobre Admin | No | No | No | Sí |
| `project.transfer`, `project.delete` | No | No | No | Sí |

- Importar requiere `variable.write`; exportar, `variable.reveal`.
- Nadie puede cambiar su propio rol ni conceder uno que no pueda gestionar.
- El Owner no puede salir ni ser expulsado: antes transfiere el proyecto a un miembro y pasa a Admin.

### 14.2 Aplicación

- La matriz es un objeto tipado en `packages/shared`. `authorize(tx, userId, projectId, action, environmentId?)` es la única función que la evalúa.
- El rol se lee de la base de datos en cada petición. Quitar un permiso tiene efecto inmediato.
- En las escrituras, la comprobación ocurre dentro de la misma transacción.

### 14.3 Protección contra IDOR

1. Todas las rutas parten del proyecto, y toda consulta filtra por `projectId` y por el entorno de la URL, nunca solo por el identificador final.
2. `authorize()` comprueba la pertenencia antes de cargar el recurso.
3. Quien no es miembro recibe el mismo `404` que si el proyecto no existiera.
4. Las claves foráneas compuestas impiden relaciones entre proyectos distintos.
5. Una prueba recorre todas las rutas con un usuario ajeno (T-ACC-01). Los UUID dificultan adivinar, pero no se consideran un control de acceso.

### 14.4 Fugas indirectas

| Vía | Control |
|---|---|
| Comparar Development con Production para adivinar valores | `EQUAL` y `DIFFERENT` exigen `variable.reveal` en ambos entornos |
| Desmarcar «sensible» para ver un valor | Exige `variable.write`, que va siempre con `variable.reveal`. Se audita |
| Duplicar Production en un entorno normal | Exige acceso a ambos, contraseña reciente y confirmar el aviso. Las copias quedan como sensibles |
| Desproteger un entorno | Solo Admin y Owner, con contraseña reciente. Se audita |
| Vista previa de importación (`UNCHANGED`) | Exige `variable.write` en ese entorno |
| Errores y logs | Sin contenido del usuario |

## 15. Sistema de auditoría

**Dos vistas de los mismos eventos:** el *historial* muestra a todos los miembros los cambios de entornos y variables; la *auditoría* muestra a Admin y Owner todos los eventos, con IP.

### Qué se registra

| Grupo | Eventos |
|---|---|
| Autenticación | Los `auth.*` de la sección 11 |
| Cuenta | `user.updated`, `user.deleted` |
| Proyecto y miembros | `project.*`, `member.*` |
| Entornos | `environment.created`, `.updated`, `.deleted`, `.duplicated`, `.compared`, `.imported`, `.exported` |
| Variables | `variable.created`, `.updated`, `.deleted`, `.revealed`, `.version_revealed` |
| Seguridad | `access.denied`, `integrity.failed`, `keys.rotation_started`, `keys.rotation_completed` |

Cada evento guarda fecha, actor, acción, resultado, proyecto, entorno, recurso, IP e identificador de petición. `metadata` tiene un esquema Zod estricto por acción, por ejemplo:

```json
{ "name": "DATABASE_URL", "fromVersion": 2, "toVersion": 3, "changed": ["value"] }
```

### Garantías

- **Sin valores.** Tampoco hashes ni longitudes, que servirían para adivinar valores cortos.
- **Atómica.** El evento se inserta en la misma transacción que el cambio: no hay cambio sin evento.
- **Fallo cerrado.** Si no se puede registrar una revelación, exportación o duplicado, no se ejecuta.
- **Solo inserción.** El rol de la aplicación no puede modificar ni borrar eventos.
- Los eventos de denegación e integridad se escriben en una transacción aparte, porque la original se revierte.
- Un login fallido no guarda el correo introducido: a veces contiene una contraseña escrita en el campo equivocado.

**Límites.** Un administrador de PostgreSQL puede alterar los eventos. Copiar un valor ya revelado no es detectable. Enviar los eventos a un sistema externo reduciría lo primero y queda para después de la v1.

La auditoría se conserva 365 días. La IP es un dato personal: se muestra solo a Admin y Owner y se purga con el evento.

## 16. Testing

### 16.1 Estrategia

| Nivel | Herramienta | Alcance |
|---|---|---|
| Unitario | Vitest | Cifrado, analizador `.env`, matriz de permisos |
| Integración | Vitest y `fetch` contra la API con PostgreSQL real en Docker | Endpoints, transacciones, restricciones, rotación |
| Extremo a extremo | Playwright | Flujos completos en tres navegadores |

No se simulan la base de datos ni el cifrado: los fallos importantes están precisamente ahí. El correo se captura con Mailpit. Las pruebas de integración usan una base de datos aparte (`zenv_test`) y los roles reales de PostgreSQL, para detectar permisos mal configurados. Antes de empezar comprueban que las migraciones y `schema.prisma` coinciden.

### 16.2 Casos

| ID | Área | Caso |
|---|---|---|
| T-AUT-01 | Autenticación | El registro responde igual con un correo nuevo que con uno existente |
| T-AUT-02 | Autenticación | Verificar exige token vigente, sin usar, y la contraseña correcta |
| T-AUT-03 | Autenticación | Login correcto crea una sesión nueva y una cookie con todos sus atributos |
| T-AUT-04 | Autenticación | Login fallido, JWT alterado, caducado, con otro algoritmo o sesión inactiva: `401`; exceso de intentos: `429` |
| T-AUT-05 | Autenticación | Tras cerrar sesión, la misma cookie recibe `401` |
| T-AUT-06 | Autenticación | La recuperación es de un solo uso, caduca y cierra todas las sesiones |
| T-AUT-07 | Autenticación | Cambiar contraseña, revocar sesiones y dar de baja; un Owner no puede darse de baja |
| T-PRJ-01 | Proyectos | Crear genera clave y tres entornos; eliminar borra todo menos la auditoría |
| T-PRJ-02 | Proyectos | Invitar, aceptar con el correo correcto, rechazar con otro, caducidad y transferencia |
| T-ENT-01 | Entornos | CRUD, nombres repetidos y desproteger con contraseña reciente |
| T-ENT-02 | Entornos | Duplicar recifra: los textos cifrados difieren y ambos se leen |
| T-ENT-03 | Entornos | Los cinco estados del comparador; un Developer solo ve presencia frente a Production |
| T-PER-01 | Permisos | Tabla completa: rol × acción × entorno normal o protegido |
| T-PER-02 | Permisos | Toda ruta registrada declara su permiso o consta como pública |
| T-VAR-01 | CRUD de variables | Crear, nombre no válido, repetido y límite de 500 |
| T-VAR-02 | CRUD de variables | Editar crea una versión; dos ediciones simultáneas: una gana, la otra recibe `409` |
| T-VAR-03 | CRUD de variables | Eliminar oculta la variable y permite reutilizar el nombre |
| T-VAR-04 | CRUD de variables | Marcar y desmarcar como sensible cambia lo que devuelve el listado |
| T-VAR-05 | CRUD de variables | Los sensibles no aparecen en el listado ni en el DOM hasta revelarlos; se ocultan a los 30 s |
| T-VAR-06 | CRUD de variables | La búsqueda encuentra por nombre y descripción, no por valor |
| T-IMP-01 | Importación | Todos los elementos del formato admitido, incluidos BOM y CRLF |
| T-IMP-02 | Importación | Duplicados y errores indican la línea y no contienen valores |
| T-IMP-03 | Importación | Un fallo a mitad no deja cambios; un cambio tras la vista previa da `409` |
| T-IMP-04 | Importación | Omitir, sobrescribir y límites de tamaño y cantidad |
| T-EXP-01 | Exportación | Exportar e importar conserva el valor exacto, también leído con `util.parseEnv` |
| T-EXP-02 | Exportación | Un valor no representable falla indicando la variable; en protegido exige contraseña reciente |
| T-CIF-01 | Cifrado | Cifrar dos veces lo mismo da nonce y texto cifrado distintos |
| T-CIF-02 | Cifrado | Vector de prueba conocido de AES-256-GCM |
| T-CIF-03 | Descifrado | Ida y vuelta con vacío, Unicode, varias líneas y 32 KiB |
| T-CIF-04 | Descifrado | Una KEK incorrecta falla sin revelar información |
| T-CIF-05 | Cifrado | Un valor marcador no aparece en el volcado de la base de datos ni en los logs |
| T-CIF-06 | Cifrado | No arranca con claves ausentes, cortas o con permisos abiertos |
| T-INT-01 | Integridad | Alterar un bit de texto cifrado, nonce o tag, o acortar el tag, falla |
| T-INT-02 | Integridad | Mover un valor a otro proyecto, entorno, variable, nombre o versión falla y queda auditado |
| T-ROT-01 | Rotación de claves | Rotar la KEK conserva los valores y elimina el uso de la antigua |
| T-ROT-02 | Rotación de claves | Rotar la DEK recifra también el historial y borra la anterior |
| T-ROT-03 | Rotación de claves | Interrumpir y reanudar termina bien |
| T-ROT-04 | Rotación de claves | Escribir y leer durante la rotación no pierde datos |
| T-AUD-01 | Auditoría | Cada endpoint que modifica produce su evento, con actor y fecha |
| T-AUD-02 | Auditoría | Revelar una versión anterior exige permiso y queda registrado |
| T-AUD-03 | Auditoría | El rol de la aplicación no puede modificar ni borrar eventos; solo Admin y Owner los consultan |
| T-AUD-04 | Auditoría | Si falla la inserción del evento, no se devuelve el valor ni se aplica el cambio |
| T-ACC-01 | Acceso no autorizado | Usuario ajeno en todas las rutas de proyecto: `404` |
| T-ACC-02 | Acceso no autorizado | Combinar el proyecto propio con entornos o variables ajenos: `404` |
| T-ACC-03 | Acceso no autorizado | Petición sin `Origin` válido o sin JSON: rechazada |
| T-ACC-04 | Acceso no autorizado | Un miembro expulsado pierde el acceso en la siguiente petición |

### 16.3 Flujos de Playwright

1. Registro, verificación, primer proyecto, variable, revelar y cerrar sesión.
2. Invitar a un Developer y comprobar que no accede a los valores de Production.
3. Importar con errores, corregir, aplicar, comparar y exportar.
4. Editar, consultar el historial y revelar una versión anterior.
5. Reautenticación en Production y uso completo con teclado.

### 16.4 Integración continua

Cada cambio ejecuta tipos, lint, unitarias, integración, extremo a extremo, `pnpm audit` y búsqueda de secretos en el repositorio. Se exige cobertura de todas las ramas en `crypto` y `authorize`; en el resto, la referencia es la tabla anterior y no un porcentaje.

## 17. Despliegue

### 17.1 Servicios

| Servicio | Imagen | Red | Notas |
|---|---|---|---|
| `caddy` | Caddy 2 | Pública y `web` | Único con puertos publicados: 80 y 443 |
| `app` | Imagen de Zenv | `web` y `db` | Sin root, sistema de archivos de solo lectura, sin capacidades |
| `migrate` | Imagen propia, con la CLI de Prisma | `db` | Se ejecuta y termina antes de `app`, con `zenv_migrator` |
| `postgres` | PostgreSQL 18 | `db`, interna | Sin puerto publicado; volumen persistente |

La imagen se construye en varias etapas, fija la imagen base por digest y no contiene secretos. Caddy sobrescribe `X-Forwarded-For`, y Express confía en un solo proxy.

### 17.2 Preparar el VPS

1. Cortafuegos con 22, 80 y 443. SSH solo con clave y sin acceso de root.
2. Actualizaciones de seguridad automáticas y disco cifrado si el proveedor lo permite.
3. Crear `/etc/zenv/secrets/` y generar las claves.
4. Hacer la copia externa de la KEK **antes** de introducir datos.
5. Comprobar que el usuario de despliegue es de confianza: pertenecer al grupo `docker` equivale a ser root.

### 17.3 Publicar una versión

1. CI en verde; construir la imagen con la etiqueta del commit.
2. Hacer un backup.
3. Actualizar con `deploy/zenv.sh up -d`, que ejecuta antes `migrate`, y comprobar `/healthz`.
4. Si falla, volver a la etiqueta anterior. Para permitirlo, las migraciones son compatibles con la versión previa: primero se añade, y se elimina en una versión posterior.

Hay unos segundos de interrupción por despliegue, aceptables con una sola instancia.

### 17.4 Backups y mantenimiento

- Diario: `pg_dump` cifrado con `age` y enviado fuera del VPS. Se conservan 30 días.
- La KEK no se incluye. Un backup sin ella no revela valores.
- Simulacro de restauración antes de publicar y cada trimestre: restaurar en una máquina limpia y ejecutar `zenv keys verify`.
- Diario: `zenv maintenance` purga sesiones, tokens, variables eliminadas y auditoría caducadas.
- Aviso si falla un backup, `/healthz` o aparece `integrity.failed`. Para la v1 basta un monitor externo y correo.

### 17.5 Desarrollo local

`compose.dev.yml` levanta PostgreSQL y Mailpit. Vite redirige `/api` a Express. Chrome y Firefox aceptan cookies `Secure` en `http://localhost`; Safari no lo hace, así que las pruebas de navegador usan HTTPS local.

## 18. Variables de entorno

Los secretos se pasan como **ruta a un archivo**, nunca como valor.

| Variable | Obligatoria | Ejemplo | Descripción |
|---|---|---|---|
| `NODE_ENV` | Sí | `production` | Modo de ejecución |
| `PORT` | No | `3000` | Puerto interno |
| `APP_ORIGIN` | Sí | `https://zenv.example.com` | Origen público: enlaces y comprobación de `Origin` |
| `DATABASE_URL_FILE` | Sí | `/run/secrets/database_url` | Conexión, distinta para cada rol |
| `KEYRING_FILE` | Sí | `/run/secrets/zenv_keyring` | Claves maestras |
| `JWT_KEY_FILE` | Sí | `/run/secrets/zenv_jwt_key` | Clave de firma, 32 bytes en base64 |
| `RESEND_API_KEY_FILE` | No | `/run/secrets/resend_api_key` | Envía por la API de Resend en lugar de SMTP |
| `SMTP_HOST` | Si no hay Resend | `smtp.example.com` | Servidor de correo |
| `SMTP_PORT` | No | `587` | Puerto SMTP |
| `SMTP_USER` | No | `zenv` | Usuario SMTP |
| `SMTP_PASSWORD_FILE` | No | `/run/secrets/smtp_password` | Contraseña SMTP |
| `MAIL_FROM` | Sí | `Zenv <no-reply@example.com>` | Remitente |
| `REGISTRATION_ENABLED` | No | `false` | Registro abierto. Por defecto, `false` |
| `DEMO_MODE` | No | `false` | Muestra el aviso de no usar secretos reales |
| `DEMO_LOGIN_ENABLED` | No | `false` | Muestra «Ver demo» y permite entrar en la demo. Antes hay que ejecutar `zenv demo seed` |
| `TRUST_PROXY` | No | `1` | Número de proxies de confianza, o sus redes separadas por comas |
| `PEER_IP_HEADER` | No | `x-real-ip` | Cabecera con la IP de la conexión, si la plataforma no la añade a `X-Forwarded-For` |
| `LOG_LEVEL` | No | `info` | Nivel de log |

`config.ts` lo valida todo al arrancar y termina con un error claro que no muestra valores. `.env.example` se versiona; `.env` y `.secrets/` se ignoran.

Con el registro desactivado, el primer usuario se crea con `zenv users create`, que envía el enlace para fijar la contraseña. Los demás se añaden con el mismo comando y después se les invita a proyectos.

## 19. Riesgos técnicos

| ID | Riesgo | Impacto | Mitigación | Qué queda |
|---|---|---|---|---|
| R-01 | Root en el VPS o proceso comprometido | Crítico | Contenedor restringido, superficie mínima, actualizaciones | Puede leer la KEK y descifrar todo. Un KMS externo limitaría y registraría el uso, sin eliminarlo |
| R-02 | Pérdida de la KEK | Crítico | Copia externa, comprobada en cada simulacro | Si se pierden ambas, los datos son irrecuperables |
| R-03 | Un usuario autorizado copia secretos | Alto | Mínimo privilegio, auditoría | No se puede impedir. Al salir alguien, hay que rotar los secretos en su origen |
| R-04 | Vulnerabilidad en una dependencia | Alto | Pocas dependencias, versiones exactas, `pnpm audit` | Ataques aún desconocidos |
| R-05 | XSS en la aplicación | Alto | CSP, escapado de React, contraseña reciente en Production | Un script podría actuar durante la sesión |
| R-06 | Robo de contraseña, sin MFA | Alto | Contraseñas largas, rate limiting, revocación | La reautenticación usa la misma contraseña: no protege aquí. MFA en la v1.1 |
| R-07 | Compromiso del correo del usuario | Alto | Tokens cortos y de un solo uso | Permite recuperar la cuenta |
| R-08 | Secretos en la memoria de Node | Medio | Borrar buffers de claves, sin caché, volcados de memoria desactivados | Las cadenas de JavaScript no se pueden borrar de forma fiable |
| R-09 | Metadatos en claro | Medio | Separación, permisos, aviso junto a la descripción | Nombres, descripciones, correos y longitud aproximada de cada valor son visibles en la base de datos |
| R-10 | Escritura maliciosa en la base de datos | Medio | AAD, roles, red interna | Se podría reactivar una versión antigua auténtica, cambiar roles o alterar la auditoría |
| R-11 | Datos eliminados presentes en backups | Medio | Retención de 30 días | Se conservan hasta que caducan |
| R-12 | Una sola instancia | Medio | Backups y procedimiento de restauración | Habrá interrupciones |
| R-13 | Versiones muy recientes del stack | Medio | Compatibilidad probada en la fase 2, versiones exactas | Ver la sección 20.2 |
| R-14 | Secretos reales en la demo | Medio | Avisos, despliegue separado | Depende de las personas |
| R-15 | El `.env` exportado queda en el equipo | Alto | Aviso, permiso y auditoría | Fuera del control de Zenv |

## 20. Alternativas tecnológicas

### 20.1 Comparación

| Área | Elegido | Alternativas | Por qué no ahora |
|---|---|---|---|
| Arquitectura | Monolito modular | Microservicios | Más red, despliegues y claves que proteger, sin ganancia a esta escala |
| Aplicación | React con Vite y Express | Next.js | El stack pedido separa ambos; no se necesita renderizado en servidor |
| Custodia de la KEK | Archivo en el VPS | KMS en la nube, Vault u OpenBao | El KMS es más seguro, pero añade proveedor. Vault en el mismo VPS comparte el riesgo de root |
| Cifrado | AES-256-GCM en la aplicación | `pgcrypto`, solo cifrado de disco | `pgcrypto` lleva claves y valores en claro a PostgreSQL. El disco cifrado no protege los volcados |
| Extremo a extremo | Cifrado en servidor | Cifrado en el navegador | Complica compartir, recuperar contraseñas y comparar; el servidor seguiría sirviendo el código |
| Sesión | JWT con sesión en base de datos | JWT sin estado con refresh; sesión opaca | El primero no revoca al instante. La opaca sería más simple, pero se pidió JWT |
| Contraseñas | `scrypt` nativo | Argon2id | Argon2id es la primera recomendación de OWASP, pero exige un binario adicional. `scrypt` es su alternativa aceptada |
| Rate limiting | Memoria | Redis | Una instancia no lo necesita |
| Permisos | Rol y entornos protegidos | Rol por entorno | Más interfaz, consultas y pruebas para equipos pequeños |

### 20.2 Dependencias

**Añadidas al stack pedido**

| Paquete | Motivo |
|---|---|
| `@prisma/adapter-pg` | Adaptador de Prisma para PostgreSQL |
| `jose` | Firmar y verificar JWT; no se implementa a mano |
| `cookie` | Leer cookies; Express ya depende de él |
| `helmet` | Cabeceras de seguridad |
| `express-rate-limit` | Contadores probados |
| `pino` | Logs estructurados con campos ocultables |
| `oxlint` | Lint compatible con TypeScript 7 |
| `nodemailer` | Envío SMTP |
| `react-router` | Rutas de la SPA |
| `@tanstack/react-query` | Estado del servidor en la web |

**Descartadas:** `argon2` (binario nativo), `dotenv` (Node lee `.env`), `supertest` (basta `fetch`), `multer` (la importación viaja en JSON), librerías de componentes (`<dialog>` y HTML cubren lo necesario) y Redis.

**Versiones.** Consultadas en npm el 2026-12-23:

| Tecnología | Versión prevista | Observación |
|---|---|---|
| Node.js | 26 LTS | pnpm descarga la versión exacta fijada en `package.json`. Ejecuta TypeScript directamente, sin compilar la API |
| Prisma | Rama 7 | `latest` apunta a `8.0.0-rc.46`: hay que fijar la versión para no instalar una candidata |
| TypeScript | 7.1 | `typescript-eslint` aún no lo admite; el lint usa `oxlint` |
| React, Vite, Tailwind CSS | 19.3, 8.4 y 4.3 | |
| Express, Zod | 5.3 y 4.6 | |
| Vitest, Playwright | 5.1 y 1.66 | |

Compatibilidad comprobada en la fase 2 con tipos, lint, integración contra PostgreSQL 18, compilación y Playwright. Las dependencias que se añaden en fases posteriores se comprobarán entonces.

La CLI de Prisma 7.10.1 arrastra versiones de `mysql2` y `effect` con avisos de severidad alta. Se fuerzan las corregidas en `pnpm-workspace.yaml` hasta que Prisma las actualice.

## 21. Justificación de decisiones

| ID | Decisión | Fundamento | Coste aceptado |
|---|---|---|---|
| D-01 | Cifrar todos los valores, no solo los sensibles | Un error al marcar no deja un secreto en claro | Descifrar en cada listado |
| D-02 | Una DEK por proyecto | Limita el daño y abarata rotar la KEK | Una tabla más |
| D-03 | AAD con identidad, nombre y versión | Impide mover valores cifrados entre filas | El nombre es inmutable |
| D-04 | KEK en archivo, no en variable de entorno | Menos exposición en procesos e inspección de Docker | Gestionar permisos del archivo |
| D-05 | Rotación solo por CLI | Una sesión robada no puede lanzarla | Exige acceso al servidor |
| D-06 | Sesión en base de datos junto al JWT | Revocación inmediata | Una consulta por petición |
| D-07 | Entornos protegidos | Resuelve «todos ven producción» con una sola opción | Menos detalle que un rol por entorno |
| D-08 | Un solo Owner | Responsabilidad clara y sin proyectos huérfanos | Hay que transferir antes de irse |
| D-09 | `404` para quien no es miembro | No confirma que el proyecto exista | Soporte algo menos claro |
| D-10 | Comparador limitado sin permiso de lectura | «Igual» permite adivinar valores | Menos información para Developers |
| D-11 | Versiones cifradas como historial | Una sola copia de cada valor y las mismas reglas | Rotar la DEK recorre el historial |
| D-12 | Auditoría en la misma transacción | No hay cambios sin registro | Si falla la auditoría, falla la operación |
| D-13 | Analizador `.env` propio | `util.parseEnv` no informa de líneas erróneas ni duplicados | Código que mantener; se contrasta con `util.parseEnv` |
| D-14 | Importar en dos pasos y todo o nada | Evita entornos a medio configurar | Se analiza dos veces |
| D-15 | Verificar el correo pide la contraseña | Evita activar cuentas creadas con un correo ajeno | Un campo más |
| D-16 | Búsqueda en el navegador | 500 variables caben en memoria | No busca en todos los proyectos |
| D-17 | Mismo origen para web y API | Sin CORS y con cookies estrictas | Se despliegan juntas |
| D-18 | Cifrado antes que variables en el roadmap | Ninguna versión llega a guardar valores en claro | Cambia el orden propuesto |

## 22. Roadmap

Las fases son secuenciales. Se pidió el orden 7 (variables) y 8 (cifrado); **aquí se invierten** por D-18. Las pruebas se escriben en cada fase; la 11 completa lo transversal.

| Fase | Entregable | Se da por terminada cuando |
|---|---|---|
| 1. Análisis | Este documento | Está aprobado |
| 2. Arquitectura | Workspace, CI, configuración, Docker de desarrollo, cabeceras, errores y logs | `/healthz` responde, CI pasa y las versiones de 20.2 están confirmadas |
| 3. Modelo de datos | Esquema, migraciones, roles y restricciones | Las restricciones y permisos de cada rol se prueban en PostgreSQL |
| 4. Autenticación | Módulos `auth` y `users`, base de `audit`, correo y sus pantallas | T-AUT pasa, salvo la baja de un Owner, que se completa en la fase 5 |
| 5. Proyectos | Proyectos, miembros, invitaciones, `authorize` y dashboard | T-PRJ, T-PER y T-ACC pasan para lo existente; la clave del proyecto de T-PRJ-01 se completa en la fase 7 |
| 6. Entornos | CRUD, protección y selectores | T-ENT-01 pasa |
| 7. Sistema de cifrado | `crypto`, claves, CLI de rotación y verificación | T-CIF, T-INT y T-ROT-01 a 03 pasan sobre datos de prueba |
| 8. Gestión de variables | CRUD, revelar, versiones, tabla, detalle, duplicado y comparador | T-VAR, T-ENT-02, T-ENT-03 y T-ROT-04 pasan |
| 9. Importación y exportación | `transfer` y sus pantallas | T-IMP y T-EXP pasan |
| 10. Auditoría | Vistas de historial y auditoría, retención | T-AUD pasa y todos los endpoints están cubiertos |
| 11. Testing | Extremo a extremo, accesibilidad, rendimiento y revisión de seguridad | Los flujos de 16.3 pasan en tres navegadores, sin hallazgos altos abiertos |
| 12. Despliegue | VPS, TLS, backups, avisos y `RUNBOOK.md` | Se restauró un backup en una máquina limpia y se rotaron KEK y DEK |

En la fase 5, `projects` crea los proyectos sin clave porque `crypto` aún no existe. La fase 7 añade la creación de la clave y una migración que la exige; hasta entonces no hay ningún valor que cifrar.

No se introducen secretos reales hasta terminar la fase 12. Después, por orden: MFA, tokens de API de solo lectura, KMS externo y envío externo de la auditoría.

## 23. Criterios de aceptación

Marcados los comprobados con pruebas automáticas o en el simulacro local del 2026-12-23: copia cifrada, restauración en una instalación vacía (14 s con 361 valores) y rotación de KEK y DEK. Los pendientes necesitan GitHub, el VPS o a otra persona.

### Producto
- [x] Los requisitos RF-01 a RF-21 funcionan en la interfaz y sus pruebas pasan.
- [ ] Un usuario nuevo crea un proyecto, importa un `.env`, compara dos entornos y exporta sin ayuda.
- [x] Los secretos aparecen ocultos por defecto en todas las vistas.
- [x] Los flujos principales se completan solo con teclado.

### Seguridad
- [x] Un valor marcador no aparece en el volcado de la base de datos, los logs, la auditoría ni las URL.
- [x] Alterar o mover cualquier dato cifrado provoca un error y nunca un valor incorrecto.
- [x] Ninguna clave está en el repositorio, su historial, la imagen ni la base de datos.
- [x] La aplicación no arranca con claves no válidas.
- [x] Un usuario ajeno recibe `404` en todas las rutas de proyecto.
- [x] Un Developer no obtiene valores de Production por ninguna vía de la sección 14.4.
- [x] Cerrar sesión, expulsar a un miembro o cambiar su rol tiene efecto en la siguiente petición.
- [x] Toda revelación y exportación queda auditada; si el registro falla, no se entrega el valor.

### Operación
- [x] Rotar la KEK y la DEK conserva todos los valores, también tras una interrupción.
- [x] Un backup se restaura en una máquina limpia en menos de 4 horas.
- [ ] La copia externa de la KEK existe y se ha probado.
- [x] PostgreSQL no es accesible desde Internet y la aplicación no se ejecuta como root.
- [x] `RUNBOOK.md` cubre rotación, restauración e incidentes.

### Calidad
- [ ] CI está en verde, sin vulnerabilidades altas conocidas en dependencias.
- [x] Las 11 áreas de prueba pedidas tienen casos en la sección 16.2 y todos pasan.
- [x] El tiempo de listado de RNF-05 se ha medido y documentado.
