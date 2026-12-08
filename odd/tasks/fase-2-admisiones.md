# Fase 2 · Admisiones

Objective: register and activate attentions per sede (plan "1. Admisiones", "Módulos funcionales", "EPS, contratos y cápita", "Liquidación, cuota moderadora y facturación").
Branch: `feat/fase-2-admisiones` · Delivery: ask-on-risk, small commits (each must fit a native review) · Tests: Vitest unit + e2e (`pnpm test`, `pnpm test:e2e`).

## Specs

- **S1 · Admission with states.** "Cada atención nace en admisiones como una admisión con estados; el profesional solo ve las admisiones activadas y asignadas a él." States: registrada, activada, en_atencion, cerrada, anulada, no_asistio. "La admisión avanza en una sola dirección; anular o marcar inasistencia solo es posible antes de que el profesional abra la atención." Diagram: Registrada →(admisiones activa) Activada →(profesional abre) En atención →(profesional firma) Cerrada y firmada; Registrada →(con motivo) Anulada; Activada →(el paciente no llega) No asistió.
- **S2 · Activation.** "el admisionista elige el tipo de atención (consulta externa o ruta PyM); en PyM el sistema calcula curso de vida y ventana de valoración; muestra qué atención le corresponde (medicina o enfermería) y si ya se hizo en esa ventana. El admisionista asigna profesional, sede y fecha." `tipo_atencion`: consulta_externa, ruta_pym, materno_perinatal. Golden rule: "el curso de vida no se elige a mano, se calcula con la fecha de nacimiento y la fecha de la atención."
- **S3 · Life courses.** Primera infancia 0–5 años, infancia 6–11, adolescencia 12–17, juventud 18–28, adultez 29–59, vejez 60 o más; "Los rangos van hasta los 11 meses y 29 días del último año."
- **S4 · Snapshot.** "la admisión guarda la EPS, el régimen y el contrato de ese día. Si el paciente cambia de EPS después, la atención vieja conserva sus datos (clave para RIPS)."
- **S5 · Per-sede isolation.** Admissions are operational records: `sede_id` + Row Level Security (Fase 1 S1).
- **S6 · Professionals.** `profesional`: usuario_id, registro_rethus, profesion, especialidad, firma_digital — "Requisito para que el usuario pueda firmar atenciones". "Médico, enfermería, odontología."
- **S7 · Daily agenda.** "Agenda del día: lista por profesional con estado de cada paciente." Professional tray: "pacientes activados para él, en orden de llegada."
- **S8 · Windows (ruta_ventana).** `ruta_ventana`: curso_vida, edad_min_meses, edad_max_meses, profesion, intervencion; "si la norma cambia una ventana, se cambia un registro y no el código". Data must be validated against the anexo técnico (Fase 0) before loading.
- **S9 · Supports, fees, import.** Attachments (PDF/imagen) in object storage with SHA-256; cuota moderadora and recaudo "entra con admisiones, en la fase 2"; bulk patient import (Excel/CSV, preview, lote, revert).

Decisions (L2): nursing attends in the system; the system will bill with RIPS JSON (Res. 948 de 2026); no new HC resolution has been issued (Res. 1995/1999 and 839/2017 apply).
Assumption (not explicit in the plan): "anular" is allowed from registrada and activada (the text allows it "antes de que el profesional abra la atención"; the diagram only draws it from Registrada).

## Tasks

| ID | Specs | Route | Status | Commit |
| --- | --- | --- | --- | --- |
| T1 | S6 | inline | done | see Log L3 |
| T2 | S1, S3, S5 | inline | done | see Log L4 |
| T3 | S1, S2, S4 | inline | done | see Log L5 |
| T4 | S7 | inline | done | see Log L7 |
| T5 | S8, S2 | inline | pending | |
| T6 | S9 | inline | done | 60e203e + see Log L8 |
| T7 | S9, S4 | inline | pending | |
| T8 | S9 | inline | pending | |
| T9 | S1, S2, S7 | inline | pending | |

