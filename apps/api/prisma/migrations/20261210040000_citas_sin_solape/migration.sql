-- Citas: a professional never holds two active appointments whose times overlap, even when the
-- slot length of the schedule changed between bookings (the unique index only compared starts).
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "cita" ADD CONSTRAINT "cita_profesional_sin_solape"
  EXCLUDE USING gist (profesional_id WITH =, tstzrange(inicio, fin) WITH &&)
  WHERE (estado IN ('asignada', 'cumplida'));
