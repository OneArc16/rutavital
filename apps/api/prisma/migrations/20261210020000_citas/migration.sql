-- Citas T1 (S2, S4): professional schedules, blocks and appointments.

-- CreateEnum
CREATE TYPE "estado_cita" AS ENUM ('asignada', 'cumplida', 'cancelada', 'no_asistio');

-- CreateTable
CREATE TABLE "horario_profesional" (
    "id" UUID NOT NULL,
    "profesional_id" UUID NOT NULL,
    "sede_id" UUID NOT NULL,
    "dia_semana" SMALLINT NOT NULL,
    "hora_inicio" CHAR(5) NOT NULL,
    "hora_fin" CHAR(5) NOT NULL,
    "duracion_minutos" SMALLINT NOT NULL,
    "vigente_desde" DATE NOT NULL,
    "vigente_hasta" DATE,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_por_id" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "horario_profesional_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bloqueo_agenda" (
    "id" UUID NOT NULL,
    "profesional_id" UUID NOT NULL,
    "desde" TIMESTAMPTZ NOT NULL,
    "hasta" TIMESTAMPTZ NOT NULL,
    "motivo" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_por_id" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bloqueo_agenda_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cita" (
    "id" UUID NOT NULL,
    "sede_id" UUID NOT NULL,
    "paciente_id" UUID NOT NULL,
    "profesional_id" UUID NOT NULL,
    "inicio" TIMESTAMPTZ NOT NULL,
    "fin" TIMESTAMPTZ NOT NULL,
    "estado" "estado_cita" NOT NULL DEFAULT 'asignada',
    "tipo_atencion" "tipo_atencion",
    "nota" TEXT,
    "motivo_cancelacion" TEXT,
    "admision_id" UUID,
    "asignada_por_id" UUID NOT NULL,
    "asignada_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizada_en" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "cita_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "horario_profesional_profesional_id_dia_semana_idx" ON "horario_profesional"("profesional_id", "dia_semana");

-- CreateIndex
CREATE INDEX "horario_profesional_sede_id_idx" ON "horario_profesional"("sede_id");

-- CreateIndex
CREATE INDEX "bloqueo_agenda_profesional_id_desde_idx" ON "bloqueo_agenda"("profesional_id", "desde");

-- CreateIndex
CREATE UNIQUE INDEX "cita_admision_id_key" ON "cita"("admision_id");

-- CreateIndex
CREATE INDEX "cita_profesional_id_inicio_idx" ON "cita"("profesional_id", "inicio");

-- CreateIndex
CREATE INDEX "cita_paciente_id_inicio_idx" ON "cita"("paciente_id", "inicio");

-- CreateIndex
CREATE INDEX "cita_sede_id_inicio_idx" ON "cita"("sede_id", "inicio");

-- AddForeignKey
ALTER TABLE "horario_profesional" ADD CONSTRAINT "horario_profesional_profesional_id_fkey" FOREIGN KEY ("profesional_id") REFERENCES "profesional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "horario_profesional" ADD CONSTRAINT "horario_profesional_sede_id_fkey" FOREIGN KEY ("sede_id") REFERENCES "sede"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bloqueo_agenda" ADD CONSTRAINT "bloqueo_agenda_profesional_id_fkey" FOREIGN KEY ("profesional_id") REFERENCES "profesional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cita" ADD CONSTRAINT "cita_sede_id_fkey" FOREIGN KEY ("sede_id") REFERENCES "sede"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cita" ADD CONSTRAINT "cita_paciente_id_fkey" FOREIGN KEY ("paciente_id") REFERENCES "paciente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cita" ADD CONSTRAINT "cita_profesional_id_fkey" FOREIGN KEY ("profesional_id") REFERENCES "profesional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cita" ADD CONSTRAINT "cita_admision_id_fkey" FOREIGN KEY ("admision_id") REFERENCES "admision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Schedules: valid weekday, "HH:MM" hours, end after start, slot length 5 to 120 minutes.
ALTER TABLE "horario_profesional"
  ADD CONSTRAINT "horario_dia_semana" CHECK (dia_semana BETWEEN 1 AND 7),
  ADD CONSTRAINT "horario_horas" CHECK (
    hora_inicio ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND hora_fin ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND hora_fin > hora_inicio
  ),
  ADD CONSTRAINT "horario_duracion" CHECK (duracion_minutos BETWEEN 5 AND 120),
  ADD CONSTRAINT "horario_vigencia" CHECK (vigente_hasta IS NULL OR vigente_hasta >= vigente_desde);

-- A professional cannot have two active schedules that overlap on the same weekday and validity,
-- in any sede. Serialized per professional so two concurrent inserts cannot both pass.
CREATE FUNCTION horario_sin_superposicion() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF NOT NEW.activo THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('horario:' || NEW.profesional_id::text));
  IF EXISTS (
    SELECT 1 FROM horario_profesional h
     WHERE h.profesional_id = NEW.profesional_id
       AND h.id <> NEW.id
       AND h.activo
       AND h.dia_semana = NEW.dia_semana
       AND h.hora_inicio < NEW.hora_fin AND NEW.hora_inicio < h.hora_fin
       AND daterange(h.vigente_desde, h.vigente_hasta, '[]') && daterange(NEW.vigente_desde, NEW.vigente_hasta, '[]')
  ) THEN
    RAISE EXCEPTION 'horario_superpuesto' USING ERRCODE = 'exclusion_violation';
  END IF;
  RETURN NEW;
END;
$fn$;

CREATE TRIGGER horario_sin_superposicion
  BEFORE INSERT OR UPDATE ON "horario_profesional"
  FOR EACH ROW EXECUTE FUNCTION horario_sin_superposicion();

ALTER TABLE "bloqueo_agenda" ADD CONSTRAINT "bloqueo_rango" CHECK (hasta > desde);

-- Appointments: end after start; a cancellation keeps its reason.
ALTER TABLE "cita"
  ADD CONSTRAINT "cita_rango" CHECK (fin > inicio),
  ADD CONSTRAINT "cita_motivo_cancelacion" CHECK (estado <> 'cancelada' OR btrim(coalesce(motivo_cancelacion, '')) <> '');

-- No double booking (S4): one active appointment per professional slot and per patient start time.
-- Unique indexes are global (not filtered by RLS), so this also holds across sedes and under concurrency.
CREATE UNIQUE INDEX "cita_profesional_inicio_activa" ON "cita"("profesional_id", "inicio") WHERE estado IN ('asignada', 'cumplida');
CREATE UNIQUE INDEX "cita_paciente_inicio_activa" ON "cita"("paciente_id", "inicio") WHERE estado IN ('asignada', 'cumplida');

-- States move from asignada only; final states and the appointment's identity never change.
CREATE FUNCTION cita_transicion_valida() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF OLD.estado <> 'asignada' AND NEW.estado IS DISTINCT FROM OLD.estado THEN
    RAISE EXCEPTION 'cita %: % is final', OLD.id, OLD.estado USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.estado <> 'asignada' AND NEW.admision_id IS DISTINCT FROM OLD.admision_id THEN
    RAISE EXCEPTION 'cita %: % is final', OLD.id, OLD.estado USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.sede_id <> OLD.sede_id OR NEW.paciente_id <> OLD.paciente_id OR NEW.profesional_id <> OLD.profesional_id
     OR NEW.inicio <> OLD.inicio OR NEW.fin <> OLD.fin THEN
    RAISE EXCEPTION 'cita %: sede, patient, professional and time cannot change', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$fn$;

CREATE TRIGGER cita_transicion_valida
  BEFORE UPDATE ON "cita"
  FOR EACH ROW EXECUTE FUNCTION cita_transicion_valida();

-- Per-sede isolation, like admissions.
ALTER TABLE "cita" ENABLE ROW LEVEL SECURITY;
CREATE POLICY cita_sede ON "cita"
  USING (sede_id = app_sede_actual())
  WITH CHECK (sede_id = app_sede_actual());
