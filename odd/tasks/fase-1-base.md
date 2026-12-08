# Fase 1 · Base del sistema

Objective: authentication, roles/permissions, sedes, catalogs, patients and audit (plan section "Hoja de ruta", Fase 1).
Branch: `feat/fase-1-base` · Delivery: ask-on-risk · Tests: Vitest (`pnpm test`), e2e against Docker PostgreSQL.

## Specs

- **S1 · Tenancy.** "una institucion con varias sedes". One institution, many `sede`. Operational records (admisión, agenda, recaudo, cierre de caja) carry `sede_id` and are isolated per sede with PostgreSQL Row Level Security from the start. Patients and their HC belong to the institution, not to a sede (plan: "Cada paciente tiene una sola historia clínica"). Users get roles per sede via `usuario_rol_sede`.
- **S2 · Roles and permissions.** Plan: "Permisos finos (`paciente.importar`, `usuario.crear`, `hc.leer` …) en vez de roles fijos en el código". Tables `rol`, `permiso`, `rol_permiso`, `usuario_rol_sede`. Minimum roles: "admisionista (no ve contenido clínico), médico, enfermería, auditor médico (solo lectura clínica) y administrador (todo lo administrativo; contenido clínico solo con acceso excepcional auditado)". "Nunca se borra un usuario: se desactiva".
- **S3 · Audit.** "Auditoría completa: quién vio, creó, firmó o imprimió cada registro, con IP y hora. Tabla de solo inserción." Fields: usuario_id, accion (ver, crear, editar, firmar, imprimir), entidad, entidad_id, antes, despues, ip, fecha. Login events too: "Inicio, cierre, fallos, bloqueos y revocaciones van a la auditoría".
- **S4 · Authentication and sessions.** "El token de acceso (JWT) dura 15 minutos y vive solo en memoria del navegador; la sesión se renueva con un refresh token rotativo en cookie `HttpOnly`, `Secure`, `SameSite=Strict`, guardado con hash en la tabla `sesion`." Rules: inactivity close at 60 min; max session 12 h; password change, deactivation, role/sede change and 2FA reset revoke all sessions via `version_sesion` (checked in Redis); admin-reset password forces change on next login; argon2id; minimum 12 characters, common passwords rejected; "5 seguidos bloquean la cuenta 15 minutos; mensaje de error genérico".
- **S5 · 2FA.** TOTP "Obligatorio para administrador y profesionales que firman".
- **S6 · Catalogs.** CIE-10, CUPS, DIVIPOLA, EPS, tipos de documento, ocupaciones in tables, loaded from official files "con fecha de vigencia"; never in code.
- **S7 · Patients.** `paciente` unique (tipo_doc, num_doc); required fecha de nacimiento, sexo biológico, municipio (DIVIPOLA), EPS and régimen, pertenencia étnica, discapacidad; "acompañante obligatorio para menores de 18". Zod schemas shared by web and API in `packages/shared`.
- **S8 · Sedes and institution.** "Datos de la IPS, códigos de habilitación REPS, logo para el PDF"; `sede`: nombre, codigo_habilitacion_reps, municipio.

Assumption (not from the plan): domain tables and columns use the plan's Spanish names; infrastructure code stays in English.

## Tasks

| ID | Specs | Route | Status | Commit |
| --- | --- | --- | --- | --- |
| T1 | S1, S2, S8 | inline | done | see Log L4 |
| T2 | S3 | inline | done | see Log L5 |
| T3 | S4 | inline | done; verifier blockers fixed in 2d35192 | 1960fb0, see Log L6–L7 |
| T4 | S5 | inline | done | see Log L8 |
| T5 | S1, S2 | inline | done | see Log L10 |
| T6 | S6 | inline | pending | |
| T7 | S7 | inline | pending | |
| T8 | S4, S5 | inline | pending | |
| T9 | S2, S4 | inline | pending | |

