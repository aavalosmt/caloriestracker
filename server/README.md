# API de Calorias Tracker

API JSON (Express + PostgreSQL) que expone los datos de Calorias Tracker para la app de escritorio y, más adelante, la app de iOS. Reutiliza las entidades y casos de uso de `../src/core` y `../src/use_cases`, así que las reglas de cálculo son las mismas que en el escritorio.

## Estructura

```
server/
  src/
    index.js              arranque del servidor
    app.js                Express + middlewares
    config.js             variables de entorno
    context.js            repositorios y casos de uso por usuario
    auth/                 contraseñas (scrypt) y JWT (HS256)
    db/                   pool, migrador y migrations/*.sql
    http/                 rutas /api/v1, validación, serializadores, errores
    repositories/         PgLogRepository, PgCatalogRepository, PgUserRepository
  scripts/
    create-user.js        crea tu cuenta
    import-sqlite.js      copia tu SQLite de escritorio a PostgreSQL
  Dockerfile              se construye desde la raíz del repo
```

## Variables de entorno

| Variable | Ejemplo | Para qué |
| --- | --- | --- |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` en Railway | Conexión a PostgreSQL |
| `JWT_SECRET` | 48+ caracteres aleatorios | Firma de los tokens |
| `JWT_TTL_DAYS` | `30` | Duración de la sesión |
| `ALLOW_REGISTRATION` | `false` | `true` para permitir el registro (web `/registro` y `POST /auth/register`) |
| `REGISTRATION_CODE` | vacío | Opcional: código de invitación que pide el registro |
| `GEMINI_API_KEY` | clave de Google AI Studio | Opcional; habilita `/days/:date/entries/from-text` (sin ella responde 503) |
| `GEMINI_MODEL` | `gemini-3.5-flash` | Opcional; modelo de Gemini a usar |
| `PORT` | la pone Railway | Puerto HTTP |

Generar un secreto: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`

## Desplegar en Railway

1. Sube el proyecto a un repo de GitHub (el `.gitignore` de la raíz ya excluye `node_modules`, los `.sqlite` y los respaldos).
2. En Railway crea un **proyecto nuevo** (separado de MangaOCR) y agrega **PostgreSQL**.
3. Agrega un servicio desde el repo de GitHub. En sus variables pon:
   - `RAILWAY_DOCKERFILE_PATH=server/Dockerfile`
   - `DATABASE_URL=${{Postgres.DATABASE_URL}}`
   - `JWT_SECRET=<tu secreto>`
   - `ALLOW_REGISTRATION=false`
4. En *Settings* del servicio: genera un dominio público y pon el *Healthcheck Path* en `/api/v1/health`.
5. Al desplegar, el contenedor aplica las migraciones y arranca la API. Comprueba `https://<tu-dominio>/api/v1/health`.

## Crear tu cuenta e importar tus datos

Desde tu PC, en la carpeta `server` (necesitas Node 20+), con la URL **pública** de PostgreSQL que muestra Railway (`DATABASE_PUBLIC_URL` en el servicio de Postgres):

```powershell
cd server
npm install
$env:DATABASE_URL = "<DATABASE_PUBLIC_URL>"
node scripts/create-user.js tu@email.com
node scripts/import-sqlite.js --sqlite "$env:APPDATA\CaloriasTracker\database.sqlite" --email tu@email.com
```

El import se puede repetir sin duplicar y al final compara las calorías netas de cada día contra el SQLite. Si dos nombres del catálogo solo difieren en mayúsculas, se unen en uno.

## Desarrollo local

```powershell
cd server
copy .env.example .env   # y llena DATABASE_URL y JWT_SECRET
npm install
npm run migrate
npm run dev
```

## Interfaz web

El mismo servicio sirve la interfaz de la app de escritorio en la raíz (`/`), y la API sigue en `/api/v1`:

