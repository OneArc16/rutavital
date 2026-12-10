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
| T1 | S2, S4 | inline | pending | |
| T2 | S2 | inline | pending | |
| T3 | S3 | inline | pending | |
| T4 | S4, S5 | inline | pending | |
| T5 | S6 | inline | pending | |
| T6 | S6 | inline | pending | |

- T1: permissions, schema and migration (horario_profesional, bloqueo_agenda, cita with RLS, partial unique index, state trigger).
- T2: API schedules and blocks.
- T3: API slots.
- T4: API appointments (assign, list, cancel, no-show, arrival → admission).
- T5: web schedule configuration.
- T6: web assign appointments and day list, patient card section, activation defaults.

Risk: item 4 (concurrency: double booking) and item 2 (new permissions) → independent verifier at the end.

## Log

- L1 (2026-12-09): user: "si, agrega el módulo de citas la idea es que los pacienytes se asignen las citas, se crea la agenda de los medicos y se ahi los cupos"; clarification: "la segunda, admisiones asigna las citas". The project plan has no appointment module (checked: no "cita", "franja" or "agendar"); this is new scope approved by the user. Defaults chosen and marked as assumptions in S2, S4.
