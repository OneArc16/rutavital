# RutaVital

Electronic health record (HCE) for Colombia's RPMS route (Res. 3280 de 2018). Project plan: [docs/](docs/).

## Stack

- `apps/api` — NestJS + Prisma 7 (PostgreSQL)
- `apps/web` — React + Vite + TypeScript
- PostgreSQL 17, Redis 7.4 and S3-compatible object storage (SeaweedFS) run in Docker (`docker-compose.yml`)

## Getting started

Requires Node 24, pnpm 10 and Docker.

```bash
cp .env.example .env      # then change POSTGRES_PASSWORD and DATABASE_URL
pnpm install
pnpm db:generate          # generates the Prisma client
pnpm db:up                # starts PostgreSQL (127.0.0.1:5433), Redis (127.0.0.1:6379) and object storage (127.0.0.1:8333)
pnpm db:migrate           # applies migrations (run db:generate again after schema changes)
pnpm db:app-role          # creates/updates the least-privilege role the API connects with
pnpm db:seed              # default roles and permissions (idempotent)
pnpm dev:api              # http://localhost:3000/health
pnpm dev:web              # http://localhost:5173
pnpm test                 # runs every workspace's tests
pnpm test:e2e             # integration tests against PostgreSQL (needs db:up)
```

Integration tests use a separate database (`TEST_DATABASE_URL`, must end in `_test`); the e2e setup creates it and applies migrations automatically.

## First administrator

After migrating, creating the app role and loading DIVIPOLA:

```bash
pnpm admin:bootstrap --institucion-nit 900123456-7 --institucion-nombre "IPS Ejemplo" \
  --prestador-reps 0500100001 --sede-nombre "Sede principal" --sede-reps 050010000101 \
  --municipio 05001 --usuario admin --email admin@ips.co --nombres Ana --apellidos Gómez
```

It prints a temporary password once; at first login the administrator must change it and enroll 2FA. The command refuses to run once an active administrador exists.

## Users and roles

| Endpoint | Permission | Purpose |
| --- | --- | --- |
| `POST /usuarios` | `usuario.crear` | Create with optional role assignments; answers a one-time temporary password |
| `GET /usuarios`, `PATCH /usuarios/:id` | `usuario.editar` | List; edit names and email |
| `POST /usuarios/:id/desactivar`, `/activar` | `usuario.desactivar` | Users are never deleted |
| `POST /usuarios/:id/restablecer-contrasena` | `usuario.editar` | New temporary password, unlocks the account |
| `POST /usuarios/:id/restablecer-2fa` | `usuario.editar` | Clears 2FA and issues a temporary password |
| `POST /usuarios/:id/asignaciones`, `/asignaciones/retirar` | `rol.gestionar` | `{ rol, sedeId }`, only in sedes the administrator manages |
| `GET /roles`, `PUT /roles/:codigo/permisos` | `rol.gestionar` | Role grants; `administrador` and `admisionista` never get clinical permissions |

All of them are audited. Deactivation, password and 2FA resets, assignment changes and role-permission edits close the affected users' sessions at once (editing names or reactivating does not). Account actions only reach users whose sedes are all sedes where the administrator holds the required permission, and an administrator cannot apply them, or role assignments, to themselves. At least one active administrador always remains, and the administrador role always keeps `usuario.*`, `rol.gestionar` and `hc.acceso_excepcional`. 2FA is mandatory for any role holding `hc.firmar` or one of those permissions.

## Admissions

Admissions are per sede (Row Level Security on `sede_id`; all queries go through `prisma.withSede`). States move one way only — `registrada → activada → en_atencion → cerrada`, plus `anulada` (from registrada or activada, with a reason) and `no_asistio` (from activada) — enforced by the API and by a database trigger.

