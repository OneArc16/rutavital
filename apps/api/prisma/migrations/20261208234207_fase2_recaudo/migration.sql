-- CreateEnum
CREATE TYPE "medio_pago" AS ENUM ('efectivo', 'transferencia_qr', 'datafono');

-- CreateEnum
CREATE TYPE "estado_recaudo" AS ENUM ('vigente', 'anulado');

-- CreateTable
CREATE TABLE "recaudo" (
    "id" UUID NOT NULL,
    "sede_id" UUID NOT NULL,
    "admision_id" UUID NOT NULL,
    "numero_recibo" INTEGER NOT NULL,
    "concepto" "concepto_cobro" NOT NULL,
    "valor" DECIMAL(14,2) NOT NULL,
    "medio_pago" "medio_pago" NOT NULL,
    "cajero_id" UUID NOT NULL,
    "fecha" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "estado" "estado_recaudo" NOT NULL DEFAULT 'vigente',
    "motivo_anulacion" TEXT,
    "anulado_por_id" UUID,
    "anulado_en" TIMESTAMPTZ,

    CONSTRAINT "recaudo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recibo_consecutivo" (
    "sede_id" UUID NOT NULL,
    "ultimo" INTEGER NOT NULL,

    CONSTRAINT "recibo_consecutivo_pkey" PRIMARY KEY ("sede_id")
);

-- CreateIndex
CREATE INDEX "recaudo_admision_id_idx" ON "recaudo"("admision_id");

-- CreateIndex
CREATE INDEX "recaudo_sede_id_fecha_idx" ON "recaudo"("sede_id", "fecha");

-- CreateIndex
CREATE UNIQUE INDEX "recaudo_sede_id_numero_recibo_key" ON "recaudo"("sede_id", "numero_recibo");

-- AddForeignKey
ALTER TABLE "recaudo" ADD CONSTRAINT "recaudo_admision_id_fkey" FOREIGN KEY ("admision_id") REFERENCES "admision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One valid receipt per admission.
CREATE UNIQUE INDEX "recaudo_admision_vigente_key" ON "recaudo"("admision_id") WHERE estado = 'vigente';

-- Per-sede isolation.
ALTER TABLE "recaudo" ENABLE ROW LEVEL SECURITY;
CREATE POLICY recaudo_sede ON "recaudo"
  USING (sede_id = app_sede_actual()) WITH CHECK (sede_id = app_sede_actual());
ALTER TABLE "recibo_consecutivo" ENABLE ROW LEVEL SECURITY;
CREATE POLICY recibo_consecutivo_sede ON "recibo_consecutivo"
  USING (sede_id = app_sede_actual()) WITH CHECK (sede_id = app_sede_actual());

-- A receipt is fixed: the API may only fill in the annulment columns.
REVOKE UPDATE ON "recaudo" FROM rutavital_app;
GRANT UPDATE ("estado", "motivo_anulacion", "anulado_por_id", "anulado_en") ON "recaudo" TO rutavital_app;

CREATE FUNCTION recaudo_anulacion_definitiva() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF OLD.estado = 'anulado' THEN
    RAISE EXCEPTION 'recaudo %: an annulled receipt cannot go back or change', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$fn$;

CREATE TRIGGER recaudo_anulacion
  BEFORE UPDATE ON "recaudo"
  FOR EACH ROW EXECUTE FUNCTION recaudo_anulacion_definitiva();
