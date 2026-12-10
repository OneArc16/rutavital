-- Res. 866 de 2021, Anexo Técnico, "Nombres y apellidos": the patient's name is stored as
-- primer apellido, segundo apellido, primer nombre and segundo nombre.

ALTER TABLE "paciente"
  ADD COLUMN "primer_apellido" TEXT,
  ADD COLUMN "segundo_apellido" TEXT,
  ADD COLUMN "primer_nombre" TEXT,
  ADD COLUMN "segundo_nombre" TEXT;

-- Existing rows: the first word becomes the first part and the rest (if any) the second one.
-- Compound surnames ("De la Hoz") must be corrected by hand afterwards.
UPDATE "paciente" SET
  "primer_apellido"  = split_part(btrim("apellidos"), ' ', 1),
  "segundo_apellido" = NULLIF(btrim(substr(btrim("apellidos"), length(split_part(btrim("apellidos"), ' ', 1)) + 1)), ''),
  "primer_nombre"    = split_part(btrim("nombres"), ' ', 1),
  "segundo_nombre"   = NULLIF(btrim(substr(btrim("nombres"), length(split_part(btrim("nombres"), ' ', 1)) + 1)), '');

ALTER TABLE "paciente"
  ALTER COLUMN "primer_apellido" SET NOT NULL,
  ALTER COLUMN "primer_nombre" SET NOT NULL;

DROP INDEX "paciente_apellidos_nombres_idx";
ALTER TABLE "paciente" DROP COLUMN "apellidos", DROP COLUMN "nombres";
CREATE INDEX "paciente_primer_apellido_segundo_apellido_primer_nombre_idx" ON "paciente"("primer_apellido", "segundo_apellido", "primer_nombre");