| Endpoint | Permission | Purpose |
| --- | --- | --- |
| `PUT /usuarios/:id/profesional` | `usuario.editar` | ReTHUS, profession (medicina, enfermeria, odontologia), specialty |
| `GET /profesionales` | `admision.gestionar` | Professionals who can attend in the active sede |
| `POST /admisiones` | `admision.gestionar` | Register `{ pacienteId }` |
| `GET /admisiones/:id` | `admision.gestionar` | Read |
| `POST /admisiones/:id/activar` | `admision.gestionar` | `{ tipoAtencion, profesionalId, fechaAtencion, numeroAutorizacion? }`; computes the life course and snapshots EPS and regime |
| `POST /admisiones/:id/anular` | `admision.gestionar` | `{ motivo }` |
| `POST /admisiones/:id/no-asistio` | `admision.gestionar` | Patient did not arrive |
| `GET /agenda?fecha=&profesionalId=` | `agenda.leer` | Day of the sede (default today), grouped by professional, every state, arrival order |
| `GET /bandeja` | `hc.escribir` | The signed-in professional's patients for today (activada, en_atencion), in arrival order |
| `POST /admisiones/:id/soportes` | `admision.gestionar` | Multipart `archivo` (PDF, JPG or PNG, max 10 MB, checked by content) + `tipo` (autorizacion, orden, carne, otro); while registrada or activada |
| `GET /admisiones/:id/soportes` | `admision.gestionar` or `hc.leer` | List with SHA-256 |
| `GET /admisiones/:id/soportes/:soporteId/archivo` | `admision.gestionar` or `hc.leer` | Download; refused (409) if the stored file no longer matches its SHA-256 |

### EPS contracts

`POST /contratos`, `GET /contratos`, `PATCH /contratos/:id` (permission `contrato.gestionar`, only for sedes the administrator manages): EPS, number, CUCON, modality (`capita`, `evento`, `pgp`), regime, validity, monthly value, sedes and covered CUPS. At activation, `GET /admisiones/:id/contratos?fechaAtencion=` lists the contracts in force for the patient's EPS and regime in the sede: one is taken automatically, several require `contratoId`, none means no contract (particular). The admission keeps a snapshot of the contract, its CUCON and modality.

### Fees (cuota moderadora)

Permission `tarifas.editar`; every change is audited. `PUT /tarifas/uvb/:anio` stores the year's UVB and its norm. `POST /tarifas`, `GET /tarifas?anio=`, `PATCH /tarifas/:id` manage rows per year, regime, affiliate type, income range and concept (`cuota_moderadora`, `copago`), with the value in UVB or in pesos and caps per event and per year; `valorCalculado` is pesos, or UVB × UVB rounded to the nearest hundred. `POST /tarifas/vigencias/:anio/siguiente` copies a year into the next one from 1 January. `GET /tarifas/estado` warns from 1 December when next year is missing.

`POST /exenciones`, `GET /exenciones`, `PATCH /exenciones/:id` (`tarifas.editar`): exemptions by decree or program with norm, reason, validity and optional scope by regime and attention type.

**Settlement at activation.** The admission stores, for that day, the patient's affiliate type and income range and the cuota moderadora: PyM and maternal routes, exemptions in force, subsidized, special and exception regimes pay nothing; the contributory regime pays its range's tariff; uninsured patients are private (the service is charged later). Missing tariff or patient data never blocks the attention: the settlement is marked pending with the reason. Patients carry `tipoAfiliado` (cotizante, beneficiario) and `rangoIngreso` (A, B, C).

### Cash desk

Permission `caja.recaudar`. `POST /admisiones/:id/recaudo` `{ medioPago: efectivo | transferencia_qr | datafono }` charges the cuota settled at activation and issues a receipt numbered per sede (`RC-000001`, gapless, never reused); `GET /recaudos/:id` returns it with what is needed to print; `POST /recaudos/:id/anular` `{ motivo }` annuls it (never deleted; the database only allows the annulment columns to change). `POST /admisiones/:id/exonerar` `{ justificacion }` exonerates manually, audited; a valid receipt must be annulled first.

