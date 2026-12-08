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
| T3 | S4 | inline | done (verifier pending) | see Log L6 |
| T4 | S5 | inline | pending | |
| T5 | S1, S2 | inline | pending | |
| T6 | S6 | inline | pending | |
| T7 | S7 | inline | pending | |
| T8 | S4, S5 | inline | pending | |

- T1: Prisma schema + migration for institución, sede, usuario, rol, permiso, rol_permiso, usuario_rol_sede, sesion; seed of minimum roles and permissions.
- T2: append-only `auditoria` (DB trigger blocks UPDATE/DELETE) + Nest audit service.
- T3: login, refresh rotation, logout, lockout, session revocation; Redis in docker-compose.
- T4: TOTP enrollment and verification.
- T5: permission guard + sede context; RLS policies with a non-owner app DB role.
- T6: catalog tables + import from official files.
- T7: `packages/shared` Zod schemas + paciente/acompañante API.
- T8: web login, session renewal and inactivity warning.

## Log

- L1 (2026-12-07): "Empemoz nuestro proyecto, el documento esta en @\"docs/RutaVital – Plan del proyecto HC (Res. 3280).pdf\" , se me olvido mencionar que la bd correra en Docker"
- L2 (2026-12-07): scaffold committed in `a7b7bde` (monorepo, PostgreSQL 17 in Docker on 5433, Prisma 7.10.1).
- L3 (2026-12-07): user: "por ahora una sola institucion", then corrected: "una institucion con varias sedes". S1 written from the correction.
- L4 (2026-12-07): T1 done. Migration `fase1_acceso` (institucion, sede, usuario, rol, permiso, rol_permiso, usuario_rol_sede, sesion; creates citext/pgcrypto itself). Default grants in `apps/api/src/access/role-permissions.ts`, seeded idempotently. RED observed (module missing) then GREEN 10/10; seed run twice: 19 permisos, 5 roles, no `hc.leer` for administrador/admisionista. Gotcha: Prisma 7 `migrate dev` does not regenerate the client; run `pnpm db:generate`. Dev DB reset with user consent.
- L5 (2026-12-07): user: "dale, sigue con T2". T2 done. Migration `fase1_auditoria`: `auditoria` table + enum `accion_auditoria` (ver, crear, editar, firmar, imprimir, anular, acceso_excepcional, login_exitoso, login_fallido, bloqueo, logout, revocacion); triggers reject UPDATE/DELETE/TRUNCATE for every role; FK to usuario ON DELETE RESTRICT. `AuditService.record()` (global module) masks secrets in antes/despues/detalle via `redactSecrets`. New e2e setup: separate `rutavital_test` DB (name must end in `_test`), created and migrated automatically. RED then GREEN: unit 14/14, e2e 7/7. Pending for T5: the app DB role also gets no UPDATE/DELETE grant on auditoria; recording "ver" (reads) happens when clinical endpoints exist.
- L6 (2026-12-07): user: "dale, sigue con T3". T3 implemented. Redis 7.4 in compose (password, AOF, localhost only). Endpoints /auth/login, /refresh, /logout, /change-password, /me; global AuthGuard (+ @Public). Decisions: inactivity = Redis key `rv:sesion:{id}:activa` (EX 3600) renewed only by authenticated requests, not by refresh; reuse of a rotated refresh token revokes the session, with a 30 s grace (409) for two tabs refreshing at once; new column `sesion.refresh_hash_anterior` (migration `fase1_sesion_rotacion`, written with `migrate diff` because `migrate dev` refuses non-interactive runs on unique columns); `SessionService.revokeAll()` is the shared entry point for T5 (deactivation, role/sede change, 2FA reset, admin reset). Unknown users are verified against a dummy argon2 hash (uniform timing). RED then GREEN: unit 21/21, e2e 28/28; real-server smoke: /health 200, /auth/me 401, 11th login in a minute → 429. Known limits: common-password list is short (local, no external service); failed current password on change-password does not count toward lockout; throttling uses req.ip (Nginx trust proxy needed at deploy, Fase 5); a Redis data loss logs everyone out (fail closed).
- Next: independent verification of T3, then T4 (TOTP).
