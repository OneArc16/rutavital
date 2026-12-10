# Citas (appointments) — Feature document

Objective: admissions staff assign appointments to patients in slots ("cupos") generated from each professional's schedule ("agenda de los médicos"). Branch: feat/citas (from feat/mejoras-front). Delivery: ask-on-risk. Test runners: Vitest (API unit + e2e, web, shared).

## Specs

- S1 (scope): "si, agrega el módulo de citas la idea es que los pacienytes se asignen las citas, se crea la agenda de los medicos y se ahi los cupos" and "la segunda, admisiones asigna las citas". Admissions staff assign the appointment on the patient's behalf (window or phone); there is no patient portal.
- S2 (professional schedules): a schedule belongs to a professional in a sede: weekday, start and end time (Bogotá local time), slot length in minutes, valid from / until. Overlapping schedules of the same professional on the same weekday and validity (in any sede) are rejected. Blocks ("bloqueos": vacation, meetings) remove slots between two instants. Assumption: slot length is set per schedule (5–120 min); schedules and blocks are managed with a new permission `agenda.configurar` (administrador).
- S3 (slots): slots are computed from schedules minus blocks minus active appointments, for a professional and a date range; only future slots are offered. Slots are not stored.
- S4 (appointments): assign a patient to a free slot of a professional in the active sede, with optional attention type and note. Never two active appointments in the same slot of a professional (enforced by the database, safe under concurrency); a patient cannot hold two active appointments starting at the same time. States: asignada → cumplida (patient arrived) | cancelada (with reason) | no_asistio. Assumption: rescheduling = cancel + new; permission `cita.gestionar` (administrador, admisionista); appointments are per sede (Row Level Security like admissions).
- S5 (arrival): "Registrar llegada" on an assigned appointment of today creates the admission (registrada) linked to it and marks it cumplida; the activation form starts with the appointment's professional, date and attention type.
- S6 (screens): schedule configuration per professional; assign an appointment (patient by document → professional → day → free slots → confirm); appointments of a day per professional with arrive / cancel / no-show actions; a patient's upcoming appointments on the patient card.

## Tasks

| ID | Specs | Route | Status | Commit |
| --- | --- | --- | --- | --- |
| T1 | S2, S4 | inline | done | see L2 |
| T2 | S2 | inline | done | see L3 |
| T3 | S3 | inline | done | see L4 |
| T4 | S4, S5 | inline | done | see L5 |
| T5 | S6 | inline | done | see L6 |
| T6 | S6 | inline | done | see L7 |

- T1: permissions, schema and migration (horario_profesional, bloqueo_agenda, cita with RLS, partial unique index, state trigger).
- T2: API schedules and blocks.
- T3: API slots.
- T4: API appointments (assign, list, cancel, no-show, arrival → admission).
- T5: web schedule configuration.
- T6: web assign appointments and day list, patient card section, activation defaults.

Risk: item 4 (concurrency: double booking) and item 2 (new permissions) → independent verifier at the end.

## Log

- L1 (2026-12-09): user: "si, agrega el módulo de citas la idea es que los pacienytes se asignen las citas, se crea la agenda de los medicos y se ahi los cupos"; clarification: "la segunda, admisiones asigna las citas". The project plan has no appointment module (checked: no "cita", "franja" or "agendar"); this is new scope approved by the user. Defaults chosen and marked as assumptions in S2, S4.
- L2 (2026-12-10): T1. Permissions `cita.gestionar` (administrador, admisionista) and `agenda.configurar` (administrador); migration `citas`: horario_profesional (no RLS; checks for weekday 1-7, "HH:MM", end > start, 5-120 min, validity; trigger `horario_superpuesto` serialized per professional across sedes), bloqueo_agenda (hasta > desde), cita (RLS per sede; partial unique indexes on (profesional_id, inicio) and (paciente_id, inicio) for asignada/cumplida; cancellation needs a reason; trigger freezes final states and identity). Dev DB seeded with the new permissions. RED 1 unit + 8 e2e then GREEN; unit 52/52, e2e 245/245. Follow-up for T4: the import revert deletes patients without admissions; a patient with appointments would hit the cita FK (RESTRICT) and fail with 500 — handle it.
- L3 (2026-12-10): T2. Shared `horarioSchema`/`bloqueoSchema` (HH:MM, 5-120 min, end after start and at least one slot, validity order; block end after start) with Spanish messages. API `CitasModule`: schedules list/create/deactivate and blocks list/create/deactivate; create requires the professional to attend in the active sede; overlap → 409 "El horario se cruza con otro horario del profesional."; audited (horario_profesional, bloqueo_agenda). AdmisionesModule now exports ProfesionalesService and AdmisionesService. RED 7 then GREEN; unit 52/52, e2e 252/252. Note: Nest prefixes validation messages with the field path ("horaFin: …").
- L4 (2026-12-10): T3. Pure `generarCupos` (schedules in force on the weekday, slot length, Bogotá UTC−5, drops remainders, blocks, future only, `libre` false for active appointments, sorted) — RED 7 unit then GREEN. `GET /profesionales/:id/cupos?desde=&hasta=` (cita.gestionar, ≤31 days, messages "La fecha final es anterior a la inicial." / "Consulte como máximo 31 días.") — RED 3 e2e then GREEN. Unit 59/59, e2e 255/255.
- L5 (2026-12-10): T4. `CitasService`/`CitasController` (cita.gestionar): assign only on a free slot computed by `HorariosService.cupos` (400 "Ese horario no es un cupo disponible del profesional.", 409 "Ese cupo ya está asignado." / "El paciente ya tiene una cita a esa hora." from the partial unique indexes), day list, patient's upcoming, cancel with reason (frees slot), no-show after start ("La cita todavía no ha empezado."), arrival for today ("Solo se registra la llegada de citas de hoy.") creating the admission and marking cumplida in one transaction via the extracted `AdmisionesService.crearRegistrada` + `auditarRegistro`; admission view now carries `cita`. Audited (entidad cita). Follow-up from L2 fixed: migration `citas_revertir_lote` adds `lote_con_citas` → 409 "No se puede revertir: hay pacientes del lote con citas." RED 10 + 1 then GREEN; unit 59/59, e2e 266/266.
- L6 (2026-12-10): T5. Web module "Horarios" (agenda.configurar): choose a professional; "Horario semanal" grouped by weekday (range · slot length · validity), add with the shared `horarioSchema` (Spanish messages per field), remove after confirming; "Bloqueos" list, add (datetime-local sent as Bogotá -05:00) and remove. RED 5 then GREEN; web 70/70, build and lint clean.
- L7 (2026-12-10): T6. Web module "Citas" (cita.gestionar): "Asignar cita" (patient by document, prefilled from ?tipoDoc&numDoc; professional; day ≥ today; slot grid in Bogotá time with taken slots disabled; optional attention type and note; "Elija un cupo libre." before posting) and "Citas del día" (time, patient, professional, state; Registrar llegada → opens the admission; No asistió once started; cancel with reason). Patient card "Próximas citas" with "Asignar cita" link. Admission activation starts with the appointment's professional, date and type (`admision.cita`). `lib/formato.horaBogota`. RED 5 then GREEN; web 75/75, build and lint clean. All tasks done; next: independent verifier (Risk items 4 and 2).