- T1: `profesional` table and API (ReTHUS, profession: medicina, enfermeria, odontologia; specialty), scoped like user administration.
- T2: `admision` table with RLS (first per-sede table), shared state machine and life-course calculation.
- T3: admission API: register, activate (type, professional of the sede, date, computed life course, EPS/régimen snapshot), cancel with reason, no-show; audited; atomic transitions.
- T4: daily agenda per professional and professional tray.
- T5: `ruta_ventana` + window calculation and "ya se hizo en esa ventana" (code with fixtures; real data after clinical validation).
- T6: attachments in MinIO with SHA-256.
- T7: contracts, cuota moderadora (UVB, tariffs, exemptions), recaudo and cierre de caja; contract/CUCON in the snapshot. Split: T7a contracts + choice and snapshot at activation; T7b UVB/tariffs/exemptions + next vigencia; T7c settlement at activation (cuota, automatic exoneration); T7d recaudo (receipt with consecutive, payment means, annulment, manual exoneration); T7e daily cash closing; T7f cápita population upload + "En cápita" indicator.
- T8: bulk patient import.
- T9: web screens for admissions.

## Log

- L1 (2026-12-08): "dale, arranca la Fase 2 por la admisión, respondiendo tus preguntas 1. Enfermeria tambien atiende 2. El sistema va a facturar con su json segun la norma 3. No ha salido la nueva resolucion"
- L2 (2026-12-08): decisions recorded above. Start with T1–T3.
- L3 (2026-12-08): T1 done. Migration `fase2_profesional` (enum profesion medicina/enfermeria/odontologia; one record per user; unique ReTHUS). `PUT /usuarios/:id/profesional` (usuario.editar, same sede scope as account actions; 409 on a duplicate ReTHUS; audited crear/editar). `GET /profesionales` (admision.gestionar): active professionals with an active user holding a role with `hc.escribir` in the active sede. RED then GREEN 6/6; full e2e green.
- L4 (2026-12-08): T2 done. `@rutavital/shared` admision.ts: CURSOS_VIDA, TIPOS_ATENCION, ESTADOS_ADMISION, cursoDeVida(nacimiento, fechaAtencion) (boundaries per S3, rejects attention before birth), TRANSICIONES_ADMISION / puedeTransitar (RED then GREEN, shared 36/36). Migration `fase2_admision`: enums estado_admision, tipo_atencion, curso_vida; table admision (snapshot eps_codigo/regimen, audit columns per transition); RLS policy `sede_id = app_sede_actual()` (first per-sede table); trigger `admision_transicion` mirrors the state machine, freezes final states and forbids changing sede/patient. DB tests 8/8 (written after the migration: no RED observed); enum sync checks added; full e2e green.
- L5 (2026-12-08): T3 done. `ProfesionalesService` holds the single "attends in this sede" rule (listing and activation). `/admisiones`: register (404 unknown patient), get, activar (date not in the past, professional of the sede, life course computed with `cursoDeVida`, EPS/régimen snapshot, optional authorization number), anular with reason (from registrada or activada), no-asistio (from activada); transitions are conditional updates (concurrent activations: one 200, one 409); everything inside `withSede` (foreign sede → 404); audited with the sede. Assumption: materno_perinatal refused for sexo biológico H. RED 12/13 then GREEN 13/13 (one test expectation was wrong: 30 years is adultez, fixed in the test); e2e 144/144.
- L6 (2026-12-08): native assess master..HEAD (T1–T3): medium, review_due false (under_budget, 1201 lines). Next: T4 (agenda del día + bandeja del profesional).
- L7 (2026-12-08): user: "dale, sigue con T4". T4 done. `GET /agenda` (agenda.leer; fecha default today in Bogotá, optional profesionalId): every admission of the date in the active sede, grouped by professional (sorted with a Spanish collator in code, since the Alpine PostgreSQL collation is not guaranteed), each group in arrival order (activation time). `GET /bandeja` (hc.escribir): the caller's own today admissions in activada/en_atencion, arrival order; 403 without an active professional record. Decision: arrival = activation time. RED 7/7 then GREEN 7/7; e2e green.
- L8 (2026-12-08): user: "dale, sigue con T6". Finding: `minio/minio` no longer exists on Docker Hub (404) and `quay.io/minio/minio` does not resolve; SeaweedFS 4.55 (Apache 2.0, two weeks old) chosen as the S3-compatible server; code uses @aws-sdk/client-s3 3.1187.0 only, so the server can be swapped. S3 identity file generated at container start from .env. 60e203e: `@RequireAnyPermission` in PermissionsGuard (both forms on one route fail closed), tests in access e2e. Supports: migration `fase2_soporte_admision` (RLS, REVOKE UPDATE, no DELETE), upload while registrada/activada with type checked by magic bytes (PDF/PNG/JPEG), 10 MB limit (413), object stored before the row, SHA-256 verified on every download (409 if altered, audited), reads audited; visible with admision.gestionar or hc.leer. RED then GREEN: supports 9/9, guard 2 new; e2e 162/162.
- L9 (2026-12-08): user: "dale, sigue con T7" (native review of the guard commit 60e203e skipped). Decision for T7a (assumption, the CUPS is unknown at activation): one contract in force for EPS + régimen + sede + date is taken automatically; several → the clerk chooses one of them; none → "sin contrato" (particular).
- L10 (2026-12-08): T7a done. Permission `contrato.gestionar` (administrador). Migration `fase2_contrato`: contrato (EPS FK, numero unique per EPS, CUCON, modalidad capita/evento/pgp, régimen, vigencia, valor_mensual), contrato_sede, contrato_servicio (CUPS FK; DELETE granted on both link tables), admision gains contrato_id/cucon/modalidad_contrato snapshot. `/contratos` CRUD scoped to managed sedes; activation chooses the contract per the L9 rule; `GET /admisiones/:id/contratos`. Incident: a first migration attempt was generated from a schema edit that silently did not apply (pipes hid the validation error) and failed on the dev DB without changes; recovered with `prisma migrate resolve --rolled-back`, the folder removed and the migration regenerated with `set -o pipefail`. RED 7/7 then GREEN; e2e green.
- L11 (2026-12-08): T7b done. Migration `fase2_tarifas`: uvb (anio, valor, norma), tarifa_moderadora (anio, vigencia_desde/hasta, régimen, tipo_afiliado, rango A/B/C, concepto cuota_moderadora/copago, valor_uvb or valor_pesos, tope_evento, tope_anual; unique per year+régimen+tipo+rango+concepto). `/tarifas` (tarifas.editar): UVB upsert, create/list/patch with `valorCalculado`, "crear vigencia siguiente" (409 if the next year has rows), `estado` warning from 1 December. Assumption: UVB × UVB value rounded to the nearest hundred pesos. Exemptions moved to T7c together with the settlement that uses them. RED 9/9 then GREEN; e2e green.
- L12 (2026-12-08): user: "dale, sigue con T7c" (agreed: tipo_afiliado and rango_ingreso on the patient, snapshotted on the admission). 67dfb98 exemptions (exencion: tipo, motivo, norma, vigencia, optional régimen/tipo_atencion scope; /exenciones under tarifas.editar; lookup of the one in force). Settlement: pure `liquidarCuota` (PyM/materno, exemption, subsidiado, especial/excepción → 0 exonerated; no_asegurado → private, no cuota; contributivo → tariff of tipo_afiliado + rango; missing data or tariff → pending, never blocks). Migrations `fase2_liquidacion` (paciente tipo_afiliado/rango_ingreso; admision tipo_afiliado, rango_ingreso, cobro_concepto, cobro_valor, cobro_exonerado, cobro_pendiente, cobro_motivo, exencion_id) and `fase2_liquidacion_fk` (exencion FK to RESTRICT: `prisma format` had auto-added the back relation without onDelete). Assumptions: especial/excepción regimes exonerated; copago settled with billing, not at activation. Unit RED 10 then GREEN; e2e 5 written after the code (no RED); e2e 187/187.