Daily closing: `GET /caja/resumen?fecha=` shows the signed-in cashier's day in the sede (count and total per payment means, annulled receipts, closing if done); `POST /caja/cierre` `{ efectivoContado, observaciones? }` closes today once, storing totals and the difference against the counted cash; `GET /caja/cierres?fecha=` lists the sede's closings. After closing, that cashier cannot collect or annul receipts of that day. Closings are immutable.

For the cash screen: `GET /caja/pendientes` lists today's admissions in the sede with a cuota to collect or a pending settlement (with its reason) and no valid receipt; `GET /caja/recibos?fecha=` lists the signed-in cashier's receipts of the day, annulled ones included, with the patient.

### Capitation

`POST /contratos/:id/poblacion` (permission `capita.cargar`, administrators and admissions clerks; multipart `archivo` CSV with `tipo_doc`, `num_doc` and optionally `nombres`, `fecha_nacimiento`, `sexo`, `municipio`, plus `periodo` AAAA-MM) loads a capitation contract's monthly population once, all-or-nothing, and reports total, additions and removals against the previous month. `GET /pacientes/:id/capita?fecha=` answers "En cápita · EPS · régimen · periodo" or why not. When the patient is not in it, `POST /admisiones/:id/novedad-capita` records the action taken (`verificacion_adres` with result and date, `atencion_evento`, `reporte_eps`); `GET /admisiones/:id/novedades-capita` lists them.

Supports live in object storage (bucket `S3_BUCKET`), never in the database; rows are per sede (RLS) and immutable for the API. The plan named MinIO, whose images are no longer published; any S3-compatible server works.

## Patients

Patients belong to the institution (not to a sede); every action is audited with the active sede.

Names follow Res. 866 de 2021 (Anexo Técnico, "Nombres y apellidos"): `primerApellido`, `segundoApellido`, `primerNombre`, `segundoNombre`, 2 to 60 characters each; the second surname and the second name are optional. The import template has the same four columns (`primer_apellido`, `segundo_apellido`, `primer_nombre`, `segundo_nombre`).

| Endpoint | Permission | Purpose |
| --- | --- | --- |
| `POST /pacientes` | `paciente.crear` | Register (unique document type + number; companion required under 18; data-processing authorization required) |
| `GET /pacientes?tipoDoc=CC&numDoc=…` | `paciente.leer` | Admissions search |
| `PATCH /pacientes/:id` | `paciente.editar` | Correct or update fields (`null` clears optional ones) |
| `POST /pacientes/:id/acompanantes` | `paciente.editar` | Add a companion |
| `PATCH /pacientes/:id/acompanantes/:acompananteId/desactivar` | `paciente.editar` | Deactivate a companion (never the last one of a minor) |