- T1: Prisma schema + migration for institución, sede, usuario, rol, permiso, rol_permiso, usuario_rol_sede, sesion; seed of minimum roles and permissions.
- T2: append-only `auditoria` (DB trigger blocks UPDATE/DELETE) + Nest audit service.
- T3: login, refresh rotation, logout, lockout, session revocation; Redis in docker-compose.
- T4: TOTP enrollment and verification.
- T5: permission guard + sede context; RLS policies with a non-owner app DB role.
- T6: catalog tables + import from official files.
- T7: `packages/shared` Zod schemas + paciente/acompañante API.
- T8: web login, session renewal and inactivity warning.
- T9 (added 2026-12-07, gap found in T5): user administration API (create, edit, deactivate via `revokeAll`, admin password reset forcing change, 2FA reset, role/sede assignment revoking sessions) and a CLI to bootstrap the first administrador.

## Log

- L1 (2026-12-07): "Empemoz nuestro proyecto, el documento esta en @\"docs/RutaVital – Plan del proyecto HC (Res. 3280).pdf\" , se me olvido mencionar que la bd correra en Docker"
- L2 (2026-12-07): scaffold committed in `a7b7bde` (monorepo, PostgreSQL 17 in Docker on 5433, Prisma 7.10.1).
- L3 (2026-12-07): user: "por ahora una sola institucion", then corrected: "una institucion con varias sedes". S1 written from the correction.
- L4 (2026-12-07): T1 done. Migration `fase1_acceso` (institucion, sede, usuario, rol, permiso, rol_permiso, usuario_rol_sede, sesion; creates citext/pgcrypto itself). Default grants in `apps/api/src/access/role-permissions.ts`, seeded idempotently. RED observed (module missing) then GREEN 10/10; seed run twice: 19 permisos, 5 roles, no `hc.leer` for administrador/admisionista. Gotcha: Prisma 7 `migrate dev` does not regenerate the client; run `pnpm db:generate`. Dev DB reset with user consent.
- L5 (2026-12-07): user: "dale, sigue con T2". T2 done. Migration `fase1_auditoria`: `auditoria` table + enum `accion_auditoria` (ver, crear, editar, firmar, imprimir, anular, acceso_excepcional, login_exitoso, login_fallido, bloqueo, logout, revocacion); triggers reject UPDATE/DELETE/TRUNCATE for every role; FK to usuario ON DELETE RESTRICT. `AuditService.record()` (global module) masks secrets in antes/despues/detalle via `redactSecrets`. New e2e setup: separate `rutavital_test` DB (name must end in `_test`), created and migrated automatically. RED then GREEN: unit 14/14, e2e 7/7. Pending for T5: the app DB role also gets no UPDATE/DELETE grant on auditoria; recording "ver" (reads) happens when clinical endpoints exist.
- L6 (2026-12-07): user: "dale, sigue con T3". T3 implemented. Redis 7.4 in compose (password, AOF, localhost only). Endpoints /auth/login, /refresh, /logout, /change-password, /me; global AuthGuard (+ @Public). Decisions: inactivity = Redis key `rv:sesion:{id}:activa` (EX 3600) renewed only by authenticated requests, not by refresh; reuse of a rotated refresh token revokes the session, with a 30 s grace (409) for two tabs refreshing at once; new column `sesion.refresh_hash_anterior` (migration `fase1_sesion_rotacion`, written with `migrate diff` because `migrate dev` refuses non-interactive runs on unique columns); `SessionService.revokeAll()` is the shared entry point for T5 (deactivation, role/sede change, 2FA reset, admin reset). Unknown users are verified against a dummy argon2 hash (uniform timing). RED then GREEN: unit 21/21, e2e 28/28; real-server smoke: /health 200, /auth/me 401, 11th login in a minute → 429. Known limits: common-password list is short (local, no external service); failed current password on change-password does not count toward lockout; throttling uses req.ip (Nginx trust proxy needed at deploy, Fase 5); a Redis data loss logs everyone out (fail closed).
- L7 (2026-12-07): independent verifier on T1–T3: S1 partial PASS, S2 PASS, S3 FAIL, S4 FAIL. Blocker 1: every Prisma-written timestamp stored 5 h ahead (compose runs PostgreSQL in America/Bogota; @prisma/adapter-pg sends dates without offset) — fixed by pinning the connection to `TimeZone=UTC` (`createPrismaAdapter`). Blocker 2: an access token obtained by refresh revived a session idle > 60 min (guard renewed activity without checking it) — guard now revokes with `inactividad`. Commit 2d35192, regression tests RED then GREEN (e2e 32/32). Dev DB audit rows written before the fix keep the 5 h skew (append-only; only a dev DB reset clears them). Advisories kept for later: locked user's existing sessions keep working; deactivation must go through revokeAll (T5); reuse of a token two rotations old is not detected; app connects as superuser and can disable triggers (T5); login_fallido stores the typed username.
- L8 (2026-12-07): user: "dale, sigue con T4". T4 done. otplib 13.6.0; migration `fase1_totp` (usuario.totp_secret_cifrado, totp_activo, totp_ultimo_paso). 2FA required for `administrador` or any role with `hc.firmar` (computed from DB). Login with 2FA active returns `{ requiere2fa, desafio }` (JWT audience `rv-mfa`, 5 min); `POST /auth/login/2fa` opens the session; wrong codes count toward the 5-attempt lockout; replay blocked by `afterTimeStep` + atomic step update. Users who must enroll get `configurar2fa: true` and a token limited to setup/confirm/change-password/logout; confirm closes all sessions. Access tokens now carry audience `rv-access`. Seed logic extracted to `src/access/seed-access.ts` (also used by e2e). Redaction keys extended (secret, otpauthUri, desafio, accessToken). RED then GREEN: unit 26/26, e2e 44/44. Native review deferred to cover T1–T4 together (both auth, one candidate).
- L9 (2026-12-07): second independent verifier: S5 PASS, S4 no regression, B1 and B2 FIXED, no blockers. Advisories: test DB kept stale rows across runs (now recreated on every e2e run, T5); someone holding only the password of a not-yet-enrolled admin/clinician can enroll their own authenticator first → T9 must offer an admin-controlled 2FA reset/enrollment path; the confirm code consumes its step (a re-login must wait for the next 30 s step); role changes reach the 2FA requirement at the next token issue (T9 revokes sessions on role change).
- L10 (2026-12-07): user: "dale, sigue con T5". T5 done. Migration `fase1_rol_app_rls`: NOLOGIN group `rutavital_app` (SELECT/INSERT/UPDATE on all tables + default privileges; DELETE only on usuario_rol_sede and rol_permiso; auditoria SELECT/INSERT; no access to _prisma_migrations, revoke made conditional because Prisma's shadow DB has no such table) and `app_sede_actual()`. Login role `APP_DB_USER` created by `pnpm db:app-role` (prisma/ensure-app-role.ts) since it carries a password. Env split: `DATABASE_URL` = API role, `DATABASE_MIGRATION_URL` = owner (Prisma CLI, seed); same for TEST_*. `PrismaService.withSede()` sets `app.sede_id` with set_config(..., true) per transaction. `PermissionsGuard` (global, after AuthGuard) + `@RequirePermissions(...)` + header `x-sede-id`; permissions resolved per active sede; inactive sede denied. `GET /auth/sedes`. e2e setup now drops and recreates `rutavital_test` each run. Evidence: unit 26/26, e2e 62/62 (18 new: least privilege, RLS with a probe table, guard per sede); real server connects as `rutavital_api` (pg_stat_activity). Honest note: guard/RLS tests were written right after the code, not before; no RED observed for them.
- Next: independent verifier for T5, native review of a7b7bde..HEAD, then T6 (catalogs).
