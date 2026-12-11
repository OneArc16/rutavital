-- Citas S7-S9 (redesign): sede work schedules with weekday blocks, agenda generations and stored slots.
-- Replaces horario_profesional (unmerged feature, development data only).

-- DropForeignKey
ALTER TABLE "horario_profesional" DROP CONSTRAINT "horario_profesional_profesional_id_fkey";

-- DropForeignKey
ALTER TABLE "horario_profesional" DROP CONSTRAINT "horario_profesional_sede_id_fkey";

-- AlterTable
ALTER TABLE "cita" ADD COLUMN     "cupo_id" UUID;

-- DropTable
DROP TABLE "horario_profesional";

-- CreateTable
CREATE TABLE "horario_laboral" (
    "id" UUID NOT NULL,
    "sede_id" UUID NOT NULL,
    "profesional_id" UUID,
    "nombre" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_por_id" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "horario_laboral_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "horario_bloque" (
    "id" UUID NOT NULL,
    "horario_id" UUID NOT NULL,
    "dia_semana" SMALLINT NOT NULL,
    "hora_inicio" CHAR(5) NOT NULL,
    "hora_fin" CHAR(5) NOT NULL,

    CONSTRAINT "horario_bloque_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agenda_generacion" (
    "id" UUID NOT NULL,
    "sede_id" UUID NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE NOT NULL,
    "duracion_minutos" SMALLINT NOT NULL,
    "profesionales" INTEGER NOT NULL,
    "cupos" INTEGER NOT NULL,
    "creado_por_id" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agenda_generacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cupo" (
    "id" UUID NOT NULL,
    "sede_id" UUID NOT NULL,
    "profesional_id" UUID NOT NULL,
    "inicio" TIMESTAMPTZ NOT NULL,
    "fin" TIMESTAMPTZ NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "generacion_id" UUID,
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cupo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "horario_laboral_sede_id_idx" ON "horario_laboral"("sede_id");

-- CreateIndex
CREATE INDEX "horario_bloque_horario_id_idx" ON "horario_bloque"("horario_id");

-- CreateIndex
CREATE INDEX "agenda_generacion_sede_id_creado_en_idx" ON "agenda_generacion"("sede_id", "creado_en");

-- CreateIndex
CREATE INDEX "cupo_profesional_id_inicio_idx" ON "cupo"("profesional_id", "inicio");

-- CreateIndex
CREATE INDEX "cupo_sede_id_inicio_idx" ON "cupo"("sede_id", "inicio");

-- AddForeignKey
ALTER TABLE "horario_laboral" ADD CONSTRAINT "horario_laboral_sede_id_fkey" FOREIGN KEY ("sede_id") REFERENCES "sede"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "horario_laboral" ADD CONSTRAINT "horario_laboral_profesional_id_fkey" FOREIGN KEY ("profesional_id") REFERENCES "profesional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "horario_bloque" ADD CONSTRAINT "horario_bloque_horario_id_fkey" FOREIGN KEY ("horario_id") REFERENCES "horario_laboral"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agenda_generacion" ADD CONSTRAINT "agenda_generacion_sede_id_fkey" FOREIGN KEY ("sede_id") REFERENCES "sede"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cupo" ADD CONSTRAINT "cupo_sede_id_fkey" FOREIGN KEY ("sede_id") REFERENCES "sede"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cupo" ADD CONSTRAINT "cupo_profesional_id_fkey" FOREIGN KEY ("profesional_id") REFERENCES "profesional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cupo" ADD CONSTRAINT "cupo_generacion_id_fkey" FOREIGN KEY ("generacion_id") REFERENCES "agenda_generacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cita" ADD CONSTRAINT "cita_cupo_id_fkey" FOREIGN KEY ("cupo_id") REFERENCES "cupo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


DROP FUNCTION IF EXISTS horario_sin_superposicion();

-- One active sede-wide schedule per sede; one active particular schedule per professional and sede.
CREATE UNIQUE INDEX "horario_laboral_sede_activo" ON "horario_laboral"("sede_id") WHERE profesional_id IS NULL AND activo;
CREATE UNIQUE INDEX "horario_laboral_profesional_activo" ON "horario_laboral"("profesional_id", "sede_id") WHERE profesional_id IS NOT NULL AND activo;

ALTER TABLE "horario_bloque"
  ADD CONSTRAINT "horario_bloque_dia" CHECK (dia_semana BETWEEN 1 AND 7),
  ADD CONSTRAINT "horario_bloque_horas" CHECK (
    hora_inicio ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND hora_fin ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND hora_fin > hora_inicio
  );
-- Editing a schedule replaces its blocks.
GRANT DELETE ON "horario_bloque" TO rutavital_app;

ALTER TABLE "agenda_generacion"
  ADD CONSTRAINT "agenda_generacion_rango" CHECK (hasta >= desde),
  ADD CONSTRAINT "agenda_generacion_duracion" CHECK (duracion_minutos BETWEEN 5 AND 120);

-- Slots: end after start; a professional's active slots never overlap, in any sede. Generation inserts
-- with ON CONFLICT DO NOTHING, so slots that already exist (or overlap) are skipped.
ALTER TABLE "cupo"
  ADD CONSTRAINT "cupo_rango" CHECK (fin > inicio),
  ADD CONSTRAINT "cupo_profesional_sin_solape" EXCLUDE USING gist (profesional_id WITH =, tstzrange(inicio, fin) WITH &&) WHERE (activo);

ALTER TABLE "cupo" ENABLE ROW LEVEL SECURITY;
CREATE POLICY cupo_sede ON "cupo"
  USING (sede_id = app_sede_actual())
  WITH CHECK (sede_id = app_sede_actual());

-- One active appointment per stored slot.
CREATE UNIQUE INDEX "cita_cupo_activa" ON "cita"("cupo_id") WHERE cupo_id IS NOT NULL AND estado IN ('asignada', 'cumplida');