Validation lives in `packages/shared` (`@rutavital/shared`) and is the same in the web app and the API. Build it with `pnpm --filter @rutavital/shared build` (the API's `build` and `start:dev` do it for you).

### Appointments (citas)

Admissions assign appointments in slots built from each professional's schedule.

- Work schedules ("horario laboral", permission `agenda.configurar`; reading also with `cita.gestionar`), per active sede: `GET /horarios-laborales`, `POST /horarios-laborales` `{ nombre, profesionalId?, bloques: [{ diaSemana (1 = Monday … 7), horaInicio, horaFin }] }` (without `profesionalId` it is the sede-wide schedule for every professional without a particular one; several blocks a day, not overlapping), `PUT /horarios-laborales/:id` `{ nombre, bloques }`, `PATCH /horarios-laborales/:id/desactivar`. One active sede-wide schedule per sede and one particular per professional (409). Active until edited or deactivated; Bogotá time.
- Generate agenda (`agenda.configurar`): `POST /agendas/generar` `{ modalidad (presencial|teleconsulta), desde, hasta (≤ 90 days), duracionMinutos (multiple of 5, 5–240), fechasExcluidas?, medicos: [{ profesionalId, duracionMinutos?, fechasExcluidas?, dias?: [{ fecha, bloques, duracionMinutos? }] }] }` stores slots for each doctor from the particular schedule or else the sede's. Per-agenda overrides (own minutes, excluded dates, customized days) never change the configured schedule. It skips blocks, past times and slots that already exist or overlap (never duplicated, even with another length); the answer details slots per doctor and date, and who has no schedule. `POST /agendas/calcular` takes the same body and returns the same answer without storing anything. `GET /agendas/generaciones` lists the last runs. Editing a schedule does not change generated agendas. Colombian holidays (Ley 51 de 1983) come from `festivosDe` in `@rutavital/shared`.
- Slots (`cita.gestionar`): `GET /profesionales/:id/cupos?desde=&hasta=` (≤ 31 days) lists the stored active future slots of the active sede, each with `libre`.
- Blocks: `GET /profesionales/:id/bloqueos`, `POST /profesionales/:id/bloqueos` `{ desde, hasta (ISO with offset), motivo }` (also disables the free slots of the period), `PATCH /bloqueos/:id/desactivar`.
- Appointments (permission `cita.gestionar`; per sede): `POST /citas` `{ pacienteId, cupoId, tipoAtencion?, nota? }` on an active future slot (409 "Ese cupo ya está asignado." or "El paciente ya tiene una cita a esa hora."; the database enforces both, also under concurrency); `GET /citas?fecha=&profesionalId=` (a day, by time); `GET /pacientes/:id/citas` (upcoming); `POST /citas/:id/cancelar` `{ motivo }` frees the slot; `POST /citas/:id/no-asistio` once the appointment has started; `POST /citas/:id/llegada` (today's appointments) opens the patient's admission and marks the appointment `cumplida` in one transaction. The admission view carries `cita` (professional, date, attention type) to start its activation. Reverting a patient import refuses while a patient it created has appointments.

### Bulk patient import

Permission `paciente.importar`. `GET /importaciones/pacientes/plantilla` downloads the Excel template (sheet "Pacientes" plus "Instrucciones"). `POST /importaciones/pacientes` (multipart `archivo`, .xlsx or .csv) validates every row with the same rules as one-by-one registration, official catalogs and duplicates in the file, saves no patient and returns a draft batch with the errors. `POST /importaciones/pacientes/:id/confirmar` `{ duplicados: omitir | actualizar }` processes it in the background (BullMQ on Redis): new patients are created; existing ones are skipped or get only their contact data updated. `GET /importaciones/pacientes/:id` shows status and totals, `GET …/:id/errores` returns the rejected rows as Excel, and `POST …/:id/revertir` reverts a completed or failed batch while none of its patients has an attention (removes the patients it created, restores the contacts it changed) through a database function, the only path that deletes patients. Each imported patient keeps the batch that created it in `lote_id`, which a trigger makes immutable; the function deletes only by that column. A batch that fails partway is marked `fallido` with the totals of the blocks it committed and a generic message (the cause goes only to the server log).

## Official catalogs

CIE-10, CUPS, DIVIPOLA, EPS, document types and occupations live in `catalogo_*` tables and are loaded from official files, never from code:

```bash
pnpm catalog:import cie10 ~/descargas/cie10.csv --vigente-desde 2026-01-01 [--encoding latin1]
```

Catalogs: `tipo-documento`, `divipola`, `cie10`, `cups`, `eps`, `ocupacion`. Files are CSV (`,` or `;`) with `codigo` and `nombre` columns (headers are matched ignoring case and accents); `divipola` also needs `departamento_codigo` and `departamento_nombre`, `eps` accepts `nit` and `regimenes`. Other columns are kept in `datos`. An import is all-or-nothing and audited; codes missing from a newer file are inactivated with `vigente_hasta`, never deleted.

`GET /catalogos/:tipo?q=` (any signed-in user) returns the codes in force for form selectors: `tipo-documento` and `eps` as whole lists by name, `divipola` searched by name or code prefix (50 results, with `departamentoNombre`). `eps?regimen=` lists only the insurers of that regime (SISPRO gives the same EPS a different code per regime; none for `no_asegurado`). Other catalogs answer 404.

Official sources: `tipo-documento` from SISPRO table `TipoIdPISIS`, `eps` from SISPRO `EntidadResponsablePago` (enabled insurers only: EPS of both regimes and mobility, adapted entity, special and exception regimes; the SISPRO type goes in `regimenes`), `divipola` from DANE (datos.gov.co).

## Web app

`pnpm dev:web` serves the app on http://localhost:5173 and proxies `/api` to the API (`API_URL`, default http://localhost:3000), rewriting the refresh cookie path to `/api/auth`. In production Nginx must do the same: `location /api/` → API and `proxy_cookie_path /auth /api/auth`.

- The access token lives only in memory; the refresh token is the HttpOnly cookie. A 401 triggers one shared refresh and a retry.
- Sign-in is a sequence of session states (login → 2FA code → forced password change → 2FA enrollment → sede), so no URL skips a step. The QR code is rendered in the browser.
- Inactivity: successful authenticated requests restart the clock; a warning with a countdown and "Seguir conectado" appears at 55 minutes; the session closes at 60.
- Validation rules (patients, password policy) come from `@rutavital/shared`, the same code the API runs.
- Notifications: Sonner 2.0.8 (`components/Notificaciones.tsx`, helper `lib/notificar.ts`) unstyled and dressed with the design tokens (rounded card, colored side stripe and icon by type, light and dark mode, screen-reader live region). They confirm completed actions (appointment assigned, schedule saved, agenda generated, patient saved, payment collected…); errors tied to a form stay inline.
- Patients (`/pacientes`): search by document; when nobody has it, "Registrar paciente" opens the form with the document filled in. Registration checks the shared rules before sending (EPS unless uninsured, companion for minors, data-processing authorization); edition sends only the fields that changed. The patient card manages companions: add one (shared rules) or deactivate one after confirming (never deleted); a minor's only companion cannot be deactivated.
- Admissions: "Registrar admisión" on the patient card opens `/admisiones/:id`. Activation picks the attention type, professional, date (today or later), authorization number and, when several are in force, the contract; it previews the life course (computed with the shared `cursoDeVida`) and the capitation status, and then shows the settlement the API computed. Cancelling asks for a reason; a no-show applies only to activated admissions. Agenda rows link to their admission.
- Supports: the admission page lists its attachments (type, size, upload time) and downloads them through the API (the token never goes in a URL); while the admission is registered or activated it uploads PDF, JPG or PNG up to 10 MB, checked in the browser and again by the API from the file's first bytes.
- Appointments: "Citas" (`/citas`, permission `cita.gestionar`) assigns an appointment (patient by document → professional → day → free slot, taken slots shown crossed out → optional attention type and note) and lists the day's appointments with "Registrar llegada" (today; opens the admission), "No asistió" (once started) and cancel with a reason. "Agenda médica" (`agenda.configurar`) has two submodules: "Horario laboral" (`/agenda-medica/horario-laboral`: choose the sede, scope "Toda la sede" or "Un médico", name and blocks per weekday; configured schedules with edit and deactivate) and "Generar agenda" (`/agenda-medica/generar`: dates, slot length and doctors; result per doctor, generated agendas and blocks). The patient card shows upcoming appointments with a shortcut to assign one, and an admission that comes from an appointment starts its activation with the appointment's professional, date and attention type.
- Professional's tray (`/bandeja`, permission `hc.escribir`): today's patients activated for the signed-in professional, in arrival order with turn number, age, life course, attention type and state; refreshed every minute; each row opens its supports read-only. Opening the attention arrives with the clinical record (Fase 3).
- Cash desk (`/caja`): what is pending to collect (payment means and "Cobrar", or the pending reason), manual exoneration with a justification of at least 10 characters, the day's summary with closing by counted cash (shows the difference), and today's receipts with annulment by reason. `/caja/recibos/:id` is the printable receipt (the menu is hidden when printing; the print dialog also saves a PDF).
- Design tokens (plan palette, Inter, 8 px radius, 40 px controls) are in `apps/web/src/index.css`; the optional dark mode's contrast is not verified yet.

## Database roles

- `DATABASE_MIGRATION_URL` — the owner; used only by the Prisma CLI (migrations, seed) and `db:app-role`.
- `DATABASE_URL` — the API, as `APP_DB_USER` (member of `rutavital_app`): `SELECT`, `INSERT`, `UPDATE`; no `DELETE` except on `usuario_rol_sede` and `rol_permiso`; on `auditoria` only `SELECT` and `INSERT`; not owner, so it cannot disable triggers or RLS.

## Permissions and sedes

Routes declare what they need with `@RequirePermissions('usuario.crear')`. The active sede travels in the `x-sede-id` header, and permissions come from the user's roles in that sede only. `GET /auth/sedes` lists the user's sedes with roles and permissions.

Per-sede data is protected with Row Level Security. Query per-sede tables through `prisma.withSede(sedeId, tx => …)`, and give each such table:

```sql
ALTER TABLE <tabla> ENABLE ROW LEVEL SECURITY;
CREATE POLICY <tabla>_sede ON <tabla>
  USING (sede_id = app_sede_actual()) WITH CHECK (sede_id = app_sede_actual());
```

Without an active sede the policy matches no rows.

## Authentication

Every API route requires an access token unless marked `@Public()`.

| Endpoint | Purpose |
| --- | --- |
| `POST /auth/login` | `{ usuario, password }` → `{ accessToken, expiresIn, debeCambiarContrasena }` + `rv_refresh` cookie (HttpOnly, Secure, SameSite=Strict, Path=/auth) |
| `POST /auth/refresh` | Rotates the refresh cookie and returns a new access token |
| `POST /auth/logout` | Closes the current session |
| `POST /auth/change-password` | `{ actual, nueva }`; closes every session of the user |
| `GET /auth/me` | Current user |
| `POST /auth/login/2fa` | `{ desafio, codigo }` → session, when login answered `{ requiere2fa: true, desafio }` |
| `POST /auth/2fa/setup` | Starts TOTP enrollment → `{ secret, otpauthUri }` |
| `POST /auth/2fa/confirm` | `{ codigo }`; activates 2FA and closes every session |

Two-factor (TOTP) is mandatory for `administrador` and for any role with `hc.firmar`. Until they enroll, login answers `configurar2fa: true` and only the enrollment, password-change and logout routes work. TOTP secrets are encrypted at rest with `TOTP_ENCRYPTION_KEY`; each code works once.

Rules: access token 15 min; session closes after 60 min without authenticated requests and after 12 h regardless; 5 consecutive failures lock the account for 15 min with a generic error; login limited to `LOGIN_THROTTLE_LIMIT` attempts per IP per minute; reusing a rotated refresh token revokes the session. Session versions, revocations and inactivity windows live in Redis.

## Audit

The `auditoria` table is append-only: a database trigger rejects `UPDATE`, `DELETE` and `TRUNCATE` for every role.

Shared compiler rules (`strict`, etc.) live in `tsconfig.base.json`; each app's tsconfig extends it.

The database listens on host port `5433` (configurable with `POSTGRES_PORT`) to avoid clashing with a local PostgreSQL on `5432`.
Init scripts in `docker/postgres/init/` run only when the data volume is first created (`pgcrypto`, `citext`, `unaccent`, `pg_trgm`).