- `/login` inicia sesión; la sesión es una cookie `ct_session` (JWT, `HttpOnly`, `SameSite=Lax`, `Secure` en HTTPS) que dura `JWT_TTL_DAYS`.
- `/`, `/day/:date` y sus formularios usan los mismos controladores y vistas de `src/` (calendario, día con gramaje, métricas, macros), leyendo directo de PostgreSQL.
- `/registro` crea una cuenta y entra directo; solo existe con `ALLOW_REGISTRATION=true`. Si defines `REGISTRATION_CODE`, el registro (web y `POST /auth/register` con `code`) pide ese código de invitación.
- `/cuenta` cambia la contraseña (cierra las demás sesiones, también los tokens de la API) y cierra sesión.
- Los POST de otro origen se rechazan (403) y el login comparte el límite de 10 intentos / 15 min.
- Los reportes PDF todavía no están en la web (solo en la app de escritorio).
- Tema claro / oscuro: sigue el sistema y el botón del encabezado lo fija (cookie `theme`).
- `/catalogo/normalizar` (botón **Catálogo**) une los artículos que traen el gramaje en el nombre ("Milanesa 120g", "Milanesa 100g"…) en uno por 100 g / 100 ml con la mediana de sus valores (editables). Los registros anteriores pasan a gramos con sus propios valores y todo corre en una transacción que verifica que ningún total diario cambie (si cambia, no se aplica nada). Los platillos con varios ingredientes no se tocan.

El `Dockerfile` copia `src/views`, `src/infrastructure/web` y `src/infrastructure/api` además de `src/core` y `src/use_cases`.

## Endpoints (`/api/v1`)

Todo salvo `health`, `auth/register` y `auth/login` requiere `Authorization: Bearer <token>`.

| Método | Ruta | Notas |
| --- | --- | --- |
| GET | `/health` | Estado de la API y la base |
| POST | `/auth/register` | `{ email, password }`; solo con `ALLOW_REGISTRATION=true` |
| POST | `/auth/login` | `{ email, password }` → `{ token, expiresAt, user }`; 10 intentos / 15 min |
| GET | `/auth/me` | Usuario del token |
| PUT | `/auth/password` | `{ currentPassword, newPassword }` → token nuevo; invalida los tokens anteriores |
| GET | `/days?from=&to=` | Días con datos en el rango (máx. 400 días) |
| GET | `/days/history-range` | `{ startDate, endDate }` o 404 |
| GET | `/days/:date` | Resumen del día (vacío si no hay datos) |
| PUT | `/days/:date/metrics` | `{ weight, height, age, sex, activityLevel }` |
| GET | `/metrics/latest?onOrBefore=` | Últimas métricas registradas |
| POST | `/days/:date/entries` | `{ description, type, servingAmount, servingUnit, calories, protein, carbs, fat, quantity }` |
| POST | `/days/:date/entries/from-text` | `{ text }` (p. ej. "120g de arroz blanco") → `{ entries }`; usa Gemini; 20/min |
| PUT | `/entries/:id` | Mismo cuerpo; para cambiar solo el gramaje, manda otra `quantity` |
| DELETE | `/entries/:id` | 204 |
| GET | `/catalog?q=` | Catálogo, filtro opcional por nombre |
| PUT | `/catalog/:id` | `{ name, type, calories, protein, carbs, fat, servingAmount, servingUnit }` |
| DELETE | `/catalog/:id` | 204 |
| GET | `/catalog/normalization` | `{ groups: [{ key, name, type, unit, base, values, warning?, note?, entries, variants }] }`: artículos repetidos por gramaje |
| POST | `/catalog/normalization` | `{ groups: [{ key, name, base, calories, protein, carbs, fat }] }` → `{ groups, itemsRemoved, entriesConverted, skipped }`; mismo `name` en dos grupos los une |

Calorías y macros van **por porción base** (`servingAmount` + `servingUnit`: `g`, `ml`, `pieza`, `porción`, `min`); `quantity` es lo consumido en esa unidad. Errores: `{ error: { code, message, details? } }`.
