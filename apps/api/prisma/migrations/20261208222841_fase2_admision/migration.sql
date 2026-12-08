-- CreateEnum
CREATE TYPE "estado_admision" AS ENUM ('registrada', 'activada', 'en_atencion', 'cerrada', 'anulada', 'no_asistio');

-- CreateEnum
CREATE TYPE "tipo_atencion" AS ENUM ('consulta_externa', 'ruta_pym', 'materno_perinatal');

-- CreateEnum
CREATE TYPE "curso_vida" AS ENUM ('primera_infancia', 'infancia', 'adolescencia', 'juventud', 'adultez', 'vejez');

-- CreateTable
CREATE TABLE "admision" (
    "id" UUID NOT NULL,
    "paciente_id" UUID NOT NULL,
    "sede_id" UUID NOT NULL,
    "estado" "estado_admision" NOT NULL DEFAULT 'registrada',
    "tipo_atencion" "tipo_atencion",
    "profesional_id" UUID,
    "fecha_atencion" DATE,
    "curso_vida" "curso_vida",
    "eps_codigo" TEXT,
    "regimen" "regimen",
    "numero_autorizacion" TEXT,
    "motivo_anulacion" TEXT,
    "registrada_por_id" UUID NOT NULL,
    "registrada_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activada_por_id" UUID,
    "activada_en" TIMESTAMPTZ,
    "anulada_por_id" UUID,
    "anulada_en" TIMESTAMPTZ,
    "inasistencia_en" TIMESTAMPTZ,
    "actualizado_en" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "admision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "admision_sede_id_fecha_atencion_estado_idx" ON "admision"("sede_id", "fecha_atencion", "estado");

-- CreateIndex
CREATE INDEX "admision_profesional_id_fecha_atencion_idx" ON "admision"("profesional_id", "fecha_atencion");

-- CreateIndex
CREATE INDEX "admision_paciente_id_idx" ON "admision"("paciente_id");

-- AddForeignKey
ALTER TABLE "admision" ADD CONSTRAINT "admision_paciente_id_fkey" FOREIGN KEY ("paciente_id") REFERENCES "paciente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admision" ADD CONSTRAINT "admision_sede_id_fkey" FOREIGN KEY ("sede_id") REFERENCES "sede"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admision" ADD CONSTRAINT "admision_profesional_id_fkey" FOREIGN KEY ("profesional_id") REFERENCES "profesional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Per-sede isolation (Fase 1 S1): the API only sees and writes admissions of its active sede.
ALTER TABLE "admision" ENABLE ROW LEVEL SECURITY;
CREATE POLICY admision_sede ON "admision"
  USING (sede_id = app_sede_actual())
  WITH CHECK (sede_id = app_sede_actual());

-- One-direction state machine (S1). Mirrors TRANSICIONES_ADMISION in @rutavital/shared.
CREATE FUNCTION admision_transicion_valida() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF OLD.estado IN ('cerrada', 'anulada', 'no_asistio') THEN
    RAISE EXCEPTION 'admision %: % is final', OLD.id, OLD.estado USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.estado <> OLD.estado AND NOT (
    (OLD.estado = 'registrada' AND NEW.estado IN ('activada', 'anulada')) OR
    (OLD.estado = 'activada' AND NEW.estado IN ('en_atencion', 'anulada', 'no_asistio')) OR
    (OLD.estado = 'en_atencion' AND NEW.estado = 'cerrada')
  ) THEN
    RAISE EXCEPTION 'admision %: transition % -> % is not allowed', OLD.id, OLD.estado, NEW.estado
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.sede_id <> OLD.sede_id OR NEW.paciente_id <> OLD.paciente_id THEN
    RAISE EXCEPTION 'admision %: sede and patient cannot change', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$fn$;

CREATE TRIGGER admision_transicion
  BEFORE UPDATE ON "admision"
  FOR EACH ROW EXECUTE FUNCTION admision_transicion_valida();
